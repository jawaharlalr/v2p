import {
  getMaterialById,
  getTechnologyById,
  LAYER_HEIGHTS,
} from '../data/catalog';

export const ALLOWED_MODEL_EXTENSIONS = ['stl', 'obj', '3mf'];
export const MAX_MODEL_FILE_BYTES = 100 * 1024 * 1024; // 100 MB

let uniqueIdSequence = 0;

/**
 * Generates a unique local identifier using crypto.getRandomValues when available.
 */
export function generateUniqueId(prefix = 'id') {
  uniqueIdSequence = (uniqueIdSequence + 1) % 100000;
  let randomPart = uniqueIdSequence.toString(36);
  const cryptoObj = typeof window !== 'undefined' ? window.crypto : null;
  if (cryptoObj?.getRandomValues) {
    const bytes = new Uint32Array(1);
    cryptoObj.getRandomValues(bytes);
    randomPart = bytes[0].toString(36).slice(0, 6);
  }
  return `${prefix}-${Date.now()}-${randomPart}`;
}

/**
 * Formats an amount exclusively using the ₹ symbol with Indian digit grouping.
 */
export function formatCurrency(amount) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return 'Unavailable';
  }
  const numeric = Number(amount);
  const isWhole = Math.abs(numeric - Math.round(numeric)) < 0.005;
  return `₹${numeric.toLocaleString('en-IN', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatRoundedCurrency(amount) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return 'Unavailable';
  }
  const rounded = Math.round(Number(amount));
  return `₹${rounded.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export function formatIndianPhoneDisplay(phoneInput) {
  const raw = String(phoneInput || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  let local = digits.slice(0, 10);
  if (digits.length === 12 && digits.startsWith('91')) {
    local = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    local = digits.slice(1);
  }
  if (local.length === 10) {
    return `+91 ${local}`;
  }
  return raw.startsWith('+') ? raw : `+91 ${raw}`;
}

export function rotateCadToWebGLPositions(rawCadPositions, rotMatrix = null) {
  if (!rawCadPositions || rawCadPositions.length < 9) return rawCadPositions;
  const r = rotMatrix || [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const out = new Float32Array(rawCadPositions.length);
  for (let i = 0; i < rawCadPositions.length; i += 3) {
    const x = rawCadPositions[i];
    const y = rawCadPositions[i + 1];
    const z = rawCadPositions[i + 2];
    const rx = r[0][0] * x + r[0][1] * y + r[0][2] * z;
    const ry = r[1][0] * x + r[1][1] * y + r[1][2] * z;
    const rz = r[2][0] * x + r[2][1] * y + r[2][2] * z;
    // Map Z-up CAD (rx, ry, rz) to Y-up WebGL (rx, rz, -ry)
    out[i] = rx;
    out[i + 1] = rz;
    out[i + 2] = -ry;
  }
  return out;
}

export function formatDuration(minutes) {
  const totalMinutes = Math.max(1, Math.round(Number(minutes || 0)));
  if (totalMinutes < 60) return `${totalMinutes} minutes`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

/**
 * Generates a solid rectangular box Float32Array (in mm, Y-up, seated on Y=0) as fallback for .3mf archives.
 */
export function buildBoxMeshPositions(lengthMm = 40, widthMm = 30, heightMm = 25) {
  const hx = Math.max(1, lengthMm) / 2;
  const hz = Math.max(1, widthMm) / 2;
  const h = Math.max(1, heightMm);

  const p = [
    [-hx, 0, -hz],
    [hx, 0, -hz],
    [hx, 0, hz],
    [-hx, 0, hz],
    [-hx, h, -hz],
    [hx, h, -hz],
    [hx, h, hz],
    [-hx, h, hz],
  ];

  const tris = [
    [p[0], p[1], p[2]],
    [p[0], p[2], p[3]],
    [p[4], p[6], p[5]],
    [p[4], p[7], p[6]],
    [p[0], p[5], p[1]],
    [p[0], p[4], p[5]],
    [p[2], p[7], p[3]],
    [p[2], p[6], p[7]],
    [p[0], p[3], p[7]],
    [p[0], p[7], p[4]],
    [p[1], p[5], p[6]],
    [p[1], p[6], p[2]],
  ];

  const arr = new Float32Array(tris.length * 9);
  let idx = 0;
  for (const tri of tris) {
    for (const vertex of tri) {
      arr[idx++] = vertex[0];
      arr[idx++] = vertex[1];
      arr[idx++] = vertex[2];
    }
  }
  return arr;
}

/**
 * Builds a 3x3 rotation matrix mapping unit vector `from` to target `(0, -1, 0)` (build-plate downward normal).
 */
function rotationMatrixToDown(from) {
  const fx = from[0];
  const fy = from[1];
  const fz = from[2];
  const dot = -fy; // dot(from, [0, -1, 0])

  if (dot > 0.9999) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  if (dot < -0.9999) {
    // 180 deg rotation around X
    return [1, 0, 0, 0, -1, 0, 0, 0, -1];
  }

  // cross(from, [0, -1, 0]) = (fz, 0, -fx)
  const vx = fz;
  const vy = 0;
  const vz = -fx;
  const s = Math.hypot(vx, vy, vz);
  const kx = vx / s;
  const kz = vz / s;
  const c = dot;
  const oneMinusC = 1 - c;

  // Rodrigues' rotation formula
  return [
    c + kx * kx * oneMinusC,
    -kz * s,
    kx * kz * oneMinusC,
    kz * s,
    c,
    -kx * s,
    kx * kz * oneMinusC,
    kx * s,
    c + kz * kz * oneMinusC,
  ];
}

function applyMat3(m, x, y, z) {
  return [
    m[0] * x + m[1] * y + m[2] * z,
    m[3] * x + m[4] * y + m[5] * z,
    m[6] * x + m[7] * y + m[8] * z,
  ];
}

function sampleTriangleNormals(rawPositions, triCount) {
  // Sample up to 6,000 triangles to discover dominant flat face normal clusters quickly
  const stride = Math.max(1, Math.floor(triCount / 6000));
  const normalClusters = new Map();
  const sampleTris = [];

  for (let t = 0; t < triCount; t += stride) {
    const base = t * 9;
    const x1 = rawPositions[base];
    const y1 = rawPositions[base + 1];
    const z1 = rawPositions[base + 2];
    const x2 = rawPositions[base + 3];
    const y2 = rawPositions[base + 4];
    const z2 = rawPositions[base + 5];
    const x3 = rawPositions[base + 6];
    const y3 = rawPositions[base + 7];
    const z3 = rawPositions[base + 8];

    const ux = x2 - x1;
    const uy = y2 - y1;
    const uz = z2 - z1;
    const vx = x3 - x1;
    const vy = y3 - y1;
    const vz = z3 - z1;

    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const dblArea = Math.hypot(nx, ny, nz);
    if (dblArea < 1e-6) continue;

    const area = dblArea * 0.5;
    const unx = nx / dblArea;
    const uny = ny / dblArea;
    const unz = nz / dblArea;

    sampleTris.push({ x1, y1, z1, x2, y2, z2, x3, y3, z3, unx, uny, unz, area });

    const key = `${Math.round(unx * 6)},${Math.round(uny * 6)},${Math.round(unz * 6)}`;
    const prev = normalClusters.get(key);
    if (prev) {
      prev.area += area;
      prev.wx += unx * area;
      prev.wy += uny * area;
      prev.wz += unz * area;
    } else {
      normalClusters.set(key, {
        area,
        wx: unx * area,
        wy: uny * area,
        wz: unz * area,
      });
    }
  }

  return { sampleTris, normalClusters };
}

function buildOrientationCandidates(normalClusters) {
  const candidates = [
    [0, 0, -1],
    [0, -1, 0],
    [0, 0, 1],
    [0, 1, 0],
    [-1, 0, 0],
    [1, 0, 0],
  ];

  const topClusters = Array.from(normalClusters.values())
    .sort((a, b) => b.area - a.area)
    .slice(0, 8);

  for (const c of topClusters) {
    const len = Math.hypot(c.wx, c.wy, c.wz);
    if (len <= 1e-6) continue;
    const dir = [c.wx / len, c.wy / len, c.wz / len];
    const duplicate = candidates.some(
      (existing) =>
        existing[0] * dir[0] + existing[1] * dir[1] + existing[2] * dir[2] > 0.992
    );
    if (!duplicate) {
      candidates.push(dir);
    }
  }

  return candidates;
}

function scoreOrientationCandidate(sampleTris, mat) {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let totalArea = 0;

  const rotatedTris = new Array(sampleTris.length);
  for (let i = 0; i < sampleTris.length; i += 1) {
    const t = sampleTris[i];
    const p1 = applyMat3(mat, t.x1, t.y1, t.z1);
    const p2 = applyMat3(mat, t.x2, t.y2, t.z2);
    const p3 = applyMat3(mat, t.x3, t.y3, t.z3);
    const rn = applyMat3(mat, t.unx, t.uny, t.unz);

    minX = Math.min(minX, p1[0], p2[0], p3[0]);
    minY = Math.min(minY, p1[1], p2[1], p3[1]);
    minZ = Math.min(minZ, p1[2], p2[2], p3[2]);
    maxX = Math.max(maxX, p1[0], p2[0], p3[0]);
    maxY = Math.max(maxY, p1[1], p2[1], p3[1]);
    maxZ = Math.max(maxZ, p1[2], p2[2], p3[2]);
    totalArea += t.area;

    rotatedTris[i] = {
      avgY: (p1[1] + p2[1] + p3[1]) / 3,
      maxTriY: Math.max(p1[1], p2[1], p3[1]),
      ny: rn[1],
      area: t.area,
    };
  }

  const spanX = Math.max(0.1, maxX - minX);
  const spanY = Math.max(0.1, maxY - minY);
  const spanZ = Math.max(0.1, maxZ - minZ);
  const bedTol = Math.max(0.35, spanY * 0.035);

  let bedContactArea = 0;
  let overhangArea = 0;
  let comHeightWeighted = 0;

  for (const rt of rotatedTris) {
    comHeightWeighted += (rt.avgY - minY) * rt.area;
    if (rt.ny < -0.94 && rt.maxTriY <= minY + bedTol) {
      bedContactArea += rt.area;
    } else if (rt.ny < -0.71 && rt.avgY > minY + bedTol) {
      overhangArea += rt.area;
    }
  }

  const normalizedComHeight =
    totalArea > 0 ? comHeightWeighted / (totalArea * spanY) : 0.5;
  const footprint = Math.sqrt(spanX * spanZ);
  const stabilityRatio = Math.min(2.8, footprint / spanY);

  return (
    bedContactArea * 3.8 -
    overhangArea * 1.45 +
    totalArea * 0.3 * stabilityRatio -
    totalArea * 0.45 * normalizedComHeight
  );
}

function computeSignedTriangleVolumeMm3(x1, y1, z1, x2, y2, z2, x3, y3, z3) {
  const v321 = x3 * y2 * z1;
  const v231 = x2 * y3 * z1;
  const v312 = x3 * y1 * z2;
  const v132 = x1 * y3 * z2;
  const v213 = x2 * y1 * z3;
  const v123 = x1 * y2 * z3;
  return (1.0 / 6.0) * (-v321 + v231 + v312 - v132 - v213 + v123);
}

function computeSignedPositionsVolumeMm3(positions) {
  let signedVolumeMm3 = 0;
  for (let b = 0; b + 8 < positions.length; b += 9) {
    signedVolumeMm3 += computeSignedTriangleVolumeMm3(
      positions[b],
      positions[b + 1],
      positions[b + 2],
      positions[b + 3],
      positions[b + 4],
      positions[b + 5],
      positions[b + 6],
      positions[b + 7],
      positions[b + 8]
    );
  }
  return signedVolumeMm3;
}

function computeOrientedMeshMetrics(positions, spanY, normalSign) {
  const bedTol = Math.max(0.35, spanY * 0.035);
  let totalAreaMm2 = 0;
  let overhangAreaMm2 = 0;
  let overhangVolMm3 = 0;

  for (let b = 0; b + 8 < positions.length; b += 9) {
    const x1 = positions[b];
    const y1 = positions[b + 1];
    const z1 = positions[b + 2];
    const x2 = positions[b + 3];
    const y2 = positions[b + 4];
    const z2 = positions[b + 5];
    const x3 = positions[b + 6];
    const y3 = positions[b + 7];
    const z3 = positions[b + 8];

    const ux = x2 - x1;
    const uy = y2 - y1;
    const uz = z2 - z1;
    const vx = x3 - x1;
    const vy = y3 - y1;
    const vz = z3 - z1;

    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const dbl = Math.hypot(nx, ny, nz);
    if (dbl < 1e-6) continue;

    const area = dbl * 0.5;
    totalAreaMm2 += area;

    const uny = (ny / dbl) * normalSign;
    const avgY = (y1 + y2 + y3) / 3;
    if (uny < -0.82 && avgY > bedTol) {
      overhangAreaMm2 += area;
      overhangVolMm3 += area * (-uny) * avgY;
    }
  }

  return {
    surfaceAreaCm2: Math.round((totalAreaMm2 / 100) * 100) / 100,
    overhangAreaCm2: Math.round((overhangAreaMm2 / 100) * 100) / 100,
    overhangVolumeCm3: Math.round((overhangVolMm3 / 1000) * 100) / 100,
  };
}

function transformAndCenterPositions(rawPositions, bestMat, normalSign = 1) {
  const rotatedPositions = new Float32Array(rawPositions.length);
  let fMinX = Infinity;
  let fMinY = Infinity;
  let fMinZ = Infinity;
  let fMaxX = -Infinity;
  let fMaxY = -Infinity;
  let fMaxZ = -Infinity;

  for (let i = 0; i < rawPositions.length; i += 3) {
    const [rx, ry, rz] = applyMat3(
      bestMat,
      rawPositions[i],
      rawPositions[i + 1],
      rawPositions[i + 2]
    );
    rotatedPositions[i] = rx;
    rotatedPositions[i + 1] = ry;
    rotatedPositions[i + 2] = rz;
    fMinX = Math.min(fMinX, rx);
    fMinY = Math.min(fMinY, ry);
    fMinZ = Math.min(fMinZ, rz);
    fMaxX = Math.max(fMaxX, rx);
    fMaxY = Math.max(fMaxY, ry);
    fMaxZ = Math.max(fMaxZ, rz);
  }

  const cx = (fMinX + fMaxX) / 2;
  const cz = (fMinZ + fMaxZ) / 2;
  for (let i = 0; i < rotatedPositions.length; i += 3) {
    rotatedPositions[i] -= cx;
    rotatedPositions[i + 1] -= fMinY;
    rotatedPositions[i + 2] -= cz;
  }

  const spanX = Math.max(0.2, fMaxX - fMinX);
  const spanY = Math.max(0.2, fMaxY - fMinY);
  const spanZ = Math.max(0.2, fMaxZ - fMinZ);
  const metrics = computeOrientedMeshMetrics(rotatedPositions, spanY, normalSign);

  return {
    positions: rotatedPositions,
    dimensions: {
      lengthMm: Math.max(1, Math.round(spanX)),
      widthMm: Math.max(1, Math.round(spanZ)),
      heightMm: Math.max(1, Math.round(spanY)),
    },
    exactDimensions: {
      lengthMm: Math.round(spanX * 100) / 100,
      widthMm: Math.round(spanZ * 100) / 100,
      heightMm: Math.round(spanY * 100) / 100,
    },
    ...metrics,
  };
}

/**
 * Auto-orients raw CAD mesh positions onto the horizontal print bed (Y-up, seated at Y = 0)
 * by maximizing flat bed contact area, minimizing unsupported overhangs, and favoring low, broad layer strength.
 */
export function autoOrientMeshForPrint(rawPositions, signedVolumeMm3 = 0) {
  const triCount = Math.floor((rawPositions?.length || 0) / 9);
  if (triCount === 0) {
    return {
      positions: buildBoxMeshPositions(40, 30, 25),
      dimensions: { lengthMm: 40, widthMm: 30, heightMm: 25 },
      exactDimensions: { lengthMm: 40, widthMm: 30, heightMm: 25 },
      surfaceAreaCm2: 59,
      overhangAreaCm2: 0,
      overhangVolumeCm3: 0,
      orientationSummary: 'Seated flat on build plate',
    };
  }

  const { sampleTris, normalClusters } = sampleTriangleNormals(rawPositions, triCount);
  const candidates = buildOrientationCandidates(normalClusters);

  let bestMat = rotationMatrixToDown(candidates[0]);
  let bestScore = -Infinity;

  for (const dir of candidates) {
    const mat = rotationMatrixToDown(dir);
    const score = scoreOrientationCandidate(sampleTris, mat);
    if (score > bestScore) {
      bestScore = score;
      bestMat = mat;
    }
  }

  const normalSign = signedVolumeMm3 < -1e-4 ? -1 : 1;
  const oriented = transformAndCenterPositions(rawPositions, bestMat, normalSign);

  return {
    ...oriented,
    orientationSummary:
      'Auto-oriented flat on print bed for bed adhesion, minimal overhangs, and layer strength',
  };
}

function computeMeshVolumeCm3(signedVolumeMm3, dimensions) {
  const absVolumeCm3 = Math.abs(signedVolumeMm3) / 1000;
  if (absVolumeCm3 > 0.02 && absVolumeCm3 < 25000) {
    return Math.round(absVolumeCm3 * 100) / 100;
  }
  const fallbackBoxCm3 =
    (dimensions.lengthMm * dimensions.widthMm * dimensions.heightMm * 0.42) / 1000;
  return Math.max(0.2, Math.round(fallbackBoxCm3 * 100) / 100);
}

function buildParsedMeshPayload(rawPositions, signedVolumeMm3, parseMethod) {
  const oriented = autoOrientMeshForPrint(rawPositions, signedVolumeMm3);
  const volumeCm3 = computeMeshVolumeCm3(
    signedVolumeMm3,
    oriented.exactDimensions || oriented.dimensions
  );

  return {
    parseMethod,
    triangleCount: Math.floor(rawPositions.length / 9),
    volumeCm3,
    surfaceAreaCm2: oriented.surfaceAreaCm2,
    overhangAreaCm2: oriented.overhangAreaCm2,
    overhangVolumeCm3: oriented.overhangVolumeCm3,
    dimensions: oriented.dimensions,
    exactDimensions: oriented.exactDimensions,
    meshPositions: oriented.positions,
    rawCadPositions: rawPositions,
    orientationSummary: oriented.orientationSummary,
  };
}

function parseBinaryStl(buffer) {
  if (buffer.byteLength < 84) return null;
  const view = new DataView(buffer);
  const triangleCount = view.getUint32(80, true);
  if (triangleCount === 0 || 84 + triangleCount * 50 !== buffer.byteLength) {
    return null;
  }

  const positions = new Float32Array(triangleCount * 9);
  let signedVolumeMm3 = 0;
  let outIdx = 0;

  for (let i = 0; i < triangleCount; i += 1) {
    const base = 84 + i * 50;
    const x1 = view.getFloat32(base + 12, true);
    const y1 = view.getFloat32(base + 16, true);
    const z1 = view.getFloat32(base + 20, true);
    const x2 = view.getFloat32(base + 24, true);
    const y2 = view.getFloat32(base + 28, true);
    const z2 = view.getFloat32(base + 32, true);
    const x3 = view.getFloat32(base + 36, true);
    const y3 = view.getFloat32(base + 40, true);
    const z3 = view.getFloat32(base + 44, true);

    if (
      !Number.isFinite(x1) ||
      !Number.isFinite(y1) ||
      !Number.isFinite(z1) ||
      !Number.isFinite(x2) ||
      !Number.isFinite(y2) ||
      !Number.isFinite(z2) ||
      !Number.isFinite(x3) ||
      !Number.isFinite(y3) ||
      !Number.isFinite(z3)
    ) {
      continue;
    }

    positions[outIdx++] = x1;
    positions[outIdx++] = y1;
    positions[outIdx++] = z1;
    positions[outIdx++] = x2;
    positions[outIdx++] = y2;
    positions[outIdx++] = z2;
    positions[outIdx++] = x3;
    positions[outIdx++] = y3;
    positions[outIdx++] = z3;

    signedVolumeMm3 += computeSignedTriangleVolumeMm3(x1, y1, z1, x2, y2, z2, x3, y3, z3);
  }

  const trimmed = outIdx === positions.length ? positions : positions.subarray(0, outIdx);
  if (trimmed.length < 9) return null;

  return buildParsedMeshPayload(trimmed, signedVolumeMm3, 'Binary STL');
}

function parseAsciiStl(text) {
  const coords = [];
  const chunks = text.split(/\bvertex\s+/i);
  for (let i = 1; i < chunks.length; i += 1) {
    const tokens = chunks[i].trim().split(/\s+/);
    if (tokens.length < 3) continue;
    const x = Number.parseFloat(tokens[0]);
    const y = Number.parseFloat(tokens[1]);
    const z = Number.parseFloat(tokens[2]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    coords.push(x, y, z);
  }

  const triCount = Math.floor(coords.length / 9);
  if (triCount < 1) return null;

  const rawPositions = new Float32Array(triCount * 9);
  let signedVolumeMm3 = 0;

  for (let i = 0; i < triCount; i += 1) {
    const b = i * 9;
    const x1 = coords[b];
    const y1 = coords[b + 1];
    const z1 = coords[b + 2];
    const x2 = coords[b + 3];
    const y2 = coords[b + 4];
    const z2 = coords[b + 5];
    const x3 = coords[b + 6];
    const y3 = coords[b + 7];
    const z3 = coords[b + 8];
    rawPositions.set([x1, y1, z1, x2, y2, z2, x3, y3, z3], b);
    signedVolumeMm3 += computeSignedTriangleVolumeMm3(x1, y1, z1, x2, y2, z2, x3, y3, z3);
  }

  return buildParsedMeshPayload(rawPositions, signedVolumeMm3, 'ASCII STL');
}

function parseObjFace(line, vertices, triVerts) {
  const tokens = line.slice(2).trim().split(/\s+/);
  const faceIndices = tokens
    .map((t) => {
      const idx = Number.parseInt(t.split('/')[0], 10);
      return idx < 0 ? vertices.length + idx : idx - 1;
    })
    .filter((idx) => idx >= 0 && idx < vertices.length);

  for (let k = 1; k + 1 < faceIndices.length; k += 1) {
    const a = vertices[faceIndices[0]];
    const b = vertices[faceIndices[k]];
    const c = vertices[faceIndices[k + 1]];
    triVerts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  }
}

function parseAsciiObj(text) {
  const vertices = [];
  const triVerts = [];
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('v ')) {
      const parts = line.split(/\s+/);
      if (parts.length >= 4) {
        const x = Number.parseFloat(parts[1]);
        const y = Number.parseFloat(parts[2]);
        const z = Number.parseFloat(parts[3]);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          vertices.push([x, y, z]);
        }
      }
    } else if (line.startsWith('f ') && vertices.length >= 3) {
      parseObjFace(line, vertices, triVerts);
    }
  }

  if (vertices.length < 3) return null;

  const hasTriangles = triVerts.length >= 9;
  const rawPositions = hasTriangles
    ? new Float32Array(triVerts)
    : buildBoxMeshPositions(40, 30, 25);
  const signedVolumeMm3 = hasTriangles ? computeSignedPositionsVolumeMm3(rawPositions) : 0;

  return buildParsedMeshPayload(rawPositions, signedVolumeMm3, 'Wavefront OBJ');
}

export function estimateModelFromFile(file) {
  const sizeBytes = file?.size || 120000;
  const sizeKb = Math.max(8, sizeBytes / 1024);
  const ext = (file?.name?.split('.').pop() || 'stl').toLowerCase();

  let formatFactor = 1.0;
  if (ext === '3mf') {
    formatFactor = 2.4;
  } else if (ext === 'obj') {
    formatFactor = 0.85;
  }
  const rawVolume = Math.pow(sizeKb * formatFactor, 0.56) * 1.85;
  const volumeCm3 = Math.min(420, Math.max(8, Math.round(rawVolume * 10) / 10));

  const boundingVolMm3 = (volumeCm3 * 1000) / 0.42;
  const baseSide = Math.cbrt(boundingVolMm3);
  const lengthMm = Math.round(baseSide * 1.25);
  const widthMm = Math.round(baseSide * 1.0);
  const heightMm = Math.round(baseSide * 0.8);

  return {
    fileName: file.name,
    fileSizeBytes: sizeBytes,
    fileExtension: ext,
    parseMethod: `${ext.toUpperCase()} Mesh Estimate`,
    volumeCm3,
    dimensions: { lengthMm, widthMm, heightMm },
    meshPositions: buildBoxMeshPositions(lengthMm, widthMm, heightMm),
    orientationSummary: 'Seated flat on build plate for stability',
  };
}

async function readFileAsArrayBuffer(file) {
  return file.arrayBuffer();
}

function decodeUtf8(buffer) {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8').decode(buffer);
  }
  const bytes = new Uint8Array(buffer);
  let out = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    out += String.fromCodePoint(...bytes.subarray(i, i + chunkSize));
  }
  return out;
}

const THREE_MF_UNIT_MM = {
  millimeter: 1,
  centimeter: 10,
  meter: 1000,
  inch: 25.4,
  foot: 304.8,
  micron: 0.001,
};

function findZipEndOfCentralDirectory(bytes) {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

function listZipModelEntries(buffer) {
  const bytes = new Uint8Array(buffer);
  const eocdOffset = findZipEndOfCentralDirectory(bytes);
  if (eocdOffset < 0) return [];

  const view = new DataView(buffer);
  const entryCount = view.getUint16(eocdOffset + 10, true);
  let cursor = view.getUint32(eocdOffset + 16, true);
  const entries = [];

  for (let i = 0; i < entryCount && cursor + 46 <= bytes.length; i += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLen);
    const normalizedPath = decodeUtf8(nameBytes).replace(/^\/+/, '').toLowerCase();
    cursor += 46 + nameLen + extraLen + commentLen;

    if (normalizedPath.endsWith('.model')) {
      entries.push({ path: normalizedPath, method, compSize, localHeaderOffset });
    }
  }

  entries.sort((a, b) => {
    const aRoot = a.path === '3d/3dmodel.model' ? 0 : 1;
    const bRoot = b.path === '3d/3dmodel.model' ? 0 : 1;
    return aRoot - bRoot || a.path.length - b.path.length;
  });
  return entries;
}

async function extractZipEntryBytes(buffer, entry) {
  if (!entry) return null;
  const view = new DataView(buffer);
  const off = entry.localHeaderOffset;
  if (off + 30 > buffer.byteLength || view.getUint32(off, true) !== 0x04034b50) {
    return null;
  }
  const nameLen = view.getUint16(off + 26, true);
  const extraLen = view.getUint16(off + 28, true);
  const dataStart = off + 30 + nameLen + extraLen;
  if (dataStart + entry.compSize > buffer.byteLength) return null;

  const slice = new Uint8Array(buffer, dataStart, entry.compSize);
  if (entry.method === 0) return slice;
  if (entry.method !== 8 || typeof DecompressionStream === 'undefined') return null;

  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([slice]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function get3mfLocalName(el) {
  return String(el?.localName || el?.tagName || '').split(':').pop().toLowerCase();
}

function get3mfAttr(el, targetLocal) {
  if (!el?.attributes) return null;
  for (const attr of el.attributes) {
    const name = String(attr.localName || attr.name || '').split(':').pop().toLowerCase();
    if (name === targetLocal) return attr.value;
  }
  return null;
}

function find3mfChildElements(parentEl, localName) {
  const matches = [];
  if (!parentEl?.children) return matches;
  for (const child of parentEl.children) {
    if (get3mfLocalName(child) === localName) {
      matches.push(child);
    }
  }
  return matches;
}

function parse3mfTransform(rawAttr) {
  const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  if (!rawAttr) return identity;
  const nums = rawAttr.trim().split(/\s+/).map(Number.parseFloat);
  if (nums.length !== 12 || nums.some((n) => !Number.isFinite(n))) return identity;
  return nums;
}

function compose3mfTransforms(childTf, parentTf) {
  const out = new Array(12).fill(0);
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      out[r * 3 + c] =
        childTf[r * 3] * parentTf[c] +
        childTf[r * 3 + 1] * parentTf[3 + c] +
        childTf[r * 3 + 2] * parentTf[6 + c];
    }
  }
  for (let c = 0; c < 3; c += 1) {
    out[9 + c] =
      childTf[9] * parentTf[c] +
      childTf[10] * parentTf[3 + c] +
      childTf[11] * parentTf[6 + c] +
      parentTf[9 + c];
  }
  return out;
}

function apply3mfTransformToTris(tris, m) {
  const isIdentity =
    m[0] === 1 &&
    m[4] === 1 &&
    m[8] === 1 &&
    m[1] === 0 &&
    m[2] === 0 &&
    m[3] === 0 &&
    m[5] === 0 &&
    m[6] === 0 &&
    m[7] === 0 &&
    m[9] === 0 &&
    m[10] === 0 &&
    m[11] === 0;
  if (isIdentity) return tris;

  const out = new Float32Array(tris.length);
  for (let i = 0; i < tris.length; i += 3) {
    const x = tris[i];
    const y = tris[i + 1];
    const z = tris[i + 2];
    out[i] = x * m[0] + y * m[3] + z * m[6] + m[9];
    out[i + 1] = x * m[1] + y * m[4] + z * m[7] + m[10];
    out[i + 2] = x * m[2] + y * m[5] + z * m[8] + m[11];
  }
  return out;
}

function extract3mfMeshFloat32(meshEl, scaleMm) {
  const vertices = [];
  for (const vertsGroup of find3mfChildElements(meshEl, 'vertices')) {
    for (const vEl of find3mfChildElements(vertsGroup, 'vertex')) {
      const x = Number.parseFloat(get3mfAttr(vEl, 'x'));
      const y = Number.parseFloat(get3mfAttr(vEl, 'y'));
      const z = Number.parseFloat(get3mfAttr(vEl, 'z'));
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        vertices.push([x * scaleMm, y * scaleMm, z * scaleMm]);
      }
    }
  }
  if (vertices.length < 3) return null;

  const triCoords = [];
  for (const trisGroup of find3mfChildElements(meshEl, 'triangles')) {
    for (const tEl of find3mfChildElements(trisGroup, 'triangle')) {
      const v1 = Number.parseInt(get3mfAttr(tEl, 'v1'), 10);
      const v2 = Number.parseInt(get3mfAttr(tEl, 'v2'), 10);
      const v3 = Number.parseInt(get3mfAttr(tEl, 'v3'), 10);
      const a = vertices[v1];
      const b = vertices[v2];
      const c = vertices[v3];
      if (a && b && c) {
        triCoords.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      }
    }
  }
  return triCoords.length >= 9 ? new Float32Array(triCoords) : null;
}

function index3mfModelDocument(entryPath, xmlText, objectsMap, rootBuilds) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const modelEl = doc.documentElement;
  if (!modelEl || get3mfLocalName(modelEl) !== 'model') return;

  const unitName = String(get3mfAttr(modelEl, 'unit') || 'millimeter').toLowerCase();
  const scaleMm = THREE_MF_UNIT_MM[unitName] || 1;

  for (const resEl of find3mfChildElements(modelEl, 'resources')) {
    for (const objEl of find3mfChildElements(resEl, 'object')) {
      const oid = get3mfAttr(objEl, 'id');
      if (!oid) continue;
      const meshEl = find3mfChildElements(objEl, 'mesh')[0] || null;
      const tris = meshEl ? extract3mfMeshFloat32(meshEl, scaleMm) : null;
      const components = [];
      for (const compGroup of find3mfChildElements(objEl, 'components')) {
        for (const compEl of find3mfChildElements(compGroup, 'component')) {
          const cid = get3mfAttr(compEl, 'objectid');
          if (!cid) continue;
          const cpath = get3mfAttr(compEl, 'path');
          components.push({
            cid,
            cpath: cpath ? cpath.replace(/^\/+/, '').toLowerCase() : null,
            tf: parse3mfTransform(get3mfAttr(compEl, 'transform')),
          });
        }
      }
      objectsMap.set(`${entryPath}#${oid}`, { tris, components });
    }
  }

  for (const buildEl of find3mfChildElements(modelEl, 'build')) {
    for (const itemEl of find3mfChildElements(buildEl, 'item')) {
      const oid = get3mfAttr(itemEl, 'objectid');
      if (!oid) continue;
      const ipath = get3mfAttr(itemEl, 'path');
      rootBuilds.push({
        entryPath: ipath ? ipath.replace(/^\/+/, '').toLowerCase() : entryPath,
        oid,
        tf: parse3mfTransform(get3mfAttr(itemEl, 'transform')),
      });
    }
  }
}

function collect3mfObjectTriangles(entryPath, oid, tf, objectsMap, chunks, depth = 0) {
  if (depth > 12) return;
  const node = objectsMap.get(`${entryPath}#${oid}`);
  if (!node) return;
  if (node.tris) {
    chunks.push(apply3mfTransformToTris(node.tris, tf));
  }
  for (const comp of node.components) {
    const targetPath = comp.cpath || entryPath;
    collect3mfObjectTriangles(
      targetPath,
      comp.cid,
      compose3mfTransforms(comp.tf, tf),
      objectsMap,
      chunks,
      depth + 1
    );
  }
}

function concatFloat32Chunks(chunks) {
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const combined = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.length;
  }
  return combined;
}

async function tryParse3mfFile(buffer) {
  if (typeof DOMParser === 'undefined') return null;
  const modelEntries = listZipModelEntries(buffer);
  if (modelEntries.length === 0) return null;

  const extractedDocs = await Promise.all(
    modelEntries.map(async (entry) => ({
      path: entry.path,
      bytes: await extractZipEntryBytes(buffer, entry),
    }))
  );

  const objectsMap = new Map();
  const rootBuilds = [];
  for (const docInfo of extractedDocs) {
    if (!docInfo.bytes) continue;
    index3mfModelDocument(docInfo.path, decodeUtf8(docInfo.bytes), objectsMap, rootBuilds);
  }

  const chunks = [];
  for (const item of rootBuilds) {
    collect3mfObjectTriangles(item.entryPath, item.oid, item.tf, objectsMap, chunks, 0);
  }
  if (chunks.length === 0) {
    for (const node of objectsMap.values()) {
      if (node.tris) chunks.push(node.tris);
    }
  }
  if (chunks.length === 0) return null;

  const rawPositions = concatFloat32Chunks(chunks);
  if (rawPositions.length < 9) return null;
  const signedVolumeMm3 = computeSignedPositionsVolumeMm3(rawPositions);

  return buildParsedMeshPayload(rawPositions, signedVolumeMm3, '3MF Mesh');
}

async function tryParseMeshFromFile(file, ext) {
  const buffer = await readFileAsArrayBuffer(file);
  if (ext === '3mf') {
    return tryParse3mfFile(buffer);
  }
  if (ext === 'stl') {
    const binaryResult = parseBinaryStl(buffer);
    if (binaryResult) return binaryResult;
  }
  if (buffer.byteLength > 12 * 1024 * 1024) {
    return null;
  }
  const text = decodeUtf8(buffer);
  return ext === 'stl' ? parseAsciiStl(text) : parseAsciiObj(text);
}

/**
 * Parses an uploaded .stl, .obj, or .3mf File object, extracts ALL mesh triangles, and auto-orients safely onto print bed.
 */
export async function parse3DModelFile(file) {
  const ext = (file?.name?.split('.').pop() || '').toLowerCase();

  try {
    if (file && ALLOWED_MODEL_EXTENSIONS.includes(ext)) {
      const parsed = await tryParseMeshFromFile(file, ext);
      if (parsed) {
        return {
          fileName: file.name,
          fileSizeBytes: file.size,
          fileExtension: ext,
          ...parsed,
        };
      }
    }
  } catch {
    // Fall back to deterministic file-size estimation
  }

  return estimateModelFromFile(file);
}

/**
 * Calculates itemized ₹ pricing with Print Time (rate/min) + Material (rate/g) = Unit Price.
 * Guarantees: machineCost + materialCost === unitPrice, and totalPrice === unitPrice * quantity.
 */
export function calculateQuotePricing({
  volumeCm3 = 20,
  dimensions = { lengthMm: 40, widthMm: 30, heightMm: 25 },
  technologyId = 'FDM',
  materialId = 'PLA',
  infill = 20,
  layerHeight = '0.2',
  scalePercent = 100,
  wallLoops = 2,
  autoSupports = true,
  quantity = 1,
}) {
  const technology = getTechnologyById(technologyId);
  const material = getMaterialById(materialId);
  const layerSpec =
    LAYER_HEIGHTS.find((l) => l.value === String(layerHeight)) || LAYER_HEIGHTS[1];

  const clampedScale = Math.min(500, Math.max(10, Number(scalePercent) || 100));
  const linearScale = clampedScale / 100;
  const volumeScale = Math.pow(linearScale, 3);

  const clampedInfill = Math.min(100, Math.max(10, Number(infill) || 20));
  const clampedWalls = Math.min(6, Math.max(2, Number(wallLoops) || 2));
  const qty = Math.min(200, Math.max(1, Math.floor(Number(quantity) || 1)));
  const scaledVolumeCm3 = Math.max(0.5, Number(volumeCm3 || 20) * volumeScale);

  const scaledDimensions = {
    lengthMm: Math.max(1, Math.round((dimensions?.lengthMm || 40) * linearScale)),
    widthMm: Math.max(1, Math.round((dimensions?.widthMm || 30) * linearScale)),
    heightMm: Math.max(1, Math.round((dimensions?.heightMm || 25) * linearScale)),
  };

  const wallShellBonus = (clampedWalls - 2) * 0.04;
  const baseShellRatio = 0.30;
  const effectiveFillRatio = Math.min(
    1,
    baseShellRatio + wallShellBonus + (1 - baseShellRatio - wallShellBonus) * (clampedInfill / 100)
  );

  const unitWeightGrams = Math.max(
    1,
    Math.round(scaledVolumeCm3 * material.densityGcm3 * effectiveFillRatio)
  );

  const baseMinutesPerCm3 = 2.1;
  const supportTimeFactor = autoSupports ? 1.12 : 1.0;
  const printMinutes = Math.max(
    5,
    Math.round(
      scaledVolumeCm3 *
        baseMinutesPerCm3 *
        (0.55 + 0.45 * effectiveFillRatio) *
        layerSpec.timeMultiplier *
        supportTimeFactor
    )
  );

  const layerCount = Math.max(
    1,
    Math.round(scaledDimensions.heightMm / Number(layerSpec.value || 0.2))
  );

  const ratePerMinute = Math.round(material.ratePerMinute * technology.rateMultiplier * 10) / 10;
  const ratePerGram = Math.round(material.pricePerGram * technology.rateMultiplier * 10) / 10;

  const machineCost = Math.max(5, Math.ceil(printMinutes * ratePerMinute));
  const materialCost = Math.max(1, Math.ceil(unitWeightGrams * ratePerGram));

  const unitPrice = machineCost + materialCost;
  const totalPrice = unitPrice * qty;

  return {
    technology,
    material,
    layerSpec,
    infill: clampedInfill,
    scalePercent: clampedScale,
    wallLoops: clampedWalls,
    autoSupports: Boolean(autoSupports),
    quantity: qty,
    volumeCm3: Math.round(scaledVolumeCm3 * 10) / 10,
    dimensions: scaledDimensions,
    layerCount,
    unitWeightGrams,
    totalWeightGrams: unitWeightGrams * qty,
    printMinutes,
    estimatedPrintTimeLabel: formatDuration(printMinutes),
    ratePerMinute,
    ratePerGram,
    machineCost,
    materialCost,
    unitPrice,
    totalPrice,
  };
}

export const ENDER3_V3_SE_SPEC = {
  model: 'Creality Ender-3 V3 SE',
  bedXMm: 220,
  bedYMm: 220,
  bedZMm: 250,
  bedClearanceMarginMm: 8,
  partSpacingMm: 6,
  maxQuantity: 200,
  maxBuildPlates: 50,
};

/**
 * Resolves the live hourly machine rate for a material from Firestore config/pricing.
 */
export function resolveLiveHourlyRate(pricingConfig, materialId) {
  const byMaterial = pricingConfig?.machineHourlyRateByMaterialInr;
  if (byMaterial && typeof byMaterial === 'object') {
    const explicitVal = byMaterial[materialId];
    if (typeof explicitVal === 'number' && Number.isFinite(explicitVal) && explicitVal >= 0) {
      return explicitVal;
    }
    const hasExplicitKey = Object.hasOwn(byMaterial, materialId);
    const hasAnyConfigured = Object.values(byMaterial).some(
      (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0
    );
    if (hasAnyConfigured && hasExplicitKey) {
      return null;
    }
  }
  const scalar = pricingConfig?.machineHourlyRateInr;
  return typeof scalar === 'number' && Number.isFinite(scalar) && scalar >= 0 ? scalar : null;
}

export function normalizeOtherCharges(pricingConfig) {
  const raw = Array.isArray(pricingConfig?.otherCharges) ? pricingConfig.otherCharges : [];
  const out = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || entry.active === false) continue;
    const title = String(entry.title || '').trim();
    const amount = entry.amountInr;
    if (!title || typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
      continue;
    }
    out.push({
      id: String(entry.id || title),
      title,
      amountInr: Math.round(amount * 100) / 100,
    });
  }
  return out;
}

export function formatDurationHms(totalSeconds) {
  const secs = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hours = Math.floor(secs / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${rem}s`;
  return `${rem}s`;
}

export function computeBrowserPlateLayout({ lengthMm, widthMm, heightMm, quantity = 1 }) {
  const qty = Math.min(ENDER3_V3_SE_SPEC.maxQuantity, Math.max(1, Math.floor(Number(quantity) || 1)));
  const usableX = ENDER3_V3_SE_SPEC.bedXMm - ENDER3_V3_SE_SPEC.bedClearanceMarginMm * 2;
  const usableY = ENDER3_V3_SE_SPEC.bedYMm - ENDER3_V3_SE_SPEC.bedClearanceMarginMm * 2;
  const spacing = ENDER3_V3_SE_SPEC.partSpacingMm;

  if (lengthMm <= 0 || widthMm <= 0 || heightMm <= 0) {
    return {
      printable: false,
      requiredPlates: 0,
      partsPerPlate: 0,
      issues: ['Model geometry has zero or invalid bounding dimensions.'],
    };
  }
  if (heightMm > ENDER3_V3_SE_SPEC.bedZMm) {
    return {
      printable: false,
      requiredPlates: 0,
      partsPerPlate: 0,
      issues: [
        `Height ${heightMm} mm exceeds Creality Ender-3 V3 SE Z-limit (${ENDER3_V3_SE_SPEC.bedZMm} mm). Scale down to print.`,
      ],
    };
  }

  const fitCount = (fx, fy) => {
    const cols = Math.floor((usableX + spacing) / (fx + spacing));
    const rows = Math.floor((usableY + spacing) / (fy + spacing));
    return Math.max(0, cols) * Math.max(0, rows);
  };

  const partsPerPlate = Math.max(fitCount(lengthMm, widthMm), fitCount(widthMm, lengthMm));
  if (partsPerPlate < 1) {
    return {
      printable: false,
      requiredPlates: 0,
      partsPerPlate: 0,
      issues: [
        `Footprint ${lengthMm} × ${widthMm} mm exceeds safe printable bed (${usableX} × ${usableY} mm). Scale down or split model.`,
      ],
    };
  }

  const requiredPlates = Math.ceil(qty / partsPerPlate);
  if (requiredPlates > ENDER3_V3_SE_SPEC.maxBuildPlates) {
    return {
      printable: false,
      requiredPlates,
      partsPerPlate,
      issues: [`Quantity ${qty} requires ${requiredPlates} build plates (max ${ENDER3_V3_SE_SPEC.maxBuildPlates}).`],
    };
  }

  return {
    printable: true,
    requiredPlates,
    partsPerPlate,
    issues: [],
  };
}

/**
 * Computes exact customer INR pricing from live Firestore config/pricing parameters.
 */
export function calculateLiveFirestorePricing({
  materialId,
  totalFilamentGrams,
  estimatedPrintTimeSeconds,
  quantity = 1,
  pricingConfig,
}) {
  if (!pricingConfig) {
    return {
      pricingAvailable: false,
      unavailableReason: 'Live Firestore pricing is loading or not configured in config/pricing.',
      materialCost: null,
      machineCost: null,
      otherCharges: [],
      otherChargesTotal: 0,
      unitPrice: null,
      totalPrice: null,
    };
  }

  const matRates = pricingConfig.materialCostPerGramInr || {};
  const matCostPerGram = matRates[materialId];
  const machineHourlyRate = resolveLiveHourlyRate(pricingConfig, materialId);

  if (typeof matCostPerGram !== 'number' || !Number.isFinite(matCostPerGram) || matCostPerGram < 0) {
    return {
      pricingAvailable: false,
      unavailableReason: `Material rate for ${materialId} is not configured in Admin Pricing.`,
      materialCost: null,
      machineCost: null,
      otherCharges: [],
      otherChargesTotal: 0,
      unitPrice: null,
      totalPrice: null,
    };
  }

  if (machineHourlyRate === null) {
    return {
      pricingAvailable: false,
      unavailableReason: `Machine hourly rate for ${materialId} is not configured in Admin Pricing.`,
      materialCost: null,
      machineCost: null,
      otherCharges: [],
      otherChargesTotal: 0,
      unitPrice: null,
      totalPrice: null,
    };
  }

  const qty = Math.max(1, Math.floor(Number(quantity) || 1));
  const grams = Math.max(0, Number(totalFilamentGrams) || 0);
  const secs = Math.max(0, Number(estimatedPrintTimeSeconds) || 0);

  const materialCost = Math.round(grams * matCostPerGram);
  const machineCost = Math.round((secs / 3600) * machineHourlyRate);
  const otherCharges = normalizeOtherCharges(pricingConfig);
  const otherChargesTotal = Math.round(
    otherCharges.reduce((sum, entry) => sum + entry.amountInr, 0)
  );
  const totalPrice = materialCost + machineCost + otherChargesTotal;
  const unitPrice = qty === 1 ? totalPrice : Math.round(totalPrice / qty);

  return {
    pricingAvailable: true,
    unavailableReason: '',
    currency: pricingConfig.currency || 'INR',
    materialRatePerGramInr: matCostPerGram,
    materialCostPerGramInr: matCostPerGram,
    machineHourlyRateInr: machineHourlyRate,
    materialCost,
    machineCost,
    otherCharges,
    otherChargesTotal,
    otherChargesBreakdown: otherCharges,
    unitPrice,
    totalPrice,
    pricingSource: 'firestore/config/pricing',
  };
}

const ENDER3_SHELL_SEC_PER_GRAM = {
  PLA: 158,
  PETG: 186,
  TPU: 276,
};

const ENDER3_INFILL_SEC_PER_GRAM = {
  PLA: 142,
  PETG: 168,
  TPU: 266,
};

const ENDER3_ACCEL_SENSITIVITY = {
  PLA: 1.0,
  PETG: 0.25,
  TPU: 0.05,
};

const ENDER3_LAYER_OVERHEAD_SECONDS = {
  PLA: 4.1,
  PETG: 4.8,
  TPU: 6.8,
};

function computeBrowserGeomSlowdown({
  triangleCount,
  scaledVolumeCm3,
  scaledLenMm,
  scaledWidMm,
  scaledHgtMm,
  materialId,
}) {
  const bboxCm3 = Math.max(0.1, (scaledLenMm * scaledWidMm * scaledHgtMm) / 1000);
  const bboxFill = Math.min(1, scaledVolumeCm3 / bboxCm3);
  const triCount = Math.max(12, Number(triangleCount || 12));
  const triFactor =
    triCount > 100 ? Math.min(0.14, Math.log10(triCount / 100) * 0.05) : 0;
  const xyAreaMm2 = scaledLenMm * scaledWidMm;
  const sparseIslandFactor =
    Math.max(0, 0.35 - bboxFill) * Math.min(1, xyAreaMm2 / 4000) * 0.65;
  const accelSens = ENDER3_ACCEL_SENSITIVITY[materialId] ?? 0.5;
  return 1 + (triFactor + sparseIslandFactor) * accelSens;
}

/**
 * Computes complete client-side analysis & quotation compatible with Quote.js and CartContext.js.
 */
export function buildBrowserSliceResult({
  parsed,
  materialId = 'PLA',
  materials = [],
  layerHeight = '0.2',
  infill = 20,
  scalePercent = 100,
  unitMultiplier = 1,
  wallLoops = 2,
  supportsMode = 'auto',
  orientationPreset = 'recommended',
  quantity = 1,
  pricingConfig = null,
  existingUploadId = '',
}) {
  const matObj =
    materials.find((m) => m.id === materialId) || getMaterialById(materialId);
  const density = Number(matObj?.densityGcm3 || (materialId === 'PETG' ? 1.27 : 1.24));
  const layerNum = Number.parseFloat(layerHeight) || 0.2;

  const clampedScale = Math.min(500, Math.max(10, Number(scalePercent) || 100));
  const unitMul = Number(unitMultiplier) || 1;
  const linearScale = (clampedScale / 100) * unitMul;
  const volumeScale = Math.pow(linearScale, 3);
  const clampedInfill = Math.min(100, Math.max(5, Number(infill) || 20));
  const clampedWalls = Math.min(6, Math.max(1, Number(wallLoops) || 2));
  const qty = Math.min(ENDER3_V3_SE_SPEC.maxQuantity, Math.max(1, Math.floor(Number(quantity) || 1)));
  const supportsEnabled = supportsMode !== 'disabled';

  const baseDims =
    parsed?.exactDimensions || parsed?.dimensions || { lengthMm: 40, widthMm: 30, heightMm: 25 };
  const scaledLenMm = Math.max(0.2, Math.round(baseDims.lengthMm * linearScale * 10) / 10);
  const scaledWidMm = Math.max(0.2, Math.round(baseDims.widthMm * linearScale * 10) / 10);
  const scaledHgtMm = Math.max(0.2, Math.round(baseDims.heightMm * linearScale * 10) / 10);
  const scaledVolumeCm3 = Math.max(0.05, Number(parsed?.volumeCm3 || 10) * volumeScale);

  const fallbackAreaCm2 =
    ((2 *
      (scaledLenMm * scaledWidMm +
        scaledWidMm * scaledHgtMm +
        scaledLenMm * scaledHgtMm)) /
      100) *
    1.15;
  const scaledAreaCm2 =
    Number(parsed?.surfaceAreaCm2) > 0
      ? Number(parsed.surfaceAreaCm2) * linearScale * linearScale
      : fallbackAreaCm2;
  const scaledOverhangVolCm3 = Math.max(0, Number(parsed?.overhangVolumeCm3 || 0) * volumeScale);
  const scaledOverhangAreaCm2 = Math.max(
    0,
    Number(parsed?.overhangAreaCm2 || 0) * linearScale * linearScale
  );

  // Creality Print Ender-3 V3 SE shell + infill mass model (0.4mm nozzle)
  const tShellCm = 0.044 + (clampedWalls - 1) * 0.04;
  const shellVolCm3 = Math.min(scaledVolumeCm3 * 0.96, scaledAreaCm2 * tShellCm * 0.94);
  const coreVolCm3 = Math.max(0, scaledVolumeCm3 - shellVolCm3);
  const unitModelCm3 = shellVolCm3 + coreVolCm3 * (clampedInfill / 100);
  const flowCorr = materialId === 'TPU' ? 1.0 : 0.95;
  const unitModelGrams = unitModelCm3 * density * flowCorr + 0.08;
  const shellFrac = shellVolCm3 / Math.max(0.05, unitModelCm3);
  const rawSupportGrams =
    supportsEnabled && scaledOverhangVolCm3 > 0.6
      ? (scaledOverhangVolCm3 * 0.12 + scaledOverhangAreaCm2 * 0.35) * density
      : 0;
  const unitSupportGrams = Math.min(rawSupportGrams, unitModelGrams * 0.85);
  const unitGramsExact = unitModelGrams + unitSupportGrams;

  const perUnitFilamentGrams = Math.round(Math.max(0.2, unitGramsExact) * 10) / 10;
  const totalFilamentGrams = Math.round(Math.max(0.2, unitGramsExact * qty) * 10) / 10;
  const supportWeightGrams = Math.round(unitSupportGrams * qty * 10) / 10;
  const filamentLengthMeters = Math.round((totalFilamentGrams / 2.98) * 100) / 100;

  const layout = computeBrowserPlateLayout({
    lengthMm: scaledLenMm,
    widthMm: scaledWidMm,
    heightMm: scaledHgtMm,
    quantity: qty,
  });

  const shellRate = ENDER3_SHELL_SEC_PER_GRAM[materialId] || 165;
  const infillRate = ENDER3_INFILL_SEC_PER_GRAM[materialId] || 150;
  const effSecPerGram = shellFrac * shellRate + (1 - shellFrac) * infillRate;
  const geomSlowdown = computeBrowserGeomSlowdown({
    triangleCount: parsed?.triangleCount,
    scaledVolumeCm3,
    scaledLenMm,
    scaledWidMm,
    scaledHgtMm,
    materialId,
  });
  const baseLayerSec = ENDER3_LAYER_OVERHEAD_SECONDS[materialId] || 4.3;
  const lhScale = 0.2 / Math.max(0.08, layerNum);
  const totalLayerCount = Math.max(1, Math.round(scaledHgtMm / Math.max(0.08, layerNum)));
  const minFootprint = Math.min(scaledLenMm, scaledWidMm);
  const xyMinFloor = minFootprint < 2 ? 0.28 : 0.56;
  const xyFactor = Math.min(1.0, Math.max(xyMinFloor, Math.max(scaledLenMm, scaledWidMm) / 45.0));
  const layerOverheadSec = baseLayerSec * xyFactor;
  const perUnitSeconds =
    unitModelGrams * effSecPerGram * geomSlowdown * lhScale +
    unitSupportGrams * (effSecPerGram * lhScale + 90) +
    totalLayerCount * layerOverheadSec;
  const batchEfficiency = qty <= 2 ? 1.0 : Math.max(0.86, 1.0 - 0.04 * Math.min(4, qty - 2));
  const estimatedPrintTimeSeconds = Math.max(
    60,
    Math.round(qty * perUnitSeconds * batchEfficiency + 50)
  );

  const pricing = calculateLiveFirestorePricing({
    materialId,
    totalFilamentGrams,
    estimatedPrintTimeSeconds,
    quantity: qty,
    pricingConfig,
  });

  const uploadId = existingUploadId || generateUniqueId('client-upload');
  const jobId = generateUniqueId('client-job');
  const selectedOrient = {
    preset: orientationPreset || 'recommended',
    label: 'Recommended Flat Base',
    dimensions: {
      xMm: scaledLenMm,
      yMm: scaledWidMm,
      zMm: scaledHgtMm,
    },
    eulerDeg: [0, 0, 0],
    rotationMatrix: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    reasonSummary:
      parsed?.orientationSummary || 'Auto-oriented flat on print bed for bed adhesion',
    printable: layout.printable,
    fitsBuildVolume: layout.printable,
    issues: layout.issues,
  };

  const analysis = {
    uploadId,
    originalFileFormat: parsed?.fileExtension || 'stl',
    parseMethod: parsed?.parseMethod || 'Browser Mesh Parser',
    volumeCm3: Math.round(scaledVolumeCm3 * 10) / 10,
    originalDimensions: {
      xMm: Math.round(baseDims.lengthMm * unitMul * 10) / 10,
      yMm: Math.round(baseDims.widthMm * unitMul * 10) / 10,
      zMm: Math.round(baseDims.heightMm * unitMul * 10) / 10,
    },
    unitInference: {
      needsConfirmation: false,
      likelyUnit: unitMul === 25.4 ? 'inch' : 'mm',
      confidence: 'high',
    },
    orientation: {
      selectedPreset: selectedOrient.preset,
      selected: selectedOrient,
      presets: [selectedOrient],
    },
  };

  const quotationToken =
    layout.printable && pricing.pricingAvailable
      ? {
          mode: 'client',
          source: 'firestore/config/pricing',
          issuedAtMs: Date.now(),
        }
      : null;

  const sliceResult = {
    uploadId,
    jobId,
    printable: layout.printable,
    originalFileFormat: parsed?.fileExtension || 'stl',
    printer: {
      name: ENDER3_V3_SE_SPEC.model,
      bedXMm: ENDER3_V3_SE_SPEC.bedXMm,
      bedYMm: ENDER3_V3_SE_SPEC.bedYMm,
      bedZMm: ENDER3_V3_SE_SPEC.bedZMm,
    },
    geometry: {
      volumeCm3: analysis.volumeCm3,
      originalDimensions: analysis.originalDimensions,
      parseMethod: analysis.parseMethod,
    },
    appliedConfig: {
      supportsEnabled,
    },
    orientation: analysis.orientation,
    slicing: {
      estimatedPrintTimeSeconds,
      estimatedPrintTimeLabel: formatDurationHms(estimatedPrintTimeSeconds),
      totalFilamentGrams,
      perUnitFilamentGrams,
      supportWeightGrams,
      filamentLengthMeters,
      totalLayerCount,
      requiredPlates: layout.requiredPlates,
      partsPerPlate: layout.partsPerPlate,
      gcodeRelativePath: '',
      gcodeSha256: '',
      profileVersions: {
        mode: 'browser-estimate',
        printer: ENDER3_V3_SE_SPEC.model,
      },
    },
    pricing,
    safety: {
      canPrint: layout.printable,
      requiresManualReview: !layout.printable,
      fatalBlockers: layout.printable
        ? []
        : layout.issues.map((detail, idx) => ({
            code: `BUILD_VOLUME_${idx + 1}`,
            title: 'Build Volume Exceeded',
            detail,
          })),
    },
    quotationToken,
  };

  return { analysis, sliceResult };
}
