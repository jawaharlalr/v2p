import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  UploadCloud,
  HelpCircle,
  Eye,
  Info,
  Trash2,
  Box,
  ShoppingBag,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  ArrowRight,
  Ruler,
  X,
} from 'lucide-react';
import { COLOR_SWATCHES, PARAMETER_TOOLTIPS } from '../data/catalog';
import { useConfig } from '../context/ConfigContext';
import {
  ALLOWED_MODEL_EXTENSIONS,
  MAX_MODEL_FILE_BYTES,
  buildBrowserSliceResult,
  formatCurrency,
  formatRoundedCurrency,
  generateUniqueId,
  parse3DModelFile,
  resolveLiveHourlyRate,
  rotateCadToWebGLPositions,
} from '../utils/quotePricing';
import {
  enqueueSliceJob,
  fetchPreviewMeshPositions,
  isBackendSlicerConfigured,
  reanalyzeUpload,
  subscribeToSliceJob,
  uploadAndAnalyzeModel,
} from '../services/slicerApi';
import {
  MeshInspectorModal,
  MeshPreviewCanvas,
} from '../components/MeshViewer3D';
import {
  ProcessingBadge,
  QuoteDropzoneSkeleton,
  QuoteEstimateSkeleton,
  SkeletonBlock,
} from '../components/SkeletonLoader';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';

export { resolveLiveHourlyRate };

function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function ParamTooltip({ id, text, activeTooltip, setActiveTooltip }) {
  const isOpen = activeTooltip === id;
  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setActiveTooltip(isOpen ? null : id)}
        onMouseEnter={() => setActiveTooltip(id)}
        onMouseLeave={() => setActiveTooltip((prev) => (prev === id ? null : prev))}
        aria-label={`Help for ${id}`}
        className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-orange-50 hover:text-orange-600 focus:outline-none"
      >
        <HelpCircle className="h-4 w-4" />
      </button>
      {isOpen && (
        <span
          role="tooltip"
          className="absolute left-0 top-7 z-30 w-64 rounded-lg bg-slate-900 p-2.5 text-xs font-normal leading-relaxed text-white shadow-lg"
        >
          {text}
        </span>
      )}
    </span>
  );
}

function updatePartById(partsList, partId, updater) {
  return partsList.map((p) => (p.id === partId ? updater(p) : p));
}

function appendStageToPart(part, st) {
  const alreadyRecorded = part.stageHistory?.some((h) => h.stageName === st.stageName);
  return {
    ...part,
    statusMessage: st.stageName,
    stageProgress: st,
    stageHistory: alreadyRecorded ? part.stageHistory : [...(part.stageHistory || []), st],
  };
}

function partitionValidModelFiles(incoming) {
  const validFiles = [];
  let errorMessage = '';
  for (const file of incoming) {
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!ALLOWED_MODEL_EXTENSIONS.includes(ext)) {
      errorMessage = `Unsupported format (${file.name}). Upload .STL, .OBJ, or .3MF files.`;
      continue;
    }
    if (file.size > MAX_MODEL_FILE_BYTES) {
      errorMessage = `File ${file.name} exceeds the 100 MB size limit.`;
      continue;
    }
    validFiles.push(file);
  }
  return { validFiles, errorMessage };
}

async function resolveOptionalRawCad(analysis) {
  if (Array.isArray(analysis?.previewPositions) && analysis.previewPositions.length >= 9) {
    return new Float32Array(analysis.previewPositions);
  }
  if (!analysis?.previewMeshUrl) return null;
  try {
    const binCad = await fetchPreviewMeshPositions(analysis.previewMeshUrl);
    return binCad && binCad.length >= 9 ? binCad : null;
  } catch {
    return null;
  }
}

async function buildUpdatedPartFromAnalysis(partSnapshot, analysis) {
  const rawCad = await resolveOptionalRawCad(analysis);
  const hasServerMesh = Boolean(rawCad && rawCad.length >= 9);
  const nextParsed = hasServerMesh
    ? {
        ...partSnapshot.parsed,
        parseMethod: analysis.geometry?.parseMethod || partSnapshot.parsed.parseMethod,
        volumeCm3: analysis.geometry?.volumeCm3 ?? partSnapshot.parsed.volumeCm3,
        rawCadPositions: rawCad,
        meshPositions: rotateCadToWebGLPositions(rawCad, null),
      }
    : partSnapshot.parsed;

  return {
    ...partSnapshot,
    parsed: nextParsed,
    uploadId: analysis.uploadId,
    analysis,
    stageHistory: analysis.stagesCompleted || partSnapshot.stageHistory,
    errorMessage: '',
  };
}

function buildBrowserQuotedPart(partSnapshot, { materials, pricingConfig }) {
  const { analysis, sliceResult } = buildBrowserSliceResult({
    parsed: partSnapshot.parsed,
    materialId: partSnapshot.materialId,
    materials,
    layerHeight: partSnapshot.layerHeight,
    infill: partSnapshot.infill,
    scalePercent: partSnapshot.scalePercent,
    unitMultiplier: partSnapshot.unitMultiplier,
    wallLoops: partSnapshot.wallLoops,
    supportsMode: partSnapshot.supportsMode,
    orientationPreset: partSnapshot.orientationPreset,
    quantity: partSnapshot.quantity,
    pricingConfig,
    existingUploadId: partSnapshot.uploadId || '',
  });

  return {
    ...partSnapshot,
    isBrowserEstimated: true,
    uploadId: analysis.uploadId,
    analysis,
    sliceResult,
    sliceState: 'ready',
    sliceStale: false,
    statusMessage: 'Instant quote ready',
    errorMessage: '',
  };
}

function QuoteDropzoneCard({
  fileInputRef,
  isDragging,
  setIsDragging,
  parsingFile,
  hasParts,
  fileError,
  onFilesSelected,
}) {
  const promptText = hasParts
    ? 'Drop more .STL, .OBJ, or .3MF files here, or click to add'
    : 'Drag and drop your 3D model here, or click to select';
  const dragBorderClass = isDragging
    ? 'border-orange-600 bg-orange-50'
    : 'border-slate-300 bg-slate-50/70 hover:border-orange-600 hover:bg-orange-50/30';

  return (
    <section className="workshop-card rounded-xl p-5 sm:p-6">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".stl,.obj,.3mf"
        onChange={(e) => {
          void onFilesSelected(e.target.files);
        }}
        className="hidden"
        id="model-file-upload"
      />

      <label
        htmlFor="model-file-upload"
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
          void onFilesSelected(e.dataTransfer?.files);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${dragBorderClass}`}
      >
        {parsingFile ? (
          <QuoteDropzoneSkeleton showLabel={!hasParts} />
        ) : (
          <>
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-white border border-slate-200 text-orange-600">
              <UploadCloud className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-bold text-slate-900">{promptText}</p>
            <p className="mt-1 text-xs text-slate-500">
              Accepted formats: .STL, .OBJ, .3MF up to 100 MB
            </p>
          </>
        )}
      </label>

      {fileError && (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 border border-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{fileError}</span>
        </div>
      )}
    </section>
  );
}

function resolveAppliedMatRate(pricing, livePricingConfig, materialId, slicing) {
  if (pricing?.materialRatePerGramInr != null) return pricing.materialRatePerGramInr;
  const liveRate = livePricingConfig?.materialCostPerGramInr?.[materialId];
  if (liveRate != null) return liveRate;
  if (slicing?.totalFilamentGrams > 0 && pricing?.materialCost != null) {
    return Math.round((Number(pricing.materialCost) / Number(slicing.totalFilamentGrams)) * 100) / 100;
  }
  return null;
}

function resolveAppliedHourlyRate(pricing, livePricingConfig, materialId, slicing) {
  if (pricing?.machineHourlyRateInr != null) return pricing.machineHourlyRateInr;
  const liveHourly = resolveLiveHourlyRate(livePricingConfig, materialId);
  if (liveHourly != null) return liveHourly;
  if (slicing?.estimatedPrintTimeSeconds > 0 && pricing?.machineCost != null) {
    return (
      Math.round(
        (Number(pricing.machineCost) / (Number(slicing.estimatedPrintTimeSeconds) / 3600)) * 100
      ) / 100
    );
  }
  return null;
}

function resolveOtherChargesInfo(pricing) {
  const otherChargesList = Array.isArray(pricing?.otherCharges) ? pricing.otherCharges : [];
  const otherChargesTotal =
    pricing?.otherChargesTotal != null
      ? Number(pricing.otherChargesTotal)
      : otherChargesList.reduce((s, c) => s + Number(c.amountInr || 0), 0);
  const hasOtherCharges = otherChargesList.length > 0 || otherChargesTotal > 0;
  return { otherChargesTotal, hasOtherCharges };
}

function getAddToCartLabel({ isBusy, isPrintable, hasPricing, hasUser }) {
  if (isBusy) return 'Loading';
  if (!isPrintable) return 'Cannot Order (Printability Blocked)';
  if (!hasPricing) return 'Pricing Unavailable';
  return hasUser ? 'Add Verified Quote to Cart' : 'Sign In & Add to Cart';
}

function renderAddToCartIcon(isBusy, hasValidQuote) {
  if (isBusy) {
    return (
      <span
        aria-hidden="true"
        className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
      />
    );
  }
  if (hasValidQuote) {
    return <ShieldCheck className="h-4 w-4" />;
  }
  return <ShoppingBag className="h-4 w-4" />;
}

function PriceBreakdownDialog({
  partQuantity,
  slicing,
  pricing,
  appliedMatRate,
  appliedHourlyRate,
  hasOtherCharges,
  otherChargesTotal,
  onClose,
}) {
  const matRateLabel = appliedMatRate != null ? `${formatCurrency(appliedMatRate)}/g` : 'rate/g';
  const hourlyLabel = appliedHourlyRate != null ? `${formatCurrency(appliedHourlyRate)}/hr` : 'rate/hr';

  return (
    <dialog
      open
      aria-label="Price Breakdown"
      className="fixed inset-x-3 top-20 z-40 m-0 rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-900 shadow-xl sm:absolute sm:inset-auto sm:right-0 sm:top-8 sm:w-[420px]"
    >
      <div className="mb-2 flex items-center justify-between border-b border-slate-200 pb-2">
        <span className="font-bold text-slate-900">
          {hasOtherCharges
            ? 'Quotation Breakdown'
            : 'Quotation Breakdown (Material + Print Time Only)'}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close price breakdown"
          className="rounded p-1 text-slate-500 hover:text-slate-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-1.5 text-xs">
        <div className="flex justify-between">
          <span className="text-slate-600">
            Material ({slicing.totalFilamentGrams} g × {matRateLabel})
          </span>
          <span className="font-mono font-bold text-emerald-700 tabular-nums">
            {formatRoundedCurrency(pricing.materialCost)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">
            Print Time ({slicing.estimatedPrintTimeLabel} × {hourlyLabel})
          </span>
          <span className="font-mono font-bold text-emerald-700 tabular-nums">
            {formatRoundedCurrency(pricing.machineCost)}
          </span>
        </div>
        {hasOtherCharges && (
          <div className="flex justify-between">
            <span className="text-slate-600">Other Charges</span>
            <span className="font-mono font-bold text-emerald-700 tabular-nums">
              {formatRoundedCurrency(otherChargesTotal)}
            </span>
          </div>
        )}
        <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold">
          <span>
            Total ({partQuantity} unit{partQuantity > 1 ? 's' : ''}, {slicing.requiredPlates} plate)
          </span>
          <span className="font-mono text-emerald-700 tabular-nums">
            {formatRoundedCurrency(pricing.totalPrice)}
          </span>
        </div>
      </div>
    </dialog>
  );
}

function UnitPriceStatus({
  partId,
  showPriceSkeleton,
  pricing,
  onToggleCostInfo,
}) {
  if (showPriceSkeleton) {
    return <SkeletonBlock className="h-7 w-24" />;
  }
  if (pricing?.pricingAvailable) {
    return (
      <>
        <span
          data-testid={`unit-price-${partId}`}
          className="font-mono text-lg font-extrabold text-emerald-700 tabular-nums"
        >
          {formatRoundedCurrency(pricing.unitPrice)}
        </span>

        <button
          type="button"
          onClick={onToggleCostInfo}
          aria-label="Unit price breakdown"
          className="flex h-6 w-6 items-center justify-center rounded-full text-orange-600 hover:bg-orange-50"
        >
          <Info className="h-4 w-4" />
        </button>
      </>
    );
  }
  return (
    <span
      data-testid={`unit-price-${partId}`}
      className="rounded bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800 border border-amber-200"
    >
      Pricing Unavailable
    </span>
  );
}

function PartHeaderBar({
  part,
  index,
  orientedMeshPositions,
  printDims,
  orientationInfo,
  isSlicing,
  geometry,
  onOpenInspector,
}) {
  const fileFormat = (geometry?.fileFormat || part.parsed.fileExtension || 'stl').toUpperCase();
  const fitsBuild = orientationInfo?.fitsBuildVolume !== false;

  return (
    <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center min-w-0 flex-1">
        <div className="relative h-36 w-full shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50 sm:h-24 sm:w-32">
          <MeshPreviewCanvas
            meshPositions={orientedMeshPositions}
            colorHex={part.color.hex}
            autoRotate
            showBuildPlate
            showBuildVolumeBox
            modelDimsMm={printDims}
            className="h-full w-full"
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              data-testid={`part-sno-${part.id}`}
              className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white tabular-nums shrink-0"
            >
              S.No {index + 1}
            </span>
            <h2
              data-testid={`part-name-${part.id}`}
              className="min-w-0 break-words font-mono text-sm font-bold text-slate-900 sm:text-base sm:truncate"
            >
              {part.parsed.fileName}
            </h2>
          </div>

          <p className="mt-1 font-mono text-xs text-slate-500">
            {formatFileSize(part.parsed.fileSizeBytes)} · {fileFormat}
          </p>

          <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-700 tabular-nums">
            {isSlicing && !printDims && <SkeletonBlock className="h-6 w-40 max-w-full" />}
            {!(isSlicing && !printDims) && printDims && (
              <span
                className={`inline-block max-w-full rounded px-2 py-1 border ${
                  fitsBuild
                    ? 'bg-orange-50 text-orange-900 border-orange-200'
                    : 'bg-red-50 text-red-700 border-red-200'
                }`}
                title="Print dimensions on build plate"
              >
                Print: {printDims.xMm} × {printDims.yMm} × {printDims.zMm} mm
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
        <button
          type="button"
          onClick={() => onOpenInspector(part)}
          className="btn-secondary text-xs sm:text-sm"
        >
          <Box className="h-4 w-4 text-orange-600" />
          <span>View in 3D</span>
        </button>
      </div>
    </div>
  );
}

function PartSpecsColumn({
  part,
  technologies,
  visibleMaterials,
  colors,
  layerHeights,
  infillOptions,
  activeTooltip,
  setActiveTooltip,
  onTechnologyChange,
  onLayerChange,
  onUpdate,
  onOpenInspector,
  isSlicing,
  safety,
}) {
  return (
    <div className="flex-1 min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-[140px] items-center gap-1.5">
          <ParamTooltip
            id={`tech-${part.id}`}
            text={PARAMETER_TOOLTIPS.technology}
            activeTooltip={activeTooltip}
            setActiveTooltip={setActiveTooltip}
          />
          <label htmlFor={`technology-${part.id}`} className="text-sm font-bold text-slate-900">
            Technology
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            id={`technology-${part.id}`}
            value={part.technologyId}
            onChange={(e) => onTechnologyChange(e.target.value)}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
          >
            {technologies.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-[140px] items-center gap-1.5">
          <ParamTooltip
            id={`mat-${part.id}`}
            text={PARAMETER_TOOLTIPS.material}
            activeTooltip={activeTooltip}
            setActiveTooltip={setActiveTooltip}
          />
          <label htmlFor={`material-${part.id}`} className="text-sm font-bold text-slate-900">
            Material
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            id={`material-${part.id}`}
            value={part.materialId}
            onChange={(e) => onUpdate(part.id, { materialId: e.target.value })}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
          >
            {visibleMaterials.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <div className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white pl-2.5 pr-1 focus-within:border-orange-600 focus-within:ring-2 focus-within:ring-orange-500/20">
            <span
              className={`h-4 w-4 shrink-0 rounded ${
                part.color.bordered ? 'border border-slate-300' : ''
              }`}
              style={{ backgroundColor: part.color.hex }}
              aria-hidden="true"
            />
            <select
              aria-label="Filament Color"
              value={part.color.id}
              onChange={(e) => {
                const matched =
                  colors.find((c) => c.id === e.target.value) || colors[0] || COLOR_SWATCHES[0];
                onUpdate(part.id, { color: matched }, { reslice: false });
              }}
              className="min-h-[40px] bg-transparent pr-2 text-sm font-medium text-slate-900 focus:outline-none"
            >
              {colors.map((swatch) => (
                <option key={swatch.id} value={swatch.id}>
                  {swatch.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => onOpenInspector(part)}
            title="Preview orientation & color in 3D"
            aria-label="Inspect selected color in 3D"
            className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-orange-600 hover:border-orange-600 hover:bg-orange-50 transition-colors"
          >
            <Eye className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-[140px] items-center gap-1.5">
          <ParamTooltip
            id={`layer-${part.id}`}
            text={PARAMETER_TOOLTIPS.layerHeight}
            activeTooltip={activeTooltip}
            setActiveTooltip={setActiveTooltip}
          />
          <label htmlFor={`layer-${part.id}`} className="text-sm font-bold text-slate-900">
            Layer Height
          </label>
        </div>
        <select
          id={`layer-${part.id}`}
          value={part.layerHeight}
          onChange={(e) => onLayerChange(e.target.value)}
          className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-medium text-slate-900 focus:border-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
        >
          {layerHeights.map((q) => (
            <option key={q.layerHeight} value={q.layerHeight}>
              {q.layerHeight} mm
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-[140px] items-center gap-1.5">
          <ParamTooltip
            id={`infill-${part.id}`}
            text={PARAMETER_TOOLTIPS.infill}
            activeTooltip={activeTooltip}
            setActiveTooltip={setActiveTooltip}
          />
          <label htmlFor={`infill-${part.id}`} className="text-sm font-bold text-slate-900">
            Infill
          </label>
        </div>
        <select
          id={`infill-${part.id}`}
          value={part.infill}
          onChange={(e) => onUpdate(part.id, { infill: Number(e.target.value) })}
          className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-medium text-slate-900 focus:border-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
        >
          {infillOptions.map((pct) => (
            <option key={pct} value={pct}>
              {pct}%
            </option>
          ))}
        </select>
      </div>

      {!isSlicing && safety?.fatalBlockers?.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 space-y-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>Printability Blocked</span>
          </span>
          {safety.fatalBlockers.map((b) => (
            <div key={b.code} className="text-red-800">
              <strong>{b.title}:</strong> {b.detail}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PartEstimationCard({ isSlicing, slicing }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-2.5">
      <div className="flex items-center justify-between border-b border-slate-200 pb-2">
        <span className="font-mono font-bold uppercase tracking-wider text-slate-700">
          Estimation
        </span>
      </div>

      {isSlicing || !slicing ? (
        <QuoteEstimateSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-2 font-mono">
          <div className="rounded bg-white p-2 border border-slate-200">
            <span className="block text-[10px] font-sans text-slate-500">Est. Time</span>
            <span className="font-bold text-slate-900 tabular-nums">
              {slicing.estimatedPrintTimeLabel}
            </span>
          </div>
          <div className="rounded bg-white p-2 border border-slate-200">
            <span className="block text-[10px] font-sans text-slate-500">Weight of Part</span>
            <span className="font-bold text-slate-900 tabular-nums">
              {slicing.totalFilamentGrams} g
            </span>
          </div>
          <div className="col-span-2 rounded bg-white p-2 border border-slate-200">
            <span className="block text-[10px] font-sans text-slate-500">Layers &amp; Plates</span>
            <span className="font-bold text-slate-900 tabular-nums">
              {slicing.totalLayerCount} L · {slicing.requiredPlates} plate(s)
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function QuotePartCard({
  part,
  index,
  technologies,
  materials,
  colors,
  layerHeights,
  infillOptions,
  livePricingConfig,
  onUpdate,
  onConfirmUnits,
  onRetrySlice,
  onRemove,
  onOpenInspector,
  onAddToCart,
  submitting,
  addedFeedback,
}) {
  const { user } = useAuth();
  const [activeTooltip, setActiveTooltip] = useState(null);
  const [costInfoOpen, setCostInfoOpen] = useState(false);

  const sliceData = part.sliceResult;
  const analysis = sliceData || part.analysis;
  const geometry = analysis?.geometry;
  const orientationInfo =
    sliceData?.orientation?.selected ||
    analysis?.orientations?.[part.orientationPreset] ||
    analysis?.orientations?.recommended;
  const safety = sliceData?.safety || analysis?.safety;
  const slicing = sliceData?.slicing || null;
  const pricing = sliceData?.pricing || null;
  const unitAmbiguity = analysis?.unitAmbiguity;

  const appliedMatRate = resolveAppliedMatRate(
    pricing,
    livePricingConfig,
    part.materialId,
    slicing
  );
  const appliedHourlyRate = resolveAppliedHourlyRate(
    pricing,
    livePricingConfig,
    part.materialId,
    slicing
  );
  const { otherChargesTotal, hasOtherCharges } = resolveOtherChargesInfo(pricing);

  const isSlicing = part.sliceState === 'analyzing' || part.sliceState === 'slicing';
  const showPriceSkeleton =
    isSlicing || (part.sliceState !== 'error' && (Boolean(part.sliceStale) || !sliceData));
  const hasPricing = Boolean(pricing?.pricingAvailable);
  const isPrintable = safety?.canPrint !== false && sliceData?.printable !== false;
  const hasValidQuote = Boolean(
    sliceData &&
      slicing &&
      isPrintable &&
      hasPricing &&
      sliceData.quotationToken &&
      part.sliceState === 'ready' &&
      !part.sliceStale
  );
  const isBusy = submitting || showPriceSkeleton;

  const orientedMeshPositions = useMemo(() => {
    const raw = part.parsed?.rawCadPositions;
    if (!part.isBrowserEstimated && raw && raw.length >= 9) {
      return rotateCadToWebGLPositions(raw, orientationInfo?.rotationMatrix || null);
    }
    return part.parsed.meshPositions;
  }, [part.parsed, part.isBrowserEstimated, orientationInfo]);

  const printDims = orientationInfo?.dimensions;
  const visibleMaterials = useMemo(() => {
    const matching = materials.filter(
      (m) => !m.technology || m.technology === part.technologyId
    );
    return matching.length > 0 ? matching : materials;
  }, [materials, part.technologyId]);

  const handleTechnologyChange = (nextTechId) => {
    const matchingMats = materials.filter(
      (m) => !m.technology || m.technology === nextTechId
    );
    const keepCurrentMat = matchingMats.some((m) => m.id === part.materialId);
    const nextMaterialId = keepCurrentMat
      ? part.materialId
      : matchingMats[0]?.id || part.materialId;
    onUpdate(part.id, { technologyId: nextTechId, materialId: nextMaterialId });
  };

  const handleLayerChange = (nextLayer) => {
    const matched = layerHeights.find((q) => q.layerHeight === nextLayer);
    onUpdate(part.id, {
      layerHeight: nextLayer,
      qualityId: matched ? matched.qualityId || matched.id : part.qualityId,
    });
  };

  const lineTotalLabel = pricing?.pricingAvailable
    ? formatRoundedCurrency(pricing.totalPrice)
    : 'Unavailable';

  return (
    <article
      data-testid={`quote-part-${part.id}`}
      className="workshop-card rounded-xl p-5 sm:p-6 transition-colors hover:border-slate-300"
    >
      <PartHeaderBar
        part={part}
        index={index}
        orientedMeshPositions={orientedMeshPositions}
        printDims={printDims}
        orientationInfo={orientationInfo}
        isSlicing={isSlicing}
        geometry={geometry}
        onOpenInspector={onOpenInspector}
      />

      {isSlicing && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-200 bg-orange-50/70 px-3.5 py-2.5 text-xs"
        >
          <ProcessingBadge label="Loading" />
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-2.5 w-28" />
            <SkeletonBlock className="h-2.5 w-16" />
          </div>
        </div>
      )}

      {part.sliceState === 'error' && (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div>
              <p className="font-bold">Slicing unavailable</p>
              <p className="mt-0.5">{part.errorMessage}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onRetrySlice(part)}
            className="rounded-lg border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100"
          >
            Retry Slicing
          </button>
        </div>
      )}

      {unitAmbiguity?.ambiguous && !part.unitConfirmed && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <Ruler className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div className="flex-1">
              <p className="font-bold">Confirm CAD Unit Dimensions</p>
              <p className="mt-1 text-amber-900">{unitAmbiguity.reason}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {unitAmbiguity.suggestedUnits.map((opt) => (
                  <button
                    key={opt.unit}
                    type="button"
                    onClick={() => onConfirmUnits(part, opt.multiplier, opt.unit)}
                    className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono text-[11px] font-bold text-slate-900 hover:border-orange-600 hover:bg-orange-50"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="mt-5 flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between min-w-0">
        <PartSpecsColumn
          part={part}
          technologies={technologies}
          visibleMaterials={visibleMaterials}
          colors={colors}
          layerHeights={layerHeights}
          infillOptions={infillOptions}
          activeTooltip={activeTooltip}
          setActiveTooltip={setActiveTooltip}
          onTechnologyChange={handleTechnologyChange}
          onLayerChange={handleLayerChange}
          onUpdate={onUpdate}
          onOpenInspector={onOpenInspector}
          isSlicing={isSlicing}
          safety={safety}
        />

        <div className="flex w-full min-w-0 flex-col gap-4 border-t border-slate-200 pt-4 lg:w-[360px] lg:shrink-0 lg:border-t-0 lg:border-l lg:pl-6 lg:pt-0">
          <PartEstimationCard isSlicing={isSlicing} slicing={slicing} />

          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <UnitPriceStatus
                partId={part.id}
                showPriceSkeleton={showPriceSkeleton}
                pricing={pricing}
                onToggleCostInfo={() => setCostInfoOpen((o) => !o)}
              />

              {costInfoOpen && pricing?.pricingAvailable && slicing && (
                <PriceBreakdownDialog
                  partQuantity={part.quantity}
                  slicing={slicing}
                  pricing={pricing}
                  appliedMatRate={appliedMatRate}
                  appliedHourlyRate={appliedHourlyRate}
                  hasOtherCharges={hasOtherCharges}
                  otherChargesTotal={otherChargesTotal}
                  onClose={() => setCostInfoOpen(false)}
                />
              )}

              <span className="px-1 font-mono text-sm font-bold text-slate-500">X</span>

              <input
                type="number"
                min="1"
                max="200"
                aria-label={`Quantity for ${part.parsed.fileName}`}
                value={part.quantity}
                onChange={(e) =>
                  onUpdate(part.id, {
                    quantity: Math.min(200, Math.max(1, Math.floor(Number(e.target.value) || 1))),
                  })
                }
                className="min-h-[44px] w-20 rounded-lg border border-slate-300 bg-white px-2.5 text-center font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
            </div>

            <div className="flex items-center gap-2.5">
              {showPriceSkeleton ? (
                <SkeletonBlock data-testid={`line-total-${part.id}`} className="h-7 w-20" />
              ) : (
                <span
                  data-testid={`line-total-${part.id}`}
                  className="font-mono text-lg font-extrabold text-emerald-700 tabular-nums"
                >
                  {lineTotalLabel}
                </span>
              )}
              <button
                type="button"
                onClick={() => onRemove(part.id)}
                aria-label={`Remove ${part.parsed.fileName}`}
                title="Remove part"
                className="flex h-11 w-11 items-center justify-center rounded-lg bg-red-700 text-white hover:bg-red-800 transition-colors"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          {!showPriceSkeleton && pricing && !pricing.pricingAvailable && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {pricing.unavailableReason}
            </div>
          )}

          {addedFeedback && (
            <div className="rounded-lg bg-emerald-50 p-3 border border-emerald-200">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>Verified quote saved to your cart.</span>
              </div>
              <Link
                to="/cart"
                className="mt-2 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
              >
                <span>Open Cart &amp; Checkout</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}

          <button
            type="button"
            onClick={() => onAddToCart(part)}
            disabled={submitting || !hasValidQuote}
            className="btn-primary w-full justify-center py-3 text-sm"
          >
            {renderAddToCartIcon(isBusy, hasValidQuote)}
            <span>
              {getAddToCartLabel({
                isBusy,
                isPrintable,
                hasPricing,
                hasUser: Boolean(user),
              })}
            </span>
          </button>
        </div>
      </div>
    </article>
  );
}

function buildInitialPart({
  file,
  parsed,
  layerHeights,
  infillOptions,
  technologies,
  initialMaterial,
  colors,
}) {
  const defaultLayer =
    layerHeights.find((l) => l.layerHeight === '0.2') || layerHeights[0] || {
      layerHeight: '0.2',
      qualityId: 'standard',
    };
  const defaultInfill = infillOptions.includes(20) ? 20 : infillOptions[0] || 20;

  return {
    id: generateUniqueId('part'),
    rawFile: file,
    parsed,
    uploadId: null,
    analysis: null,
    sliceResult: null,
    sliceState: 'analyzing',
    sliceStale: true,
    statusMessage: 'Uploading model',
    stageProgress: { stageIndex: 1, totalStages: 14, stageName: 'Uploading model' },
    stageHistory: [{ stageIndex: 1, totalStages: 14, stageName: 'Uploading model' }],
    errorMessage: '',
    unitMultiplier: 1.0,
    unitConfirmed: false,
    technologyId: technologies[0]?.id || 'FDM',
    materialId: initialMaterial,
    color: colors[0] || COLOR_SWATCHES[0],
    qualityId: defaultLayer.qualityId || defaultLayer.id || 'standard',
    layerHeight: defaultLayer.layerHeight || '0.2',
    infill: defaultInfill,
    infillPattern: 'gyroid',
    orientationPreset: 'recommended',
    intendedApplication: 'functional',
    loadAxis: 'auto',
    criticalSurface: 'auto',
    scalePercent: 100,
    supportsMode: 'auto',
    supportType: 'normal(auto)',
    brimMode: 'auto',
    raftLayers: 0,
    wallLoops: 2,
    quantity: 1,
  };
}

function buildCartItemPayload(part, res) {
  const slicing = res.slicing;
  const pricing = res.pricing;
  const selOrient = res.orientation.selected;

  return {
    rawFile: part.rawFile || null,
    uploadId: res.uploadId,
    jobId: res.jobId,
    fileName: part.parsed.fileName,
    fileFormat: res.originalFileFormat || part.parsed.fileExtension || 'stl',
    fileSizeBytes: part.parsed.fileSizeBytes,
    volumeCm3: res.geometry.volumeCm3,
    originalDimensions: res.geometry.originalDimensions,
    dimensions: {
      lengthMm: selOrient.dimensions.xMm,
      widthMm: selOrient.dimensions.yMm,
      heightMm: selOrient.dimensions.zMm,
    },
    parseMethod: res.geometry.parseMethod,
    technology: part.technologyId || 'FDM',
    printerModel: res.printer.name,
    material: part.materialId,
    quality: part.qualityId,
    infill: part.infill,
    infillPattern: part.infillPattern,
    layerHeight: `${part.layerHeight}mm`,
    scalePercent: part.scalePercent,
    wallLoops: part.wallLoops,
    autoSupports: res.appliedConfig?.supportsEnabled ?? true,
    intendedApplication: part.intendedApplication,
    selectedOrientation: {
      preset: res.orientation.selectedPreset,
      label: selOrient.label,
      eulerDeg: selOrient.eulerDeg,
      reasonSummary: selOrient.reasonSummary,
    },
    estimatedPrintTimeSeconds: slicing.estimatedPrintTimeSeconds,
    estimatedPrintTimeLabel: slicing.estimatedPrintTimeLabel,
    totalFilamentGrams: slicing.totalFilamentGrams,
    unitWeightGrams: slicing.perUnitFilamentGrams,
    supportWeightGrams: slicing.supportWeightGrams,
    filamentLengthMeters: slicing.filamentLengthMeters,
    totalLayerCount: slicing.totalLayerCount,
    requiredPlates: slicing.requiredPlates,
    partsPerPlate: slicing.partsPerPlate,
    gcodeReference: {
      jobId: res.jobId,
      gcodeRelativePath: slicing.gcodeRelativePath,
      gcodeSha256: slicing.gcodeSha256,
    },
    profileVersions: slicing.profileVersions,
    requiresManualReview: res.safety?.requiresManualReview || false,
    sliceConfig: {
      uploadId: res.uploadId,
      browserEstimated: Boolean(part.isBrowserEstimated),
      baseTriangleCount: part.parsed.triangleCount || 12,
      baseVolumeCm3: part.parsed.volumeCm3,
      baseSurfaceAreaCm2: part.parsed.surfaceAreaCm2 || 0,
      baseOverhangAreaCm2: part.parsed.overhangAreaCm2 || 0,
      baseOverhangVolumeCm3: part.parsed.overhangVolumeCm3 || 0,
      baseDimensions: part.parsed.exactDimensions || part.parsed.dimensions,
      unitMultiplier: part.unitMultiplier,
      unitConfirmed: part.unitConfirmed,
      scalePercent: part.scalePercent,
      orientationPreset: part.orientationPreset,
      intendedApplication: part.intendedApplication,
      loadAxis: part.loadAxis,
      criticalSurface: part.criticalSurface,
      material: part.materialId,
      quality: part.qualityId,
      layerHeight: Number(part.layerHeight),
      infillPercent: part.infill,
      infillPattern: part.infillPattern,
      wallLoops: part.wallLoops,
      supportsMode: part.supportsMode,
      supportType: part.supportType,
      brimMode: part.brimMode,
      raftLayers: part.raftLayers,
    },
    color: {
      id: part.color.id,
      name: part.color.name,
      hex: part.color.hex,
      bordered: Boolean(part.color.bordered),
    },
    quantity: part.quantity,
    materialCost: pricing.materialCost,
    machineCost: pricing.machineCost,
    otherCharges: pricing.otherCharges || [],
    otherChargesTotal: Number(pricing.otherChargesTotal || 0),
    unitPrice: pricing.unitPrice,
    totalPrice: pricing.totalPrice,
    quotationToken: res.quotationToken,
  };
}

export default function Quote() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const { addToCart } = useCart();
  const { technologies, materials, colors, layerHeights, infillOptions, pricing: livePricingConfig } =
    useConfig();

  const sliceTimersRef = useRef({});
  const sseCleanupsRef = useRef({});

  const initialMaterial = useMemo(() => {
    const param = searchParams.get('material');
    const matched = materials.find(
      (m) => m.id.toLowerCase() === (param || '').toLowerCase()
    );
    return matched ? matched.id : materials[0]?.id || 'PLA';
  }, [searchParams, materials]);

  const [parts, setParts] = useState([]);
  const [parsingFile, setParsingFile] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [fileError, setFileError] = useState('');

  const [inspectorState, setInspectorState] = useState({ open: false, partId: null });
  const [submittingPartId, setSubmittingPartId] = useState(null);
  const [addedPartIds, setAddedPartIds] = useState({});
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    const cleanups = sseCleanupsRef.current;
    const timers = sliceTimersRef.current;
    return () => {
      Object.values(cleanups).forEach((fn) => fn?.());
      Object.values(timers).forEach((t) => clearTimeout(t));
    };
  }, []);

  useEffect(() => {
    setParts((prev) => {
      let changed = false;
      const next = prev.map((part) => {
        if (!part.isBrowserEstimated) return part;
        changed = true;
        return buildBrowserQuotedPart(part, {
          materials,
          pricingConfig: livePricingConfig,
        });
      });
      return changed ? next : prev;
    });
  }, [livePricingConfig, materials]);

  const applyBrowserFallback = (partId, snapshot) => {
    setParts((prev) =>
      updatePartById(prev, partId, (p) =>
        buildBrowserQuotedPart(p || snapshot, {
          materials,
          pricingConfig: livePricingConfig,
        })
      )
    );
  };

  const triggerBackendSlice = async (partSnapshot) => {
    const partId = partSnapshot.id;
    if (!partSnapshot.uploadId) return;

    if (partSnapshot.isBrowserEstimated || !isBackendSlicerConfigured()) {
      applyBrowserFallback(partId, partSnapshot);
      return;
    }

    if (sseCleanupsRef.current[partId]) {
      sseCleanupsRef.current[partId]();
      delete sseCleanupsRef.current[partId];
    }

    setParts((prev) =>
      updatePartById(prev, partId, (p) => ({
        ...p,
        sliceState: 'slicing',
        statusMessage: 'Preparing printer profile',
        errorMessage: '',
      }))
    );

    try {
      const { jobId } = await enqueueSliceJob({
        uploadId: partSnapshot.uploadId,
        unitMultiplier: partSnapshot.unitMultiplier,
        unitConfirmed: partSnapshot.unitConfirmed,
        scalePercent: partSnapshot.scalePercent,
        orientationPreset: partSnapshot.orientationPreset,
        intendedApplication: partSnapshot.intendedApplication,
        loadAxis: partSnapshot.loadAxis,
        criticalSurface: partSnapshot.criticalSurface,
        material: partSnapshot.materialId,
        quality: partSnapshot.qualityId,
        layerHeight: Number(partSnapshot.layerHeight),
        infillPercent: partSnapshot.infill,
        infillPattern: partSnapshot.infillPattern,
        wallLoops: partSnapshot.wallLoops,
        supportsMode: partSnapshot.supportsMode,
        supportType: partSnapshot.supportType,
        brimMode: partSnapshot.brimMode,
        raftLayers: partSnapshot.raftLayers,
        quantity: partSnapshot.quantity,
      });

      sseCleanupsRef.current[partId] = subscribeToSliceJob(jobId, {
        onStage: (st) => {
          setParts((prev) => updatePartById(prev, partId, (p) => appendStageToPart(p, st)));
        },
        onCompleted: (result) => {
          setParts((prev) =>
            updatePartById(prev, partId, (p) => ({
              ...p,
              sliceState: 'ready',
              sliceStale: false,
              sliceResult: result,
              statusMessage: 'Quotation ready',
              errorMessage: '',
            }))
          );
        },
        onError: (err) => {
          setParts((prev) =>
            updatePartById(prev, partId, (p) => ({
              ...p,
              sliceState: 'error',
              sliceStale: true,
              errorMessage: err.message || 'Slicing failed.',
            }))
          );
        },
      });
    } catch (err) {
      if (err?.isNetworkError && process.env.NODE_ENV !== 'test') {
        applyBrowserFallback(partId, partSnapshot);
        return;
      }
      setParts((prev) =>
        updatePartById(prev, partId, (p) => ({
          ...p,
          sliceState: 'error',
          sliceStale: true,
          errorMessage: err.message || 'Slicing service is currently unreachable.',
        }))
      );
    }
  };

  const analyzeAndSlicePart = async (partSnapshot) => {
    const partId = partSnapshot.id;
    const file = partSnapshot.rawFile;
    if (!file) return;

    if (!isBackendSlicerConfigured()) {
      applyBrowserFallback(partId, partSnapshot);
      return;
    }

    setParts((prev) =>
      updatePartById(prev, partId, (p) => ({
        ...p,
        sliceState: 'analyzing',
        statusMessage: 'Uploading model',
        errorMessage: '',
      }))
    );

    // Upload untouched file to backend for geometry analysis & Creality Print slicing
    try {
      const analysis = await uploadAndAnalyzeModel({
        file,
        unitMultiplier: partSnapshot.unitMultiplier,
        unitConfirmed: partSnapshot.unitConfirmed,
      });
      const updated = await buildUpdatedPartFromAnalysis(partSnapshot, analysis);
      setParts((prev) => updatePartById(prev, partId, () => updated));
      void triggerBackendSlice(updated);
    } catch (err) {
      if (err?.isNetworkError && process.env.NODE_ENV !== 'test') {
        applyBrowserFallback(partId, partSnapshot);
        return;
      }
      setParts((prev) =>
        updatePartById(prev, partId, (p) => ({
          ...p,
          sliceState: 'error',
          errorMessage:
            err.message ||
            'Slicing service is currently unreachable. Please try again once the backend worker is running.',
        }))
      );
    }
  };

  const handleRetrySlice = (target) => {
    if (!target) return;
    if (!target.uploadId && target.rawFile) {
      void analyzeAndSlicePart(target);
      return;
    }
    void triggerBackendSlice(target);
  };

  const processFiles = async (fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    setFileError('');
    setSubmitError('');
    setParsingFile(true);

    try {
      const { validFiles, errorMessage } = partitionValidModelFiles(incoming);
      if (errorMessage) setFileError(errorMessage);
      if (validFiles.length === 0) return;

      const parsedEntries = await Promise.all(
        validFiles.map(async (file) => ({
          file,
          parsed: await parse3DModelFile(file),
        }))
      );

      const newParts = parsedEntries.map(({ file, parsed }) =>
        buildInitialPart({
          file,
          parsed,
          layerHeights,
          infillOptions,
          technologies,
          initialMaterial,
          colors,
        })
      );

      setParts((prev) => [...prev, ...newParts]);
      await Promise.all(newParts.map((part) => analyzeAndSlicePart(part)));
    } catch {
      setFileError('Unable to parse one or more 3D model files.');
    } finally {
      setParsingFile(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleUpdatePart = (partId, patch, options) => {
    const shouldReslice = options?.reslice !== false;
    setAddedPartIds((prev) => ({ ...prev, [partId]: false }));
    clearTimeout(sliceTimersRef.current[partId]);

    setParts((prev) =>
      updatePartById(prev, partId, (p) => {
        const merged = {
          ...p,
          ...patch,
          ...(shouldReslice ? { sliceStale: true, stageHistory: [] } : {}),
        };
        if (!shouldReslice) return merged;
        if (merged.isBrowserEstimated || !isBackendSlicerConfigured()) {
          return buildBrowserQuotedPart(merged, {
            materials,
            pricingConfig: livePricingConfig,
          });
        }
        if (merged.uploadId) {
          sliceTimersRef.current[partId] = setTimeout(() => {
            void triggerBackendSlice(merged);
          }, 280);
        }
        return merged;
      })
    );
  };

  const handleConfirmUnits = async (part, multiplier) => {
    if (!part.uploadId) return;
    if (part.isBrowserEstimated || !isBackendSlicerConfigured()) {
      const updated = { ...part, unitMultiplier: multiplier, unitConfirmed: true };
      applyBrowserFallback(part.id, updated);
      return;
    }
    setParts((prev) =>
      updatePartById(prev, part.id, (p) => ({
        ...p,
        unitMultiplier: multiplier,
        unitConfirmed: true,
        sliceState: 'analyzing',
        sliceStale: true,
        statusMessage: 'Calculating model dimensions',
      }))
    );
    try {
      const analysis = await reanalyzeUpload(part.uploadId, {
        unitMultiplier: multiplier,
        unitConfirmed: true,
        scalePercent: part.scalePercent,
        intendedApplication: part.intendedApplication,
        loadAxis: part.loadAxis,
        criticalSurface: part.criticalSurface,
        material: part.materialId,
      });
      const updated = {
        ...part,
        unitMultiplier: multiplier,
        unitConfirmed: true,
        analysis,
      };
      setParts((prev) => updatePartById(prev, part.id, () => updated));
      void triggerBackendSlice(updated);
    } catch (err) {
      if (err?.isNetworkError && process.env.NODE_ENV !== 'test') {
        applyBrowserFallback(part.id, {
          ...part,
          unitMultiplier: multiplier,
          unitConfirmed: true,
        });
        return;
      }
      setParts((prev) =>
        updatePartById(prev, part.id, (p) => ({
          ...p,
          sliceState: 'error',
          errorMessage: err.message || 'Unit update failed.',
        }))
      );
    }
  };

  const handleRemovePart = (partId) => {
    clearTimeout(sliceTimersRef.current[partId]);
    if (sseCleanupsRef.current[partId]) {
      sseCleanupsRef.current[partId]();
      delete sseCleanupsRef.current[partId];
    }
    setParts((prev) => prev.filter((p) => p.id !== partId));
    if (inspectorState.partId === partId) {
      setInspectorState({ open: false, partId: null });
    }
  };

  const handleAddToCart = async (part) => {
    const res = part.sliceResult;
    if (!res?.printable || !res.pricing?.pricingAvailable || !res.quotationToken) {
      setSubmitError('Only parts with a verified quotation can be added to cart.');
      return;
    }

    setSubmitError('');
    setSubmittingPartId(part.id);

    try {
      const itemPayload = buildCartItemPayload(part, res);
      const result = await addToCart(itemPayload);
      if (result.requiresAuth) {
        navigate('/login', {
          state: {
            from: { pathname: '/cart' },
            message: 'Sign in to save this verified 3D print quote to your cart.',
          },
        });
        return;
      }

      setAddedPartIds((prev) => ({ ...prev, [part.id]: true }));
    } catch (err) {
      setSubmitError(err.message || 'Unable to add part to cart. Please try again.');
    } finally {
      setSubmittingPartId(null);
    }
  };

  const inspectedPart = parts.find((p) => p.id === inspectorState.partId) || null;
  const inspectedOrient = inspectedPart
    ? inspectedPart.sliceResult?.orientation?.selected ||
      inspectedPart.analysis?.orientations?.[inspectedPart.orientationPreset]
    : null;

  return (
    <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <div className="mb-6 border-b border-slate-200 pb-4">
        <span className="font-mono text-xs font-semibold uppercase tracking-wider text-orange-600">
          Instant CAD Quote
        </span>
        <h1 className="mt-1 text-2xl font-extrabold text-slate-900 sm:text-3xl">
          Upload 3D Model &amp; Configure Part Specifications
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Drag and drop .STL, .OBJ, or .3MF files (up to 100 MB) for automated printability
          analysis, orientation optimization, and exact slicing.
        </p>
      </div>

      <QuoteDropzoneCard
        fileInputRef={fileInputRef}
        isDragging={isDragging}
        setIsDragging={setIsDragging}
        parsingFile={parsingFile}
        hasParts={parts.length > 0}
        fileError={fileError}
        onFilesSelected={processFiles}
      />

      {submitError && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-lg bg-red-50 px-4 py-3 text-xs font-medium text-red-700 border border-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{submitError}</span>
        </div>
      )}

      {parts.length === 0 ? (
        <div className="mt-6 workshop-card rounded-xl p-8 text-center">
          <p className="text-sm font-semibold text-slate-700">No 3D model uploaded yet.</p>
          <p className="mt-1 text-xs text-slate-500">
            Upload a .STL, .OBJ, or .3MF file above for automatic geometry validation, orientation
            analysis, and instant print estimation.
          </p>
        </div>
      ) : (
        <div className="mt-6 space-y-5">
          {parts.map((part, index) => (
            <QuotePartCard
              key={part.id}
              part={part}
              index={index}
              technologies={technologies}
              materials={materials}
              colors={colors}
              layerHeights={layerHeights}
              infillOptions={infillOptions}
              livePricingConfig={livePricingConfig}
              onUpdate={handleUpdatePart}
              onConfirmUnits={handleConfirmUnits}
              onRetrySlice={handleRetrySlice}
              onRemove={handleRemovePart}
              onOpenInspector={(targetPart) =>
                setInspectorState({ open: true, partId: targetPart.id })
              }
              onAddToCart={handleAddToCart}
              submitting={submittingPartId === part.id}
              addedFeedback={Boolean(addedPartIds[part.id])}
            />
          ))}
        </div>
      )}

      {inspectedPart && (
        <MeshInspectorModal
          open={inspectorState.open}
          onClose={() => setInspectorState({ open: false, partId: null })}
          fileName={inspectedPart.parsed.fileName}
          meshPositions={inspectedPart.parsed.meshPositions}
          rawCadPositions={
            inspectedPart.isBrowserEstimated ? null : inspectedPart.parsed.rawCadPositions
          }
          rotationMatrix={inspectedOrient?.rotationMatrix || null}
          dimensions={
            inspectedOrient?.dimensions || {
              lengthMm: inspectedPart.parsed.dimensions.lengthMm,
              widthMm: inspectedPart.parsed.dimensions.widthMm,
              heightMm: inspectedPart.parsed.dimensions.heightMm,
            }
          }
          unitWeightGrams={inspectedPart.sliceResult?.slicing?.perUnitFilamentGrams || null}
          color={inspectedPart.color}
        />
      )}
    </div>
  );
}
