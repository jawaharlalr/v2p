import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Package,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  Truck,
  FileUp,
  ArrowRight,
  AlertCircle,
  MapPin,
  Phone,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { ORDER_STAGES } from '../data/catalog';
import { formatIndianPhoneDisplay, formatRoundedCurrency } from '../utils/quotePricing';
import { OrdersPageSkeleton } from '../components/SkeletonLoader';

const STAGE_ICONS = {
  'Order Placed': ClipboardCheck,
  Printing: Cpu,
  Packed: Package,
  Delivered: Truck,
};

function normalizeStageKey(status) {
  switch (status) {
    case 'Slicing & Prep':
    case '3D Printing':
      return 'Printing';
    case 'Quality Check':
      return 'Packed';
    case 'Shipped / Delivered':
      return 'Delivered';
    default:
      return status || 'Order Placed';
  }
}

function formatOrderDate(timestamp) {
  if (!timestamp) return 'Just now';
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  return date.toLocaleString('en-IN', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getStepperCircleStyle(isCompleted, isCurrent) {
  if (isCompleted) return 'border-orange-600 bg-orange-600 text-white';
  if (isCurrent) return 'border-orange-600 bg-white text-orange-600 ring-4 ring-orange-500/15';
  return 'border-slate-300 bg-white text-slate-400';
}

function OrderTrackingStepper({ currentStatus }) {
  const normalizedKey = normalizeStageKey(currentStatus);
  const currentIndex = Math.max(
    0,
    ORDER_STAGES.findIndex((s) => s.key === normalizedKey)
  );

  return (
    <div className="mt-4 rounded-xl bg-slate-50 p-4 sm:p-5 border border-slate-200">
      {/* Desktop / Tablet Horizontal Progress Flow */}
      <div className="hidden md:block">
        <div className="relative flex items-start justify-between">
          <div
            className="absolute left-6 right-6 top-5 h-0.5 bg-slate-300"
            aria-hidden="true"
          />
          <div
            className="absolute left-6 top-5 h-0.5 bg-orange-600 transition-all duration-500"
            style={{
              width: `calc(${(currentIndex / (ORDER_STAGES.length - 1)) * 100}% - 3rem * ${
                currentIndex / (ORDER_STAGES.length - 1)
              })`,
            }}
            aria-hidden="true"
          />

          {ORDER_STAGES.map((stage, idx) => {
            const Icon = STAGE_ICONS[stage.key] || Package;
            const isCompleted = idx < currentIndex;
            const isCurrent = idx === currentIndex;

            return (
              <div
                key={stage.key}
                className="relative z-10 flex w-1/4 flex-col items-center px-1 text-center"
              >
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-full border-2 transition-colors ${getStepperCircleStyle(
                    isCompleted,
                    isCurrent
                  )}`}
                >
                  {isCompleted ? (
                    <CheckCircle2 className="h-5 w-5" />
                  ) : (
                    <Icon className="h-4 w-4" />
                  )}
                </div>
                <p
                  className={`mt-2.5 text-xs font-bold ${
                    isCompleted || isCurrent ? 'text-slate-900' : 'text-slate-400'
                  }`}
                >
                  {stage.label}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile Vertical Progress Flow */}
      <div className="space-y-3 md:hidden">
        {ORDER_STAGES.map((stage, idx) => {
          const Icon = STAGE_ICONS[stage.key] || Package;
          const isCompleted = idx < currentIndex;
          const isCurrent = idx === currentIndex;
          const isLast = idx === ORDER_STAGES.length - 1;

          return (
            <div key={stage.key} className="relative flex items-start gap-3">
              {!isLast && (
                <div
                  className={`absolute left-4 top-8 h-full w-0.5 -translate-x-1/2 ${
                    isCompleted ? 'bg-orange-600' : 'bg-slate-300'
                  }`}
                  aria-hidden="true"
                />
              )}
              <div
                className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 ${getStepperCircleStyle(
                  isCompleted,
                  isCurrent
                )}`}
              >
                {isCompleted ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <Icon className="h-3.5 w-3.5" />
                )}
              </div>
              <div className="pb-2">
                <p
                  className={`text-xs font-bold ${
                    isCompleted || isCurrent ? 'text-slate-900' : 'text-slate-400'
                  }`}
                >
                  {stage.label}
                  {isCurrent && (
                    <span className="ml-2 rounded bg-orange-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-orange-700 border border-orange-200">
                      Active
                    </span>
                  )}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Orders() {
  const { user, isFirebaseConfigured: firebaseReady } = useAuth();
  const location = useLocation();
  const newOrderNumber = location.state?.newOrderNumber || '';

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(Boolean(user && db && isFirebaseConfigured));
  const [error, setError] = useState('');
  const [expandedOrderIds, setExpandedOrderIds] = useState({});

  useEffect(() => {
    if (!user || !db || !firebaseReady) {
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setError('');

    const q = query(collection(db, 'orders'), where('userId', '==', user.uid));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis?.() || 0;
            const tb = b.createdAt?.toMillis?.() || 0;
            return tb - ta;
          });
        setOrders(fetched);
        setLoading(false);
      },
      (err) => {
        if (err?.code === 'permission-denied') {
          setError(
            'Firestore permission denied. In Firebase Console -> Firestore Database -> Rules, publish the security rules from firestore.rules and reload.'
          );
        } else {
          setError(err.message || 'Unable to fetch orders from Firestore.');
        }
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [user, firebaseReady]);

  const toggleExpanded = (orderId) => {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  if (loading) {
    return <OrdersPageSkeleton />;
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <div className="mb-6 flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-orange-600">
            Order Tracking
          </span>
          <h1 className="mt-1 text-3xl font-extrabold text-slate-900 sm:text-4xl">
            Orders &amp; Workshop Queue
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track order progress from placement through printing, packing, and delivery.
          </p>
        </div>

        <Link to="/quote" className="btn-primary self-start sm:self-auto">
          <FileUp className="h-4 w-4" />
          <span>Upload 3D Model</span>
        </Link>
      </div>

      {newOrderNumber && (
        <div className="mb-6 flex items-start gap-3 rounded-xl bg-emerald-50 p-4 border border-emerald-200">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
          <p className="text-sm font-bold text-emerald-900">
            Job <span className="font-mono">{newOrderNumber}</span> logged in production queue.
          </p>
        </div>
      )}

      {!firebaseReady && (
        <div className="mb-6 flex items-start gap-2.5 rounded-lg bg-amber-50 p-4 text-xs text-amber-800 border border-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>
            {process.env.NODE_ENV === 'production'
              ? 'Firebase environment variables (REACT_APP_FIREBASE_*) were missing during build. Add them in your hosting provider environment variables and redeploy to track live Firestore orders.'
              : 'Firebase is not configured yet. Update .env with your Firebase credentials to store and track live Firestore orders.'}
          </span>
        </div>
      )}

      {error && (
        <div className="mb-6 flex items-start gap-2 rounded-lg bg-red-50 p-4 text-xs font-medium text-red-700 border border-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {orders.length === 0 ? (
        <div className="workshop-card rounded-xl p-8 text-center sm:p-12">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-zinc-100 text-orange-600 border border-slate-200">
            <Package className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-xl font-extrabold text-slate-900">No active jobs</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Upload a 3D model on the Instant Quote page and place an order from your cart to
            monitor fabrication progress here.
          </p>
          <div className="mt-6">
            <Link to="/quote" className="btn-primary">
              <span>Upload 3D Model</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {orders.map((order, orderIdx) => {
            const displayStatus = normalizeStageKey(order.status);
            const isDelivered = displayStatus === 'Delivered';
            const isExpanded = Boolean(expandedOrderIds[order.id]);
            const totalQty = (order.items || []).reduce(
              (sum, item) => sum + Number(item.quantity || 1),
              0
            );

            return (
              <article key={order.id} className="workshop-card rounded-xl p-5 sm:p-6">
                {/* Main Summary Details (Always Visible) */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white tabular-nums">
                        S.No {orderIdx + 1}
                      </span>
                      <h2 className="font-mono text-lg font-extrabold text-slate-900 sm:text-xl">
                        {order.orderNumber || `V2P-${order.id.slice(0, 6).toUpperCase()}`}
                      </h2>
                      <span
                        className={`rounded px-2.5 py-0.5 font-mono text-xs font-bold border ${
                          isDelivered
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-orange-50 text-orange-700 border-orange-200'
                        }`}
                      >
                        {displayStatus}
                      </span>
                    </div>
                    <p className="mt-1.5 font-mono text-xs text-slate-500">
                      Logged {formatOrderDate(order.createdAt)} · {order.items?.length || 0}{' '}
                      {order.items?.length === 1 ? 'file' : 'files'} ({totalQty}{' '}
                      {totalQty === 1 ? 'unit' : 'units'})
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p className="text-xs text-slate-500">Order Total</p>
                      <p className="font-display text-xl font-extrabold text-emerald-700 tabular-nums">
                        {formatRoundedCurrency(order.totalAmount)}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleExpanded(order.id)}
                      aria-expanded={isExpanded}
                      className="btn-secondary min-h-[44px] px-4 text-xs sm:text-sm"
                    >
                      <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Progress Flow (Always Visible) */}
                <OrderTrackingStepper currentStatus={order.status} />

                {/* Full Details (Expanded View Only) */}
                {isExpanded && (
                  <div className="mt-5 grid gap-5 border-t border-slate-200 pt-5 lg:grid-cols-12">
                    <div className="space-y-3 lg:col-span-8">
                      <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Parts &amp; Print Specifications ({order.items?.length || 0})
                      </p>
                      {(order.items || []).map((item, idx) => (
                        <div
                          key={`${order.id}-item-${idx}`}
                          className="rounded-lg bg-slate-50 p-4 text-xs border border-slate-200 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
                                S.No {idx + 1}
                              </span>
                              <p className="font-mono text-sm font-bold text-slate-900 truncate">
                                {item.fileName}
                              </p>
                              {item.fileFormat && (
                                <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-700 border border-slate-200">
                                  .{item.fileFormat}
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-sm font-extrabold text-emerald-700 tabular-nums">
                              {formatRoundedCurrency(item.totalPrice)}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 text-[11px]">
                            <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
                              <span className="block text-slate-500">Process &amp; Material</span>
                              <p className="mt-0.5 font-semibold text-slate-900">
                                {item.technology || 'FDM'} · {item.material}
                              </p>
                            </div>
                            <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
                              <span className="block text-slate-500">Color</span>
                              <p className="mt-0.5 flex items-center gap-1.5 font-semibold text-slate-900">
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full border border-slate-300"
                                  style={{ backgroundColor: item.color?.hex || '#18181B' }}
                                />
                                <span>{item.color?.name || 'Pitch Black'}</span>
                              </p>
                            </div>
                            <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
                              <span className="block text-slate-500">Layer &amp; Infill</span>
                              <p className="mt-0.5 font-mono font-semibold text-slate-900">
                                {item.layerHeight} · {item.infill}%
                              </p>
                            </div>
                            <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
                              <span className="block text-slate-500">Scale &amp; Dimensions</span>
                              <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                                {item.scalePercent || 100}%
                                {item.dimensions
                                  ? ` · ${item.dimensions.lengthMm}×${item.dimensions.widthMm}×${item.dimensions.heightMm} mm`
                                  : ''}
                              </p>
                            </div>
                            <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
                              <span className="block text-slate-500">Filament, Time &amp; Qty</span>
                              <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                                {item.totalFilamentGrams || item.unitWeightGrams || 0} g
                                {item.supportWeightGrams ? ` (${item.supportWeightGrams}g supp)` : ''}{' '}
                                · {item.estimatedPrintTimeLabel || '--'} · Qty {item.quantity} ×{' '}
                                <span className="text-emerald-700">
                                  {formatRoundedCurrency(item.unitPrice)}
                                </span>
                              </p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-4 lg:col-span-4">
                      <div>
                        <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                          {(order.fulfillmentMethod || order.shippingAddress?.fulfillmentMethod) === 'takeaway'
                            ? 'Take Away & Contact'
                            : 'Delivery Address & Contact'}
                        </p>
                        <div className="rounded-lg bg-slate-50 p-4 text-xs text-slate-600 border border-slate-200 space-y-2">
                          <p className="flex items-center gap-2 font-bold text-slate-900">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-orange-600" />
                            <span>{order.shippingAddress?.fullName || order.userName}</span>
                          </p>
                          {order.shippingAddress?.street && (
                            <p className="pl-5">{order.shippingAddress.street}</p>
                          )}
                          {[order.shippingAddress?.city, order.shippingAddress?.postalCode].some(Boolean) && (
                            <p className="pl-5">
                              {[order.shippingAddress?.city, order.shippingAddress?.postalCode]
                                .filter(Boolean)
                                .join(', ')}
                            </p>
                          )}
                          {order.shippingAddress?.country && (
                            <p className="pl-5">{order.shippingAddress.country}</p>
                          )}
                          {order.shippingAddress?.phone && (
                            <p className="flex items-center gap-2 font-mono font-semibold text-slate-800">
                              <Phone className="h-3.5 w-3.5 shrink-0 text-orange-600" />
                              <span>{formatIndianPhoneDisplay(order.shippingAddress.phone)}</span>
                            </p>
                          )}
                        </div>
                      </div>

                      <div>
                        <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                          Order Summary
                        </p>
                        <div className="rounded-lg bg-slate-50 p-4 text-xs border border-slate-200 space-y-2">
                          <div className="flex justify-between text-slate-600">
                            <span>Order Email</span>
                            <span className="font-mono text-slate-900 truncate max-w-[180px]">
                              {order.userEmail || '--'}
                            </span>
                          </div>
                          <div className="flex justify-between text-slate-600">
                            <span>Total Parts</span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {totalQty}
                            </span>
                          </div>
                          {Number(order.otherChargesTotal || 0) > 0 && (
                            <div className="flex justify-between text-slate-600">
                              <span>Other Charges</span>
                              <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                                {formatRoundedCurrency(order.otherChargesTotal)}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-slate-900">
                            <span>Total Amount</span>
                            <span className="font-mono text-sm text-emerald-700 tabular-nums">
                              {formatRoundedCurrency(order.totalAmount)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
