import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase';
import {
  COLOR_SWATCHES,
  INFILL_OPTIONS,
  LAYER_HEIGHTS,
  MATERIALS,
  PRINT_QUALITIES,
  TECHNOLOGIES,
} from '../data/catalog';

export const DEFAULT_STOREFRONT = {
  phoneDisplay: '91593 12491',
  phoneFormatted: '+91 91593 12491',
  phoneE164: '+919159312491',
  telUrl: 'tel:+919159312491',
  whatsappNumber: '919159312491',
  whatsappDisplay: '+91 91593 12491',
  whatsappMessage: 'Hi Vision2Print, I need help with 3D printing and a quote.',
  whatsappUrl: `https://wa.me/919159312491?text=${encodeURIComponent(
    'Hi Vision2Print, I need help with 3D printing and a quote.'
  )}`,
  instagramUrl:
    'https://www.instagram.com/vision2print_3d?utm_source=qr&lqvp=MXZjZXJldnlsY2ZjbA%3D%3D#',
  instagramHandle: '@vision2print_3d',
  email: '',
  mailtoUrl: '',
  address: '',
  deliveryEnabled: false,
};

export const ConfigContext = createContext(null);

function firstNonEmpty(...values) {
  for (const val of values) {
    if (val === undefined || val === null) continue;
    const str = String(val).trim();
    if (str) return str;
  }
  return '';
}

function normalizePhoneDigits(phoneInput) {
  const digits = String(phoneInput || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

export function formatPhoneDisplay(rawPhone, phoneE164 = '') {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('+')) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) {
    const spaced = trimmed.includes(' ')
      ? trimmed
      : `${digits.slice(0, 5)} ${digits.slice(5)}`;
    return `+91 ${spaced}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return phoneE164 || trimmed;
}

export function extractInstagramHandle(instagramUrl) {
  const raw = String(instagramUrl || '').trim();
  if (!raw) return '';
  if (!/^https?:\/\//i.test(raw)) {
    const clean = raw.replace(/^@+/, '').split(/[/?#]/)[0];
    return clean ? `@${clean}` : '';
  }
  try {
    const parsed = new URL(raw);
    const segment = parsed.pathname.split('/').find(Boolean);
    if (segment && !['p', 'reel', 'reels', 'stories', 'explore'].includes(segment.toLowerCase())) {
      return `@${segment.replace(/^@+/, '')}`;
    }
  } catch {
    // Fallback to label below
  }
  return 'Instagram';
}

function trimHandleAndSlashes(value) {
  let clean = String(value || '').trim();
  while (clean.startsWith('@') || clean.startsWith('/')) {
    clean = clean.slice(1);
  }
  while (clean.endsWith('/')) {
    clean = clean.slice(0, -1);
  }
  return clean;
}

function resolvePhoneE164(rawPhoneE164, digitsFromPhone) {
  if (rawPhoneE164) {
    return rawPhoneE164.startsWith('+')
      ? rawPhoneE164
      : `+${normalizePhoneDigits(rawPhoneE164)}`;
  }
  return digitsFromPhone ? `+${digitsFromPhone}` : '';
}

function normalizePhoneFields(raw) {
  const rawPhone = firstNonEmpty(
    raw.phoneDisplay,
    raw.phoneNumber,
    raw.phno,
    raw.phone,
    raw.mobile,
    raw.contactNumber,
    raw.contacts?.phno,
    raw.contacts?.phone,
    raw.contacts?.phoneNumber
  );
  const rawTelUrl = firstNonEmpty(raw.telUrl, raw.contacts?.telUrl);
  const rawPhoneE164 = firstNonEmpty(
    raw.phoneE164,
    raw.contacts?.phoneE164,
    rawTelUrl ? rawTelUrl.replace(/^tel:/i, '').trim() : ''
  );
  const phoneDisplay = rawPhone || rawPhoneE164;
  const digitsFromPhone = normalizePhoneDigits(rawPhoneE164 || phoneDisplay);
  const phoneE164 = resolvePhoneE164(rawPhoneE164, digitsFromPhone);
  const fallbackTelUrl = phoneE164 ? `tel:${phoneE164}` : '';
  const telUrl = rawTelUrl || fallbackTelUrl;
  const phoneFormatted = formatPhoneDisplay(phoneDisplay, phoneE164);

  return { phoneDisplay, phoneFormatted, phoneE164, telUrl };
}

function buildWhatsappUrl(waDigitsFromNum, waMsg, rawWaUrlInput) {
  if (!waDigitsFromNum) return rawWaUrlInput;
  if (waMsg) {
    return `https://wa.me/${waDigitsFromNum}?text=${encodeURIComponent(waMsg)}`;
  }
  return `https://wa.me/${waDigitsFromNum}`;
}

function normalizeWhatsappFields(raw) {
  const rawWaValue = firstNonEmpty(
    raw.whatsappNumber,
    raw.whatsapp,
    raw.whatsappNo,
    raw.whatsappPhone,
    raw.social?.whatsappNumber,
    raw.social?.whatsapp,
    raw.socialMedia?.whatsappNumber,
    raw.socialMedia?.whatsapp
  );
  const isRawValueUrl = /^https?:\/\//i.test(rawWaValue);
  const rawWaUrlInput = firstNonEmpty(
    raw.whatsappUrl,
    raw.social?.whatsappUrl,
    raw.socialMedia?.whatsappUrl,
    isRawValueUrl ? rawWaValue : ''
  );
  const waDigitsFromNum = isRawValueUrl ? '' : normalizePhoneDigits(rawWaValue);
  let waDigitsFromUrl = '';
  if (!waDigitsFromNum && rawWaUrlInput) {
    const waMatch = /(?:wa\.me\/|phone=)(\d+)/i.exec(rawWaUrlInput);
    if (waMatch) {
      waDigitsFromUrl = normalizePhoneDigits(waMatch[1]);
    }
  }
  const whatsappNumber = waDigitsFromNum || waDigitsFromUrl;
  const whatsappMessage = String(
    raw.whatsappMessage ?? DEFAULT_STOREFRONT.whatsappMessage
  ).trim();
  const whatsappUrl = buildWhatsappUrl(waDigitsFromNum, whatsappMessage, rawWaUrlInput);
  let whatsappDisplay = '';
  if (whatsappNumber) {
    whatsappDisplay = formatPhoneDisplay(whatsappNumber);
  } else if (whatsappUrl) {
    whatsappDisplay = 'Chat on WhatsApp';
  }

  return { whatsappNumber, whatsappDisplay, whatsappMessage, whatsappUrl };
}

function normalizeInstagramFields(raw) {
  const rawInstagram = firstNonEmpty(
    raw.instagramUrl,
    raw.instagram,
    raw.instagramHandle,
    raw.social?.instagramUrl,
    raw.social?.instagram,
    raw.socialMedia?.instagramUrl,
    raw.socialMedia?.instagram
  );
  let instagramUrl = '';
  if (rawInstagram) {
    if (/^https?:\/\//i.test(rawInstagram)) {
      instagramUrl = rawInstagram;
    } else {
      const cleanHandle = trimHandleAndSlashes(rawInstagram);
      instagramUrl = cleanHandle ? `https://www.instagram.com/${cleanHandle}/` : '';
    }
  }
  const instagramHandle = instagramUrl ? extractInstagramHandle(instagramUrl) : '';
  return { instagramUrl, instagramHandle };
}

function normalizeEmailFields(raw) {
  const rawEmail = firstNonEmpty(
    raw.email,
    raw.contactEmail,
    raw.emailAddress,
    raw.contacts?.email
  );
  const rawMailto = firstNonEmpty(raw.mailtoUrl, raw.contacts?.mailtoUrl);
  const email = rawEmail || (rawMailto ? rawMailto.replace(/^mailto:/i, '').trim() : '');
  const fallbackMailto = email ? `mailto:${email}` : '';
  const mailtoUrl = rawMailto || fallbackMailto;
  return { email, mailtoUrl };
}

export function normalizeStorefront(raw) {
  if (!raw || typeof raw !== 'object') return DEFAULT_STOREFRONT;

  const phoneFields = normalizePhoneFields(raw);
  const whatsappFields = normalizeWhatsappFields(raw);
  const instagramFields = normalizeInstagramFields(raw);
  const emailFields = normalizeEmailFields(raw);
  const address = firstNonEmpty(
    raw.address,
    raw.workshopAddress,
    raw.location,
    raw.contacts?.address
  );
  const deliveryEnabled = raw.deliveryEnabled === true;

  return {
    ...phoneFields,
    ...whatsappFields,
    ...instagramFields,
    ...emailFields,
    address,
    deliveryEnabled,
  };
}

function resolveArrayField(primary, fallback) {
  if (Array.isArray(primary)) return primary;
  if (Array.isArray(fallback)) return fallback;
  return [];
}

export function normalizeTechnologies(rawTechs) {
  if (!Array.isArray(rawTechs) || rawTechs.length === 0) return TECHNOLOGIES;
  const activeTechs = rawTechs
    .filter((t) => t && t.active !== false)
    .map((t) => {
      const id = String(t.id || t.name || '').trim();
      const base = TECHNOLOGIES.find((d) => d.id === id) || {};
      const desc = t.summary || t.description || base.summary || '';
      return {
        ...base,
        ...t,
        id: id || base.id || 'FDM',
        name: t.name || id || base.name || 'FDM',
        fullName: t.fullName || base.fullName || t.name || id,
        summary: desc,
        description: desc,
        highlights: resolveArrayField(t.highlights, base.highlights),
        supportedMaterials: resolveArrayField(t.supportedMaterials, base.supportedMaterials),
        minLayerHeight: t.minLayerHeight || base.minLayerHeight || '0.12 mm',
      };
    });
  return activeTechs.length > 0 ? activeTechs : TECHNOLOGIES;
}

export function normalizeMaterials(rawMaterials) {
  if (!Array.isArray(rawMaterials) || rawMaterials.length === 0) return MATERIALS;
  const activeMats = rawMaterials
    .filter((m) => m && m.active !== false)
    .map((m) => {
      const id = String(m.id || m.name || '').trim();
      const base = MATERIALS.find((d) => d.id === id) || {};
      const desc = m.tagline || m.description || base.tagline || '';
      return {
        ...base,
        ...m,
        id: id || base.id || 'PLA',
        name: m.name || id || base.name || 'PLA',
        fullName: m.fullName || base.fullName || m.name || id,
        technology: m.technology || base.technology || 'FDM',
        tagline: desc,
        description: desc,
        finish: m.finish || base.finish || '',
        badge: m.badge || base.badge || 'Standard',
        densityGcm3: Number(m.densityGcm3 ?? base.densityGcm3 ?? 1.24),
        pricePerGram: m.pricePerGram ?? base.pricePerGram ?? null,
        ratePerMinute: m.ratePerMinute ?? base.ratePerMinute ?? null,
      };
    });
  return activeMats.length > 0 ? activeMats : MATERIALS;
}

export function normalizeColors(rawColors) {
  if (!Array.isArray(rawColors) || rawColors.length === 0) return COLOR_SWATCHES;
  const activeColors = rawColors
    .filter((c) => c && c.active !== false)
    .map((c, idx) => ({
      id: String(c.id || c.name || `color-${idx}`).toLowerCase().replace(/\s+/g, '-'),
      name: String(c.name || 'Color').trim(),
      hex: String(c.hex || '#18181B').trim(),
      bordered: Boolean(c.bordered),
      active: true,
    }));
  return activeColors.length > 0 ? activeColors : COLOR_SWATCHES;
}

export function normalizeLayerHeights(rawLayers) {
  if (!Array.isArray(rawLayers) || rawLayers.length === 0) return PRINT_QUALITIES;
  const activeLayers = rawLayers
    .filter((l) => l && l.active !== false)
    .map((l) => {
      const value = String(l.value || l.layerHeight || l.label || '').trim();
      const baseQuality =
        PRINT_QUALITIES.find((q) => q.layerHeight === value) ||
        LAYER_HEIGHTS.find((lh) => lh.value === value) ||
        {};
      const qualityId = String(
        l.qualityId || baseQuality.id || baseQuality.qualityId || 'standard'
      )
        .trim()
        .toLowerCase();
      return {
        id: qualityId,
        qualityId,
        label: l.title || baseQuality.label || `${value} mm`,
        layerHeight: value,
        value,
        description: l.description || baseQuality.description || `${value} mm layers`,
      };
    })
    .filter((l) => l.layerHeight);

  return activeLayers.length > 0 ? activeLayers : PRINT_QUALITIES;
}

export function normalizeInfillOptions(rawInfills) {
  if (!Array.isArray(rawInfills) || rawInfills.length === 0) return INFILL_OPTIONS;
  const values = rawInfills
    .filter((item) => {
      if (typeof item === 'number') return Number.isFinite(item);
      return item && item.active !== false && Number.isFinite(Number(item.value));
    })
    .map((item) => (typeof item === 'number' ? item : Number(item.value)))
    .filter((n) => n >= 1 && n <= 100)
    .sort((a, b) => a - b);

  const unique = Array.from(new Set(values));
  return unique.length > 0 ? unique : INFILL_OPTIONS;
}

export function ConfigProvider({ children }) {
  const [storefrontDoc, setStorefrontDoc] = useState(null);
  const [catalogDoc, setCatalogDoc] = useState(null);
  const [pricingDoc, setPricingDoc] = useState(null);

  useEffect(() => {
    if (!db || !isFirebaseConfigured) return undefined;
    if (process.env.NODE_ENV === 'test' && !onSnapshot?._isMockFunction) {
      return undefined;
    }

    const unsubStorefront = onSnapshot(
      doc(db, 'config', 'storefront'),
      (snap) => {
        setStorefrontDoc(snap.exists() ? snap.data() : null);
      },
      () => {
        // Keep defaults if offline or rules block read
      }
    );

    const unsubCatalog = onSnapshot(
      doc(db, 'config', 'catalog'),
      (snap) => {
        setCatalogDoc(snap.exists() ? snap.data() : null);
      },
      () => {
        // Keep defaults if offline or rules block read
      }
    );

    const unsubPricing = onSnapshot(
      doc(db, 'config', 'pricing'),
      (snap) => {
        setPricingDoc(snap.exists() ? snap.data() : null);
      },
      () => {
        // Keep defaults if offline or rules block read
      }
    );

    return () => {
      unsubStorefront();
      unsubCatalog();
      unsubPricing();
    };
  }, []);

  const value = useMemo(() => {
    const storefront = normalizeStorefront(storefrontDoc);
    const technologies = normalizeTechnologies(catalogDoc?.technologies);
    const materials = normalizeMaterials(catalogDoc?.materials);
    const colors = normalizeColors(catalogDoc?.colors);
    const layerHeights = normalizeLayerHeights(catalogDoc?.layerHeights);
    const infillOptions = normalizeInfillOptions(catalogDoc?.infillPercentages);
    const pricing = pricingDoc || null;

    return {
      storefront,
      technologies,
      materials,
      colors,
      layerHeights,
      infillOptions,
      pricing,
    };
  }, [storefrontDoc, catalogDoc, pricingDoc]);

  return <ConfigContext.Provider value={value}>{children}</ConfigContext.Provider>;
}

export function useConfig() {
  const ctx = useContext(ConfigContext);
  if (!ctx) {
    return {
      storefront: DEFAULT_STOREFRONT,
      technologies: TECHNOLOGIES,
      materials: MATERIALS,
      colors: COLOR_SWATCHES,
      layerHeights: PRINT_QUALITIES,
      infillOptions: INFILL_OPTIONS,
      pricing: null,
    };
  }
  return ctx;
}
