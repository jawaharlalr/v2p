import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShoppingBag,
  Trash2,
  Minus,
  Plus,
  MapPin,
  ShieldCheck,
  ArrowRight,
  AlertCircle,
  FileBox,
  FileUp,
  Store,
  Truck,
} from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { formatRoundedCurrency } from '../utils/quotePricing';
import { CartPageSkeleton } from '../components/SkeletonLoader';

export default function Cart() {
  const { user, isFirebaseConfigured } = useAuth();
  const { storefront } = useConfig();
  const deliveryEnabled = Boolean(storefront?.deliveryEnabled);
  const {
    cartItems,
    cartLoading,
    cartError,
    cartSummary,
    updateItemQuantity,
    removeFromCart,
    placeOrder,
  } = useCart();
  const navigate = useNavigate();

  const [fulfillmentMethod, setFulfillmentMethod] = useState('takeaway');

  useEffect(() => {
    if (!deliveryEnabled && fulfillmentMethod === 'delivery') {
      setFulfillmentMethod('takeaway');
    }
  }, [deliveryEnabled, fulfillmentMethod]);
  const [fullName, setFullName] = useState(user?.displayName || '');
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [country, setCountry] = useState('India');
  const [phone, setPhone] = useState('');

  const [placingOrder, setPlacingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [updatingItemId, setUpdatingItemId] = useState('');

  const handleQtyChange = async (item, nextQty) => {
    setCheckoutError('');
    setUpdatingItemId(item.id);
    try {
      await updateItemQuantity(item, nextQty);
    } catch (err) {
      setCheckoutError(err.message || 'Unable to re-slice batch quantity.');
    } finally {
      setUpdatingItemId('');
    }
  };

  const handleRemove = async (itemId) => {
    setUpdatingItemId(itemId);
    try {
      await removeFromCart(itemId);
    } finally {
      setUpdatingItemId('');
    }
  };

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    setCheckoutError('');

    const effectiveMethod =
      deliveryEnabled && fulfillmentMethod === 'delivery' ? 'delivery' : 'takeaway';

    const phoneDigits = String(phone || '').replace(/\D/g, '');
    const normalizedLocalPhone =
      phoneDigits.length === 12 && phoneDigits.startsWith('91')
        ? phoneDigits.slice(2)
        : phoneDigits.length === 11 && phoneDigits.startsWith('0')
        ? phoneDigits.slice(1)
        : phoneDigits.slice(0, 10);

    if (!fullName.trim() || normalizedLocalPhone.length !== 10) {
      setCheckoutError('Please enter your name and valid 10-digit phone number.');
      return;
    }

    const formattedPhone = `+91 ${normalizedLocalPhone}`;

    if (
      effectiveMethod === 'delivery' &&
      (!street.trim() || !city.trim() || !postalCode.trim())
    ) {
      setCheckoutError('Please complete all required delivery address and phone fields.');
      return;
    }

    const shippingAddress =
      effectiveMethod === 'delivery'
        ? {
            fulfillmentMethod: 'delivery',
            fullName: fullName.trim(),
            street: street.trim(),
            city: city.trim(),
            postalCode: postalCode.trim(),
            country: country.trim() || 'India',
            phone: formattedPhone,
          }
        : {
            fulfillmentMethod: 'takeaway',
            fullName: fullName.trim(),
            street: storefront?.address
              ? `Take Away — ${storefront.address}`
              : 'Take Away (Workshop Pickup)',
            city: '',
            postalCode: '',
            country: '',
            phone: formattedPhone,
          };

    setPlacingOrder(true);
    try {
      const result = await placeOrder({
        fulfillmentMethod: effectiveMethod,
        shippingAddress,
      });

      navigate('/orders', {
        state: {
          newOrderNumber: result.orderNumber,
        },
      });
    } catch (err) {
      setCheckoutError(err.message || 'Could not place order. Please try again.');
    } finally {
      setPlacingOrder(false);
    }
  };

  if (cartLoading) {
    return <CartPageSkeleton />;
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <div className="mb-6 flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-orange-600">
            Job Cart
          </span>
          <h1 className="mt-1 text-3xl font-extrabold text-slate-900 sm:text-4xl">
            Configured Print Jobs
          </h1>
        </div>

        <Link to="/quote" className="btn-secondary self-start sm:self-auto">
          <FileUp className="h-4 w-4 text-orange-600" />
          <span>Upload Another Model</span>
        </Link>
      </div>

      {!isFirebaseConfigured && (
        <div className="mb-6 flex items-start gap-2.5 rounded-lg bg-amber-50 p-4 text-xs text-amber-800 border border-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Firebase is currently using placeholder values in <code className="font-mono font-semibold">.env</code>. Configure valid credentials to sync cart items and save orders to Firestore.
          </span>
        </div>
      )}

      {cartError && (
        <div className="mb-6 flex items-start gap-2 rounded-lg bg-red-50 p-4 text-xs font-medium text-red-700 border border-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{cartError}</span>
        </div>
      )}

      {cartItems.length === 0 ? (
        <div className="workshop-card rounded-xl p-8 text-center sm:p-12">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-zinc-100 text-orange-600 border border-slate-200">
            <ShoppingBag className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-xl font-extrabold text-slate-900">Your print cart is empty</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Upload a .STL, .OBJ, or .3MF file on the Instant Quote page to configure part
            specifications and pricing.
          </p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/quote" className="btn-primary">
              <span>Upload 3D Model</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* Cart Items List */}
          <div className="space-y-4 lg:col-span-7">
            {cartItems.map((item, index) => {
              const busy = updatingItemId === item.id;
              return (
                <div
                  key={item.id}
                  className="workshop-card rounded-xl p-5 transition-colors hover:border-slate-400"
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-orange-600 border border-slate-200">
                        <FileBox className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white tabular-nums">
                            S.No {index + 1}
                          </span>
                          <h3 className="truncate font-mono text-sm font-bold text-slate-900 sm:text-base">
                            {item.fileName}
                          </h3>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
                          <span className="rounded bg-slate-900 px-2 py-0.5 font-mono font-bold text-white">
                            {item.technology || 'FDM'} · {item.material}
                          </span>
                          <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono font-semibold border border-slate-200">
                            {item.infill}% Infill
                          </span>
                          <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono font-semibold border border-slate-200">
                            {item.layerHeight}
                          </span>
                          <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono font-semibold border border-slate-200">
                            {item.wallLoops || 2} Walls
                          </span>
                          {item.scalePercent && item.scalePercent !== 100 && (
                            <span className="rounded bg-orange-50 px-2 py-0.5 font-mono font-semibold text-orange-700 border border-orange-200">
                              {item.scalePercent}% Scale
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1.5 rounded bg-zinc-100 px-2 py-0.5 font-semibold border border-slate-200">
                            <span
                              className="h-2.5 w-2.5 rounded-full border border-slate-300"
                              style={{ backgroundColor: item.color?.hex || '#18181B' }}
                            />
                            <span>{item.color?.name || 'Pitch Black'}</span>
                          </span>
                        </div>
                        <p className="mt-2 font-mono text-xs text-slate-500 tabular-nums">
                          {item.totalFilamentGrams ? `${item.totalFilamentGrams} g` : `${item.unitWeightGrams} g/unit`}{' '}
                          · {item.estimatedPrintTimeLabel || '--'} ·{' '}
                          {item.requiredPlates ? `${item.requiredPlates} plate(s) · ` : ''}
                          <span className="font-semibold text-emerald-700">
                            {formatRoundedCurrency(item.unitPrice)} each
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 border-t border-slate-200 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                      <p className="font-display text-xl font-extrabold text-emerald-700 tabular-nums">
                        {formatRoundedCurrency(
                          item.materialCost !== undefined &&
                            item.materialCost !== null &&
                            item.machineCost !== undefined &&
                            item.machineCost !== null
                            ? Math.round(Number(item.materialCost || 0)) +
                                Math.round(Number(item.machineCost || 0)) +
                                Math.round(Number(item.otherChargesTotal || 0))
                            : item.totalPrice
                        )}
                      </p>

                      <div className="flex items-center gap-2">
                        <div className="inline-flex items-center rounded-lg bg-white border border-slate-300">
                          <button
                            type="button"
                            disabled={busy || item.quantity <= 1}
                            onClick={() => handleQtyChange(item, item.quantity - 1)}
                            className="flex h-11 w-11 items-center justify-center text-slate-600 hover:text-slate-900 disabled:opacity-40"
                            aria-label={`Decrease quantity for ${item.fileName}`}
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="min-w-[28px] text-center font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleQtyChange(item, item.quantity + 1)}
                            className="flex h-11 w-11 items-center justify-center text-slate-600 hover:text-slate-900 disabled:opacity-40"
                            aria-label={`Increase quantity for ${item.fileName}`}
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRemove(item.id)}
                          className="flex h-11 w-11 items-center justify-center rounded-lg bg-white border border-slate-300 text-slate-500 hover:border-red-300 hover:bg-red-50 hover:text-red-700 transition-colors"
                          aria-label={`Remove ${item.fileName}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Checkout & Order Summary */}
          <aside className="lg:col-span-5">
            <form onSubmit={handlePlaceOrder} className="workshop-card rounded-xl p-6 space-y-6">
              <div>
                <h2 className="text-xl font-extrabold text-slate-900">Order Summary</h2>
                <div className="mt-4 space-y-2.5 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Material Cost</span>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      {formatRoundedCurrency(cartSummary.totalMaterialCost)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Print Time</span>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      {formatRoundedCurrency(cartSummary.totalMachineCost)}
                    </span>
                  </div>
                  {cartSummary.totalOtherCharges > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Other Charges</span>
                      <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                        {formatRoundedCurrency(cartSummary.totalOtherCharges)}
                      </span>
                    </div>
                  )}
                  <div className="h-px bg-slate-200 my-2" />
                  <div className="flex items-baseline justify-between">
                    <span className="text-base font-bold text-slate-900">
                      Total ({cartSummary.totalUnits} parts)
                    </span>
                    <span className="font-display text-2xl font-extrabold text-emerald-700 tabular-nums">
                      {formatRoundedCurrency(cartSummary.totalAmount)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Fulfillment Option: Take Away / Delivery */}
              <div className="border-t border-slate-200 pt-5 space-y-3.5">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <MapPin className="h-4 w-4 text-orange-600" />
                  <span>
                    {deliveryEnabled && fulfillmentMethod === 'delivery'
                      ? 'Delivery Address'
                      : 'Take Away & Contact Details'}
                  </span>
                </div>

                <div
                  role="radiogroup"
                  aria-label="Order fulfillment method"
                  className="grid grid-cols-2 gap-2.5"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={fulfillmentMethod === 'takeaway'}
                    onClick={() => {
                      setFulfillmentMethod('takeaway');
                      setCheckoutError('');
                    }}
                    className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors ${
                      fulfillmentMethod === 'takeaway'
                        ? 'border-orange-600 bg-orange-50/70 text-slate-900 ring-1 ring-orange-600'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                      <Store className="h-3.5 w-3.5 text-orange-600" />
                      <span>Take Away</span>
                    </span>
                    <span className="text-[11px] text-slate-500">Workshop pickup</span>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={deliveryEnabled && fulfillmentMethod === 'delivery'}
                    aria-disabled={!deliveryEnabled}
                    disabled={!deliveryEnabled}
                    onClick={() => {
                      if (!deliveryEnabled) return;
                      setFulfillmentMethod('delivery');
                      setCheckoutError('');
                    }}
                    className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors ${
                      !deliveryEnabled
                        ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400 opacity-80'
                        : fulfillmentMethod === 'delivery'
                        ? 'border-orange-600 bg-orange-50/70 text-slate-900 ring-1 ring-orange-600'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                        <Truck className="h-3.5 w-3.5 text-orange-600" />
                        <span>Delivery</span>
                      </span>
                      {!deliveryEnabled && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          Coming Soon
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500">Courier dispatch</span>
                  </button>
                </div>

                {fulfillmentMethod === 'takeaway' && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 space-y-1">
                    <p>
                      <span className="font-semibold text-slate-800">Take Away:</span> Pick up your parts directly from our workshop.
                    </p>
                    {storefront?.address && (
                      <p className="text-slate-700">
                        <span className="font-semibold">Workshop Address:</span> {storefront.address}
                      </p>
                    )}
                    {storefront?.email && (
                      <p className="text-slate-700">
                        <span className="font-semibold">Email:</span> {storefront.email}
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label htmlFor="ship-name" className="block text-xs font-semibold text-slate-600 mb-1">
                    {deliveryEnabled && fulfillmentMethod === 'delivery'
                      ? 'Recipient Full Name *'
                      : 'Full Name *'}
                  </label>
                  <input
                    id="ship-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Arjun Mehta"
                    className="workshop-input"
                  />
                </div>

                {deliveryEnabled && fulfillmentMethod === 'delivery' && (
                  <>
                    <div>
                      <label htmlFor="ship-street" className="block text-xs font-semibold text-slate-600 mb-1">
                        Street / Building Address *
                      </label>
                      <input
                        id="ship-street"
                        type="text"
                        required
                        value={street}
                        onChange={(e) => setStreet(e.target.value)}
                        placeholder="18, 2nd Main Road, Velachery"
                        className="workshop-input"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="ship-city" className="block text-xs font-semibold text-slate-600 mb-1">
                          City *
                        </label>
                        <input
                          id="ship-city"
                          type="text"
                          required
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="Chennai"
                          className="workshop-input"
                        />
                      </div>
                      <div>
                        <label htmlFor="ship-zip" className="block text-xs font-semibold text-slate-600 mb-1">
                          State / PIN Code *
                        </label>
                        <input
                          id="ship-zip"
                          type="text"
                          required
                          value={postalCode}
                          onChange={(e) => setPostalCode(e.target.value)}
                          placeholder="TN 600100"
                          className="workshop-input"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div
                  className={`grid grid-cols-1 gap-3 ${
                    deliveryEnabled && fulfillmentMethod === 'delivery' ? 'sm:grid-cols-2' : ''
                  }`}
                >
                  {deliveryEnabled && fulfillmentMethod === 'delivery' && (
                    <div>
                      <label htmlFor="ship-country" className="block text-xs font-semibold text-slate-600 mb-1">
                        Country
                      </label>
                      <input
                        id="ship-country"
                        type="text"
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        className="workshop-input"
                      />
                    </div>
                  )}
                  <div>
                    <label htmlFor="ship-phone" className="block text-xs font-semibold text-slate-600 mb-1">
                      Phone *
                    </label>
                    <div className="flex items-stretch">
                      <span className="inline-flex items-center rounded-l-lg border border-r-0 border-slate-300 bg-slate-100 px-3 font-mono text-xs font-bold text-slate-700">
                        +91
                      </span>
                      <input
                        id="ship-phone"
                        type="tel"
                        inputMode="numeric"
                        required
                        value={phone}
                        onChange={(e) => {
                          const raw = String(e.target.value || '').replace(/\D/g, '');
                          const cleaned =
                            raw.length === 12 && raw.startsWith('91')
                              ? raw.slice(2)
                              : raw.length === 11 && raw.startsWith('0')
                              ? raw.slice(1)
                              : raw.slice(0, 10);
                          setPhone(cleaned);
                        }}
                        placeholder="9876543210"
                        className="workshop-input rounded-l-none font-mono"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {checkoutError && (
                <div className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-xs font-medium text-red-700 border border-red-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{checkoutError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={placingOrder || Boolean(updatingItemId) || cartSummary.hasMissingPricing}
                className="btn-primary w-full justify-center py-3.5 text-base"
              >
                {placingOrder ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
                    />
                    <span>Loading</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-5 w-5" />
                    <span>Place Order · {formatRoundedCurrency(cartSummary.totalAmount)}</span>
                  </>
                )}
              </button>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}
