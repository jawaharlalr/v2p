import { generateUniqueId } from './quotePricing';

const QUOTE_HISTORY_STORAGE_KEY = 'vision2print_quote_history';
const MAX_LOCAL_QUOTES = 50;
let memoryQuoteHistory = [];

function readRawHistory() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(QUOTE_HISTORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch {
    // Ignore malformed or blocked localStorage
  }
  return [...memoryQuoteHistory];
}

function writeRawHistory(entries) {
  memoryQuoteHistory = entries;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(QUOTE_HISTORY_STORAGE_KEY, JSON.stringify(entries));
    }
  } catch {
    // Ignore storage quota or restricted storage environments
  }
}

export function saveQuoteHistoryLocally(userId, itemData) {
  if (!itemData) return null;
  const entry = {
    id: itemData.jobId || generateUniqueId('quote'),
    userId: userId || 'local',
    uploadId: itemData.uploadId || '',
    jobId: itemData.jobId || '',
    fileName: itemData.fileName,
    fileFormat: itemData.fileFormat || 'stl',
    fileSizeBytes: itemData.fileSizeBytes || 0,
    dimensions: itemData.dimensions || null,
    technology: itemData.technology || 'FDM',
    material: itemData.material,
    infill: itemData.infill,
    layerHeight: itemData.layerHeight,
    estimatedPrintTimeSeconds: itemData.estimatedPrintTimeSeconds || 0,
    estimatedPrintTimeLabel: itemData.estimatedPrintTimeLabel || '',
    totalFilamentGrams: itemData.totalFilamentGrams || 0,
    totalLayerCount: itemData.totalLayerCount || 0,
    requiredPlates: itemData.requiredPlates || 1,
    color: itemData.color || null,
    quantity: itemData.quantity || 1,
    materialCost: itemData.materialCost ?? null,
    machineCost: itemData.machineCost ?? null,
    unitPrice: itemData.unitPrice ?? null,
    totalPrice: itemData.totalPrice ?? null,
    createdAtIso: new Date().toISOString(),
  };

  const existing = readRawHistory().filter(
    (item) => !(entry.jobId && item.jobId === entry.jobId && item.userId === entry.userId)
  );
  const next = [entry, ...existing].slice(0, MAX_LOCAL_QUOTES);
  writeRawHistory(next);
  return entry;
}

export function getLocalQuoteHistory(userId = null) {
  const all = readRawHistory();
  if (!userId) return all;
  return all.filter((item) => item.userId === userId);
}

export function clearLocalQuoteHistory(userId = null) {
  if (!userId) {
    writeRawHistory([]);
    return;
  }
  const remaining = readRawHistory().filter((item) => item.userId !== userId);
  writeRawHistory(remaining);
}
