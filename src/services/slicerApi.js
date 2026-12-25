/** Client for Vision2Print Creality Print 7.3 backend slicing & quotation API. */

const DEFAULT_API_BASE = 'http://localhost:5001';

export function getSlicerApiBase() {
  let base = (process.env.REACT_APP_SLICER_API_URL || DEFAULT_API_BASE).trim();
  while (base.endsWith('/')) {
    base = base.slice(0, -1);
  }
  return base || DEFAULT_API_BASE;
}

export function isBackendSlicerConfigured() {
  if (process.env.REACT_APP_SLICER_MODE === 'browser') return false;
  if (process.env.REACT_APP_SLICER_API_URL?.trim()) return true;
  if (process.env.NODE_ENV === 'test') return true;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    return host === 'localhost' || host === '127.0.0.1';
  }
  return false;
}

function isNgrokUrl(url) {
  try {
    return new URL(url).hostname.includes('ngrok');
  } catch {
    return false;
  }
}

async function parseErrorResponse(resp) {
  let detail = `Backend error (${resp.status})`;
  try {
    const json = await resp.json();
    if (json?.detail) detail = json.detail;
  } catch {
    // ignore non-json error bodies
  }
  const err = new Error(detail);
  err.status = resp.status;
  return err;
}

async function apiFetch(url, options) {
  const fetchOptions = isNgrokUrl(url)
    ? {
        ...options,
        headers: {
          ...options?.headers,
          'ngrok-skip-browser-warning': 'true',
        },
      }
    : options;

  try {
    return await fetch(url, fetchOptions);
  } catch (err) {
    const apiBase = getSlicerApiBase();
    const message =
      process.env.NODE_ENV === 'production' && apiBase === DEFAULT_API_BASE
        ? `Cannot connect to the backend slicing service (${apiBase}). Set REACT_APP_SLICER_API_URL in your hosting environment variables to your HTTPS backend tunnel URL and redeploy, then click Retry Slicing.`
        : `Cannot connect to the backend slicing service (${apiBase}). Ensure the server is running and click Retry Slicing.`;
    const netErr = new Error(message);
    netErr.isNetworkError = true;
    throw netErr;
  }
}

export async function checkSlicerHealth() {
  const resp = await apiFetch(`${getSlicerApiBase()}/api/v1/health`);
  if (!resp.ok) throw await parseErrorResponse(resp);
  return resp.json();
}

export async function fetchSlicerCapabilities() {
  const resp = await apiFetch(`${getSlicerApiBase()}/api/v1/capabilities`);
  if (!resp.ok) throw await parseErrorResponse(resp);
  return resp.json();
}

export async function uploadAndAnalyzeModel({ file, unitMultiplier = 1.0, unitConfirmed = false }) {
  const form = new FormData();
  form.append('file', file);
  form.append('unitMultiplier', String(unitMultiplier));
  form.append('unitConfirmed', unitConfirmed ? 'true' : 'false');

  const resp = await apiFetch(`${getSlicerApiBase()}/api/v1/analyze`, {
    method: 'POST',
    body: form,
  });
  if (!resp.ok) throw await parseErrorResponse(resp);
  return resp.json();
}

export async function fetchPreviewMeshPositions(previewMeshUrl) {
  if (!previewMeshUrl) return null;
  let fullUrl;
  if (/^https?:\/\//i.test(previewMeshUrl)) {
    fullUrl = previewMeshUrl;
  } else {
    const normalizedPath = previewMeshUrl.startsWith('/')
      ? previewMeshUrl
      : `/${previewMeshUrl}`;
    fullUrl = `${getSlicerApiBase()}${normalizedPath}`;
  }
  const resp = await apiFetch(fullUrl);
  if (!resp.ok) throw await parseErrorResponse(resp);
  const buf = await resp.arrayBuffer();
  return new Float32Array(buf);
}

export async function reanalyzeUpload(uploadId, params) {
  const resp = await apiFetch(
    `${getSlicerApiBase()}/api/v1/uploads/${encodeURIComponent(uploadId)}/reanalyze`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }
  );
  if (!resp.ok) throw await parseErrorResponse(resp);
  return resp.json();
}

export async function enqueueSliceJob(params) {
  const resp = await apiFetch(`${getSlicerApiBase()}/api/v1/slice-jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!resp.ok) throw await parseErrorResponse(resp);
  return resp.json();
}

export async function getSliceJob(jobId) {
  const resp = await apiFetch(`${getSlicerApiBase()}/api/v1/slice-jobs/${encodeURIComponent(jobId)}`);
  if (!resp.ok) throw await parseErrorResponse(resp);
  return resp.json();
}

/**
 * Streams real backend slicing status updates via SSE with clean polling fallback.
 * Returns a cleanup cancel function.
 */
export function subscribeToSliceJob(jobId, { onStage, onCompleted, onError }) {
  let closed = false;
  let pollTimer = null;
  let es = null;

  const stop = () => {
    closed = true;
    if (es) {
      try {
        es.close();
      } catch {
        // ignore
      }
      es = null;
    }
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  };

  const startPolling = async () => {
    if (closed) return;
    try {
      const data = await getSliceJob(jobId);
      if (closed) return;
      if (data.stageHistory?.length) {
        const latest = data.stageHistory[data.stageHistory.length - 1];
        onStage?.(latest);
      } else if (data.currentStage) {
        onStage?.({
          stageIndex: data.stageIndex,
          totalStages: data.totalStages,
          stageName: data.currentStage,
        });
      }
      if (data.status === 'completed') {
        stop();
        onCompleted?.(data.result);
        return;
      }
      if (data.status === 'failed') {
        stop();
        onError?.(new Error(data.error || 'Slicing failed.'));
        return;
      }
      pollTimer = setTimeout(() => {
        void startPolling();
      }, 450);
    } catch (err) {
      if (!closed) {
        stop();
        onError?.(err);
      }
    }
  };

  if (typeof window !== 'undefined' && typeof window.EventSource === 'function') {
    try {
      es = new window.EventSource(
        `${getSlicerApiBase()}/api/v1/slice-jobs/${encodeURIComponent(jobId)}/events`
      );
      es.onmessage = (event) => {
        if (closed) return;
        try {
          const parsed = JSON.parse(event.data);
          if (parsed.type === 'stage' && parsed.data) {
            onStage?.(parsed.data);
          } else if (parsed.type === 'completed' && parsed.job?.result) {
            stop();
            onCompleted?.(parsed.job.result);
          } else if (parsed.type === 'failed') {
            stop();
            onError?.(new Error(parsed.job?.error || 'Slicing failed.'));
          }
        } catch {
          // ignore malformed SSE chunk
        }
      };
      es.onerror = () => {
        if (closed) return;
        if (es) {
          es.close();
          es = null;
        }
        void startPolling();
      };
    } catch {
      void startPolling();
    }
  } else {
    void startPolling();
  }

  return stop;
}

/**
 * Convenience helper for Cart quantity updates: waits for Creality Print backend batch slice.
 */
export async function sliceBatchAndWait(params) {
  const { jobId } = await enqueueSliceJob(params);
  return new Promise((resolve, reject) => {
    subscribeToSliceJob(jobId, {
      onCompleted: (result) => resolve(result),
      onError: (err) => reject(err),
    });
  });
}

export async function validateOrderWithBackend({
  items,
  orderNumber,
  shippingAddress,
  idToken,
}) {
  const resp = await apiFetch(`${getSlicerApiBase()}/api/v1/orders/validate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify({
      orderNumber,
      items,
      shippingAddress,
    }),
  });
  if (!resp.ok) throw await parseErrorResponse(resp);
  return resp.json();
}
