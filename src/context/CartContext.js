import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, isFirebaseConfigured, storage } from '../firebase';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { useAuth } from './AuthContext';
import { useConfig } from './ConfigContext';
import {
  isBackendSlicerConfigured,
  sliceBatchAndWait,
  validateOrderWithBackend,
} from '../services/slicerApi';
import {
  deleteUploadedFileLocally,
  getUploadedFileLocally,
  saveUploadedFileLocally,
} from '../utils/fileCache';
import { saveQuoteHistoryLocally } from '../utils/quoteHistory';
import {
  buildBrowserSliceResult,
  calculateLiveFirestorePricing,
  generateUniqueId,
} from '../utils/quotePricing';

const CartContext = createContext(null);
const PENDING_CART_STORAGE_KEY = 'printo_pending_cart_item';

const roundCents = (val) => Math.round(val * 100) / 100;

function getModelMimeType(fileFormat, rawFile) {
  if (rawFile?.type && rawFile.type.trim() !== '') return rawFile.type;
  switch ((fileFormat || '').toLowerCase()) {
    case 'stl':
      return 'model/stl';
    case 'obj':
      return 'model/obj';
    case '3mf':
      return 'model/3mf';
    default:
      return 'application/octet-stream';
  }
}

function formatStorageError(err) {
  if (err?.code === 'storage/unauthorized') {
    return 'Firebase Storage permission denied. Enable Storage in Firebase Console and publish storage.rules for orders/{userId}/...';
  }
  return err?.message || 'Unable to upload 3D model file to Firebase Storage.';
}

function formatFirestoreError(err, fallback = 'Firestore request failed.') {
  if (err?.code === 'permission-denied') {
    return 'Firestore permission denied. Check your Firestore security rules and sign-in status.';
  }
  return err?.message || fallback;
}

let clientOrderSeq = 0;

function generateClientOrderNumber() {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  clientOrderSeq = (clientOrderSeq + 1) % 65536;
  let suffixNum = clientOrderSeq;
  const cryptoObj = typeof window !== 'undefined' ? window.crypto : null;
  if (cryptoObj?.getRandomValues) {
    const buf = new Uint16Array(1);
    cryptoObj.getRandomValues(buf);
    suffixNum = buf[0];
  }
  const suffix = suffixNum.toString(16).toUpperCase().padStart(4, '0');
  return `V2P-${yy}${mm}${dd}-${suffix}`;
}

function recomputeClientBatchItem(item, clampedQty, { materials, pricingConfig }) {
  const cfg = item.sliceConfig || {};
  const hasBase = Boolean(cfg.baseVolumeCm3 && cfg.baseDimensions);
  const parsed = hasBase
    ? {
        triangleCount: Number(cfg.baseTriangleCount || 12),
        volumeCm3: cfg.baseVolumeCm3,
        surfaceAreaCm2: Number(cfg.baseSurfaceAreaCm2 || 0),
        overhangAreaCm2: Number(cfg.baseOverhangAreaCm2 || 0),
        overhangVolumeCm3: Number(cfg.baseOverhangVolumeCm3 || 0),
        dimensions: cfg.baseDimensions,
        exactDimensions: cfg.baseDimensions,
        fileExtension: item.fileFormat || 'stl',
        parseMethod: item.parseMethod || 'Browser Mesh Parser',
      }
    : {
        volumeCm3: Number(item.volumeCm3 || 10),
        dimensions: {
          lengthMm: Number(item.dimensions?.lengthMm || 40),
          widthMm: Number(item.dimensions?.widthMm || 30),
          heightMm: Number(item.dimensions?.heightMm || 25),
        },
        fileExtension: item.fileFormat || 'stl',
        parseMethod: item.parseMethod || 'Browser Mesh Parser',
      };

  const layerVal = String(cfg.layerHeight || item.layerHeight || '0.2').replace('mm', '');
  const scalePct = hasBase ? Number(cfg.scalePercent ?? item.scalePercent ?? 100) : 100;
  const unitMul = hasBase ? Number(cfg.unitMultiplier ?? 1) : 1;

  return buildBrowserSliceResult({
    parsed,
    materialId: item.material || cfg.material || 'PLA',
    materials,
    layerHeight: layerVal,
    infill: Number(cfg.infillPercent ?? item.infill ?? 20),
    scalePercent: scalePct,
    unitMultiplier: unitMul,
    wallLoops: Number(cfg.wallLoops ?? item.wallLoops ?? 2),
    supportsMode: cfg.supportsMode || 'auto',
    orientationPreset: cfg.orientationPreset || 'recommended',
    quantity: clampedQty,
    pricingConfig,
    existingUploadId: item.uploadId || '',
  }).sliceResult;
}

function resolveClientItemPricing(item, livePricingConfig) {
  if (livePricingConfig) {
    const live = calculateLiveFirestorePricing({
      materialId: item.material,
      totalFilamentGrams: item.totalFilamentGrams,
      estimatedPrintTimeSeconds: item.estimatedPrintTimeSeconds,
      quantity: item.quantity,
      pricingConfig: livePricingConfig,
    });
    if (!live.pricingAvailable) {
      throw new Error(live.unavailableReason || `Pricing unavailable for ${item.material}.`);
    }
    return live;
  }

  if (item.totalPrice != null && item.materialCost != null && item.machineCost != null) {
    return {
      materialCost: Number(item.materialCost),
      machineCost: Number(item.machineCost),
      otherCharges: item.otherCharges || [],
      otherChargesTotal: Number(item.otherChargesTotal || 0),
      unitPrice: Number(item.unitPrice || item.totalPrice),
      totalPrice: Number(item.totalPrice),
    };
  }

  throw new Error('Live Firestore pricing is unavailable. Please refresh and try again.');
}

function buildClientValidatedOrder(cartItems, livePricingConfig) {
  let materialCostTotal = 0;
  let machineCostTotal = 0;
  let otherChargesTotal = 0;
  let totalAmount = 0;

  const validatedItems = cartItems.map((item) => {
    if (!item.quotationToken) {
      throw new Error(`Cart item "${item.fileName}" lacks a valid quote.`);
    }
    const pricing = resolveClientItemPricing(item, livePricingConfig);
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const dims = item.dimensions || {};

    materialCostTotal += Math.round(pricing.materialCost);
    machineCostTotal += Math.round(pricing.machineCost);
    otherChargesTotal += Math.round(Number(pricing.otherChargesTotal || 0));
    totalAmount += Math.round(pricing.totalPrice);

    return {
      originalDimensions: item.originalDimensions || {
        xMm: Number(dims.lengthMm || 40),
        yMm: Number(dims.widthMm || 30),
        zMm: Number(dims.heightMm || 25),
      },
      orientedDimensions: {
        xMm: Number(dims.lengthMm || 40),
        yMm: Number(dims.widthMm || 30),
        zMm: Number(dims.heightMm || 25),
      },
      selectedOrientation: item.selectedOrientation || null,
      estimatedPrintTimeSeconds: Number(item.estimatedPrintTimeSeconds || 300),
      estimatedPrintTimeLabel: item.estimatedPrintTimeLabel || '5m 0s',
      totalFilamentGrams: Number(item.totalFilamentGrams || 1),
      supportWeightGrams: Number(item.supportWeightGrams || 0),
      filamentLengthMeters: Number(item.filamentLengthMeters || 0),
      totalLayerCount: Number(item.totalLayerCount || 1),
      requiredPlates: Number(item.requiredPlates || 1),
      gcodeReference: item.gcodeReference || {
        jobId: item.jobId || '',
        gcodeRelativePath: '',
        gcodeSha256: '',
      },
      profileVersions: item.profileVersions || {
        mode: 'browser-estimate',
        printer: 'Creality Ender-3 V3 SE',
      },
      requiresManualReview: Boolean(item.requiresManualReview),
      quantity: qty,
      materialCost: pricing.materialCost,
      machineCost: pricing.machineCost,
      otherCharges: pricing.otherCharges || [],
      otherChargesTotal: Number(pricing.otherChargesTotal || 0),
      unitPrice: pricing.unitPrice,
      totalPrice: pricing.totalPrice,
    };
  });

  return {
    orderNumber: generateClientOrderNumber(),
    materialCostTotal,
    machineCostTotal,
    otherChargesTotal,
    totalAmount,
    items: validatedItems,
  };
}

export function CartProvider({ children }) {
  const { user } = useAuth();
  const { materials, pricing: livePricingConfig } = useConfig();
  const [cartItems, setCartItems] = useState([]);
  const [cartLoading, setCartLoading] = useState(false);
  const [cartError, setCartError] = useState('');

  const persistCartItem = useCallback(async (uid, itemData) => {
    saveQuoteHistoryLocally(uid, itemData);

    if (!db || !isFirebaseConfigured) {
      throw new Error(
        process.env.NODE_ENV === 'production'
          ? 'Firebase environment variables (REACT_APP_FIREBASE_*) are missing in this deployed build. Add them in Vercel and redeploy.'
          : 'Firebase is not configured. Please add your Firebase credentials in .env to save items and orders.'
      );
    }

    const timestamp = serverTimestamp();

    const docRef = await addDoc(collection(db, 'cart'), {
      userId: uid,
      uploadId: itemData.uploadId || '',
      jobId: itemData.jobId || '',
      fileName: itemData.fileName,
      fileFormat: itemData.fileFormat || 'stl',
      localFileKey: itemData.localFileKey || '',
      fileSizeBytes: itemData.fileSizeBytes || 0,
      volumeCm3: itemData.volumeCm3,
      originalDimensions: itemData.originalDimensions || null,
      dimensions: itemData.dimensions || null,
      parseMethod: itemData.parseMethod || '',
      technology: itemData.technology || 'FDM',
      printerModel: itemData.printerModel || 'Creality Ender-3 V3 SE',
      material: itemData.material,
      quality: itemData.quality || 'standard',
      infill: itemData.infill,
      infillPattern: itemData.infillPattern || 'gyroid',
      layerHeight: itemData.layerHeight,
      scalePercent: itemData.scalePercent || 100,
      wallLoops: itemData.wallLoops || 2,
      autoSupports: itemData.autoSupports !== false,
      intendedApplication: itemData.intendedApplication || 'functional',
      selectedOrientation: itemData.selectedOrientation || null,
      estimatedPrintTimeSeconds: itemData.estimatedPrintTimeSeconds || 0,
      estimatedPrintTimeLabel: itemData.estimatedPrintTimeLabel || '',
      totalFilamentGrams: itemData.totalFilamentGrams || 0,
      unitWeightGrams: itemData.unitWeightGrams ?? 0,
      supportWeightGrams: itemData.supportWeightGrams || 0,
      filamentLengthMeters: itemData.filamentLengthMeters || 0,
      totalLayerCount: itemData.totalLayerCount || 0,
      requiredPlates: itemData.requiredPlates || 1,
      partsPerPlate: itemData.partsPerPlate || 1,
      gcodeReference: itemData.gcodeReference || null,
      profileVersions: itemData.profileVersions || null,
      requiresManualReview: Boolean(itemData.requiresManualReview),
      sliceConfig: itemData.sliceConfig || null,
      color: itemData.color,
      quantity: itemData.quantity,
      materialCost: itemData.materialCost,
      machineCost: itemData.machineCost,
      otherCharges: itemData.otherCharges || [],
      otherChargesTotal: Number(itemData.otherChargesTotal || 0),
      unitPrice: itemData.unitPrice,
      totalPrice: itemData.totalPrice,
      quotationToken: itemData.quotationToken || null,
      createdAt: timestamp,
    });

    return docRef.id;
  }, []);

  useEffect(() => {
    if (!user || !db || !isFirebaseConfigured) {
      setCartItems([]);
      setCartLoading(false);
      return undefined;
    }

    setCartLoading(true);
    setCartError('');

    const pendingRaw = sessionStorage.getItem(PENDING_CART_STORAGE_KEY);
    if (pendingRaw) {
      sessionStorage.removeItem(PENDING_CART_STORAGE_KEY);
      try {
        const pendingItem = JSON.parse(pendingRaw);
        persistCartItem(user.uid, pendingItem).catch((err) => {
          setCartError(formatFirestoreError(err, 'Unable to restore your pending print quote.'));
        });
      } catch {
        // Ignore malformed pending storage
      }
    }

    const q = query(collection(db, 'cart'), where('userId', '==', user.uid));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis?.() || 0;
            const tb = b.createdAt?.toMillis?.() || 0;
            return tb - ta;
          });
        setCartItems(items);
        setCartLoading(false);
      },
      (err) => {
        setCartError(formatFirestoreError(err, 'Failed to sync cart from Firestore.'));
        setCartLoading(false);
      }
    );

    return unsubscribe;
  }, [user, persistCartItem]);

  const queuePendingItem = (itemData) => {
    const { rawFile, ...serializable } = itemData;
    sessionStorage.setItem(PENDING_CART_STORAGE_KEY, JSON.stringify(serializable));
  };

  const addToCart = useCallback(async (itemData) => {
    if (!itemData.quotationToken) {
      throw new Error('Verified server quotation token is required.');
    }
    const localFileKey = itemData.localFileKey || generateUniqueId('file');

    if (itemData.rawFile) {
      await saveUploadedFileLocally(localFileKey, itemData.rawFile);
    }

    const { rawFile, ...cleanPayload } = itemData;
    const payloadWithKey = {
      ...cleanPayload,
      localFileKey,
    };

    if (!user) {
      queuePendingItem(payloadWithKey);
      return { requiresAuth: true };
    }
    try {
      const id = await persistCartItem(user.uid, payloadWithKey);
      return { requiresAuth: false, id };
    } catch (err) {
      throw new Error(formatFirestoreError(err, 'Unable to save item to cart.'));
    }
  }, [user, persistCartItem]);

  /**
   * Re-slices with real Creality Print batch arrangement whenever cart quantity changes.
   */
  const updateItemQuantity = useCallback(async (item, nextQty) => {
    if (!user || !db || !isFirebaseConfigured) return;

    const clampedQty = Math.min(200, Math.max(1, Math.floor(Number(nextQty) || 1)));
    const useClientSlicer =
      !isBackendSlicerConfigured() ||
      Boolean(item.sliceConfig?.browserEstimated) ||
      item.quotationToken?.mode === 'client';

    let result;
    if (useClientSlicer) {
      result = recomputeClientBatchItem(item, clampedQty, {
        materials,
        pricingConfig: livePricingConfig,
      });
    } else {
      if (!item.sliceConfig || !item.uploadId) {
        throw new Error('This cart item lacks slicing metadata; please re-upload on Quote page.');
      }
      try {
        result = await sliceBatchAndWait({
          ...item.sliceConfig,
          uploadId: item.uploadId,
          quantity: clampedQty,
        });
      } catch (err) {
        if (err?.isNetworkError && process.env.NODE_ENV !== 'test') {
          result = recomputeClientBatchItem(item, clampedQty, {
            materials,
            pricingConfig: livePricingConfig,
          });
        } else {
          throw err;
        }
      }
    }

    if (!result.printable || !result.pricing?.pricingAvailable || !result.quotationToken) {
      throw new Error(
        result.pricing?.unavailableReason || 'Updated batch quantity cannot be quoted cleanly.'
      );
    }

    const sl = result.slicing;
    const pr = result.pricing;
    await updateDoc(doc(db, 'cart', item.id), {
      jobId: result.jobId,
      quantity: clampedQty,
      estimatedPrintTimeSeconds: sl.estimatedPrintTimeSeconds,
      estimatedPrintTimeLabel: sl.estimatedPrintTimeLabel,
      totalFilamentGrams: sl.totalFilamentGrams,
      unitWeightGrams: sl.perUnitFilamentGrams,
      supportWeightGrams: sl.supportWeightGrams,
      filamentLengthMeters: sl.filamentLengthMeters,
      totalLayerCount: sl.totalLayerCount,
      requiredPlates: sl.requiredPlates,
      partsPerPlate: sl.partsPerPlate,
      gcodeReference: {
        jobId: result.jobId,
        gcodeRelativePath: sl.gcodeRelativePath,
        gcodeSha256: sl.gcodeSha256,
      },
      profileVersions: sl.profileVersions,
      materialCost: pr.materialCost,
      machineCost: pr.machineCost,
      otherCharges: pr.otherCharges || [],
      otherChargesTotal: Number(pr.otherChargesTotal || 0),
      unitPrice: pr.unitPrice,
      totalPrice: pr.totalPrice,
      quotationToken: result.quotationToken,
    });
  }, [user, materials, livePricingConfig]);

  const removeFromCart = useCallback(async (cartDocId) => {
    if (!user || !db || !isFirebaseConfigured) return;
    const target = cartItems.find((i) => i.id === cartDocId);
    await deleteDoc(doc(db, 'cart', cartDocId));
    if (target?.localFileKey) {
      await deleteUploadedFileLocally(target.localFileKey);
    }
  }, [user, cartItems]);

  const cartSummary = useMemo(() => {
    const hasMissingPricing = cartItems.some((item) => !item.quotationToken || item.totalPrice == null);
    const totalMaterialCost = cartItems.reduce(
      (sum, item) => sum + Math.round(Number(item.materialCost || 0)),
      0
    );
    const totalMachineCost = cartItems.reduce(
      (sum, item) => sum + Math.round(Number(item.machineCost || 0)),
      0
    );
    const totalOtherCharges = cartItems.reduce(
      (sum, item) => sum + Math.round(Number(item.otherChargesTotal || 0)),
      0
    );
    const subtotal = cartItems.reduce((sum, item) => {
      const hasBreakdown =
        item.materialCost !== undefined &&
        item.materialCost !== null &&
        item.machineCost !== undefined &&
        item.machineCost !== null;
      const itemTotal = hasBreakdown
        ? Math.round(Number(item.materialCost || 0)) +
          Math.round(Number(item.machineCost || 0)) +
          Math.round(Number(item.otherChargesTotal || 0))
        : Math.round(Number(item.totalPrice || 0));
      return sum + itemTotal;
    }, 0);
    const totalAmount = subtotal;
    const totalUnits = cartItems.reduce((sum, item) => sum + Number(item.quantity || 1), 0);
    return {
      subtotal,
      totalMaterialCost,
      totalMachineCost,
      totalOtherCharges,
      totalAmount,
      totalUnits,
      hasMissingPricing,
    };
  }, [cartItems]);

  const placeOrder = useCallback(async ({ shippingAddress, fulfillmentMethod }) => {
    if (!user || !db || !isFirebaseConfigured) {
      throw new Error('You must be signed in with Firebase configured to place an order.');
    }
    if (cartItems.length === 0) {
      throw new Error('Your cart is empty.');
    }

    const hasClientQuotedItem = cartItems.some(
      (item) => item.quotationToken?.mode === 'client' || item.sliceConfig?.browserEstimated
    );
    let validatedOrder;

    if (!isBackendSlicerConfigured() || hasClientQuotedItem) {
      validatedOrder = buildClientValidatedOrder(cartItems, livePricingConfig);
    } else {
      const idToken = auth?.currentUser ? await auth.currentUser.getIdToken() : '';
      // Server-side validation prevents price tampering, stale quotes, and assigns sequential orderNumber (V2P-01+)
      try {
        validatedOrder = await validateOrderWithBackend({
          shippingAddress,
          idToken,
          items: cartItems.map((item) => ({
            fileName: item.fileName,
            material: item.material,
            quantity: item.quantity,
            quotationToken: item.quotationToken,
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
            materialCost: item.materialCost,
            machineCost: item.machineCost,
            otherCharges: item.otherCharges || [],
            otherChargesTotal: Number(item.otherChargesTotal || 0),
          })),
        });
      } catch (err) {
        if (err?.isNetworkError && process.env.NODE_ENV !== 'test') {
          validatedOrder = buildClientValidatedOrder(cartItems, livePricingConfig);
        } else {
          throw err;
        }
      }
    }
    const orderNumber = validatedOrder.orderNumber;

    const uploadedFilesMeta = await Promise.all(
      cartItems.map(async (item, index) => {
        const format =
          (item.fileFormat || item.fileName?.split('.').pop() || 'stl').toLowerCase();
        const rawFile = item.localFileKey
          ? await getUploadedFileLocally(item.localFileKey)
          : null;

        if (!rawFile || !storage) {
          return {
            fileFormat: format,
            storagePath: '',
            fileUrl: '',
          };
        }

        const safeFileName = (item.fileName || `model.${format}`).replace(
          /[^a-zA-Z0-9._-]/g,
          '_'
        );
        const storagePath = `orders/${user.uid}/${orderNumber}/${index + 1}_${safeFileName}`;
        const fileRef = ref(storage, storagePath);

        try {
          await uploadBytes(fileRef, rawFile, {
            contentType: getModelMimeType(format, rawFile),
            customMetadata: {
              fileFormat: format,
              originalFileName: item.fileName || safeFileName,
              orderNumber,
            },
          });
          const fileUrl = await getDownloadURL(fileRef);
          return {
            fileFormat: format,
            storagePath,
            fileUrl,
          };
        } catch (err) {
          throw new Error(formatStorageError(err));
        }
      })
    );

    const batch = writeBatch(db);
    const newOrderRef = doc(collection(db, 'orders'));

    const orderItems = cartItems.map((item, idx) => {
      const serverItem = validatedOrder.items[idx];
      return {
        fileName: item.fileName,
        fileFormat: uploadedFilesMeta[idx].fileFormat,
        storagePath: uploadedFilesMeta[idx].storagePath,
        fileUrl: uploadedFilesMeta[idx].fileUrl,
        volumeCm3: item.volumeCm3,
        originalDimensions: serverItem.originalDimensions || item.originalDimensions || null,
        dimensions: {
          lengthMm: serverItem.orientedDimensions.xMm,
          widthMm: serverItem.orientedDimensions.yMm,
          heightMm: serverItem.orientedDimensions.zMm,
        },
        technology: item.technology || 'FDM',
        printerModel: 'Creality Ender-3 V3 SE',
        material: item.material,
        quality: item.quality || 'standard',
        infill: item.infill,
        infillPattern: item.infillPattern || 'gyroid',
        layerHeight: item.layerHeight,
        scalePercent: item.scalePercent || 100,
        wallLoops: item.wallLoops || 2,
        autoSupports: item.autoSupports !== false,
        intendedApplication: item.intendedApplication || 'functional',
        selectedOrientation: serverItem.selectedOrientation || item.selectedOrientation || null,
        estimatedPrintTimeSeconds: serverItem.estimatedPrintTimeSeconds,
        estimatedPrintTimeLabel: serverItem.estimatedPrintTimeLabel,
        totalFilamentGrams: serverItem.totalFilamentGrams,
        unitWeightGrams: roundCents(serverItem.totalFilamentGrams / serverItem.quantity),
        supportWeightGrams: serverItem.supportWeightGrams,
        filamentLengthMeters: serverItem.filamentLengthMeters,
        totalLayerCount: serverItem.totalLayerCount,
        requiredPlates: serverItem.requiredPlates,
        gcodeReference: serverItem.gcodeReference,
        profileVersions: serverItem.profileVersions,
        requiresManualReview: serverItem.requiresManualReview,
        color: item.color,
        quantity: serverItem.quantity,
        materialCost: serverItem.materialCost,
        machineCost: serverItem.machineCost,
        otherCharges: serverItem.otherCharges || [],
        otherChargesTotal: Number(serverItem.otherChargesTotal || 0),
        unitPrice: serverItem.unitPrice,
        totalPrice: serverItem.totalPrice,
      };
    });

    batch.set(newOrderRef, {
      orderNumber: validatedOrder.orderNumber,
      userId: user.uid,
      userEmail: user.email || '',
      userName: user.displayName || shippingAddress.fullName || 'Vision2Print Customer',
      items: orderItems,
      materialCostTotal: validatedOrder.materialCostTotal,
      machineCostTotal: validatedOrder.machineCostTotal,
      otherChargesTotal: Number(validatedOrder.otherChargesTotal || 0),
      subtotal: validatedOrder.totalAmount,
      totalAmount: validatedOrder.totalAmount,
      shippingAddress,
      fulfillmentMethod: fulfillmentMethod || shippingAddress?.fulfillmentMethod || 'takeaway',
      status: 'Order Placed',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    cartItems.forEach((item) => {
      batch.delete(doc(db, 'cart', item.id));
    });

    await batch.commit();

    await Promise.all(
      cartItems.map((item) =>
        item.localFileKey ? deleteUploadedFileLocally(item.localFileKey) : Promise.resolve()
      )
    );

    return { orderId: newOrderRef.id, orderNumber: validatedOrder.orderNumber };
  }, [user, cartItems, livePricingConfig]);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + Number(item.quantity || 1), 0),
    [cartItems]
  );

  const value = useMemo(
    () => ({
      cartItems,
      cartCount,
      cartLoading,
      cartError,
      cartSummary,
      addToCart,
      updateItemQuantity,
      removeFromCart,
      placeOrder,
    }),
    [
      cartItems,
      cartCount,
      cartLoading,
      cartError,
      cartSummary,
      addToCart,
      updateItemQuantity,
      removeFromCart,
      placeOrder,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return ctx;
}
