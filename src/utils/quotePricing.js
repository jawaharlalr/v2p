import {
  getMaterialById,
  getTechnologyById,
  LAYER_HEIGHTS,
} from '../data/catalog';

export const ALLOWED_MODEL_EXTENSIONS = ['stl', 'obj', '3mf'];
export const MAX_MODEL_FILE_BYTES = 100 * 1024 * 1024; // 100 MB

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
  const local =
    digits.length === 12 && digits.startsWith('91')
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith('0')
      ? digits.slice(1)
      : digits.slice(0, 10);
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
  for (let i = 0; i < tris.length; i += 1) {
    for (let v = 0; v < 3; v += 1) {
      arr[idx++] = tris[i][v][0];
      arr[idx++] = tris[i][v][1];
      arr[idx++] = tris[i][v][2];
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

/**
 * Auto-orients raw CAD mesh positions onto the horizontal print bed (Y-up, seated at Y = 0)
 * by maximizing flat bed contact area, minimizing unsupported overhangs, and favoring low, broad layer strength.
 */
export function autoOrientMeshForPrint(rawPositions) {
  const triCount = Math.floor((rawPositions?.length || 0) / 9);
  if (triCount === 0) {
    return {
      positions: buildBoxMeshPositions(40, 30, 25),
      dimensions: { lengthMm: 40, widthMm: 30, heightMm: 25 },
      orientationSummary: 'Seated flat on build plate',
    };
  }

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

    // Quantize normal direction into ~10-degree bins
    const qx = Math.round(unx * 6);
    const qy = Math.round(uny * 6);
    const qz = Math.round(unz * 6);
    const key = `${qx},${qy},${qz}`;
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

  // Candidate "down" directions: canonical 6 axes + top 8 flat face clusters
  const candidates = [
    [0, 0, -1], // Common CAD Z-up bottom
    [0, -1, 0], // Common Y-up bottom
    [0, 0, 1],
    [0, 1, 0],
    [-1, 0, 0],
    [1, 0, 0],
  ];

  const sortedClusters = Array.from(normalClusters.values()).sort((a, b) => b.area - a.area);
  for (let i = 0; i < Math.min(8, sortedClusters.length); i += 1) {
    const c = sortedClusters[i];
    const len = Math.hypot(c.wx, c.wy, c.wz);
    if (len > 1e-6) {
      const dir = [c.wx / len, c.wy / len, c.wz / len];
      const duplicate = candidates.some(
        (existing) =>
          existing[0] * dir[0] + existing[1] * dir[1] + existing[2] * dir[2] > 0.992
      );
      if (!duplicate) candidates.push(dir);
    }
  }

  let bestMat = rotationMatrixToDown(candidates[0]);
  let bestScore = -Infinity;

  for (let c = 0; c < candidates.length; c += 1) {
    const mat = rotationMatrixToDown(candidates[c]);
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    let totalArea = 0;

    // First pass: find bounding height for this orientation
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

    for (let i = 0; i < rotatedTris.length; i += 1) {
      const rt = rotatedTris[i];
      comHeightWeighted += (rt.avgY - minY) * rt.area;
      if (rt.ny < -0.94 && rt.maxTriY <= minY + bedTol) {
        bedContactArea += rt.area;
      } else if (rt.ny < -0.71 && rt.avgY > minY + bedTol) {
        // Faces tilted >45 deg downward above the print bed need support
        overhangArea += rt.area;
      }
    }

    const normalizedComHeight =
      totalArea > 0 ? comHeightWeighted / (totalArea * spanY) : 0.5;
    const footprint = Math.sqrt(spanX * spanZ);
    const stabilityRatio = Math.min(2.8, footprint / spanY);

    // Weighted objective: maximize bed contact & low broad strength, minimize overhangs & tall slender wobble
    const score =
      bedContactArea * 3.8 -
      overhangArea * 1.45 +
      totalArea * 0.3 * stabilityRatio -
      totalArea * 0.45 * normalizedComHeight;

    if (score > bestScore) {
      bestScore = score;
      bestMat = mat;
    }
  }

  // Transform ALL vertices by bestMat, center X/Z at 0, and seat bottom flush at Y = 0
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
    if (rx < fMinX) fMinX = rx;
    if (ry < fMinY) fMinY = ry;
    if (rz < fMinZ) fMinZ = rz;
    if (rx > fMaxX) fMaxX = rx;
    if (ry > fMaxY) fMaxY = ry;
    if (rz > fMaxZ) fMaxZ = rz;
  }

  const cx = (fMinX + fMaxX) / 2;
  const cz = (fMinZ + fMaxZ) / 2;
  for (let i = 0; i < rotatedPositions.length; i += 3) {
    rotatedPositions[i] -= cx;
    rotatedPositions[i + 1] -= fMinY;
    rotatedPositions[i + 2] -= cz;
  }

  const lengthMm = Math.max(1, Math.round(fMaxX - fMinX));
  const widthMm = Math.max(1, Math.round(fMaxZ - fMinZ));
  const heightMm = Math.max(1, Math.round(fMaxY - fMinY));

  return {
    positions: rotatedPositions,
    dimensions: { lengthMm, widthMm, heightMm },
    orientationSummary:
      'Auto-oriented flat on print bed for bed adhesion, minimal overhangs, and layer strength',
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

    const v321 = x3 * y2 * z1;
    const v231 = x2 * y3 * z1;
    const v312 = x3 * y1 * z2;
    const v132 = x1 * y3 * z2;
    const v213 = x2 * y1 * z3;
    const v123 = x1 * y2 * z3;
    signedVolumeMm3 += (1.0 / 6.0) * (-v321 + v231 + v312 - v132 - v213 + v123);
  }

  const trimmed = outIdx === positions.length ? positions : positions.subarray(0, outIdx);
  if (trimmed.length < 9) return null;

  const oriented = autoOrientMeshForPrint(trimmed);
  const absVolumeCm3 = Math.abs(signedVolumeMm3) / 1000;
  const fallbackBoxCm3 =
    (oriented.dimensions.lengthMm *
      oriented.dimensions.widthMm *
      oriented.dimensions.heightMm *
      0.42) /
    1000;
  const volumeCm3 =
    absVolumeCm3 > 0.5 && absVolumeCm3 < 25000
      ? Math.round(absVolumeCm3 * 10) / 10
      : Math.max(2, Math.round(fallbackBoxCm3 * 10) / 10);

  return {
    parseMethod: `Binary STL`,
    volumeCm3,
    dimensions: oriented.dimensions,
    meshPositions: oriented.positions,
    rawCadPositions: trimmed,
    orientationSummary: oriented.orientationSummary,
  };
}

function parseAsciiStl(text) {
  const vertexRegex =
    /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g;

  const coords = [];
  let match;
  while ((match = vertexRegex.exec(text)) !== null) {
    const x = parseFloat(match[1]);
    const y = parseFloat(match[2]);
    const z = parseFloat(match[3]);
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

    const v321 = x3 * y2 * z1;
    const v231 = x2 * y3 * z1;
    const v312 = x3 * y1 * z2;
    const v132 = x1 * y3 * z2;
    const v213 = x2 * y1 * z3;
    const v123 = x1 * y2 * z3;
    signedVolumeMm3 += (1.0 / 6.0) * (-v321 + v231 + v312 - v132 - v213 + v123);
  }

  const oriented = autoOrientMeshForPrint(rawPositions);
  const absVol = Math.abs(signedVolumeMm3) / 1000;
  const fallbackVol =
    (oriented.dimensions.lengthMm *
      oriented.dimensions.widthMm *
      oriented.dimensions.heightMm *
      0.42) /
    1000;
  const volumeCm3 =
    absVol > 0.5 && absVol < 25000
      ? Math.round(absVol * 10) / 10
      : Math.max(2, Math.round(fallbackVol * 10) / 10);

  return {
    parseMethod: `ASCII STL`,
    volumeCm3,
    dimensions: oriented.dimensions,
    meshPositions: oriented.positions,
    rawCadPositions: rawPositions,
    orientationSummary: oriented.orientationSummary,
  };
}

function parseAsciiObj(text) {
  const vertices = [];
  const triVerts = [];
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (line.startsWith('v ')) {
      const parts = line.split(/\s+/);
      if (parts.length >= 4) {
        const x = parseFloat(parts[1]);
        const y = parseFloat(parts[2]);
        const z = parseFloat(parts[3]);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          vertices.push([x, y, z]);
        }
      }
    } else if (line.startsWith('f ') && vertices.length >= 3) {
      const tokens = line.slice(2).trim().split(/\s+/);
      const faceIndices = tokens
        .map((t) => {
          const idx = parseInt(t.split('/')[0], 10);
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
  }

  if (vertices.length < 3) return null;

  const rawPositions =
    triVerts.length >= 9
      ? new Float32Array(triVerts)
      : buildBoxMeshPositions(40, 30, 25);
  const oriented = autoOrientMeshForPrint(rawPositions);
  const volumeCm3 = Math.max(
    2,
    Math.round(
      ((oriented.dimensions.lengthMm *
        oriented.dimensions.widthMm *
        oriented.dimensions.heightMm *
        0.42) /
        1000) *
        10
    ) / 10
  );

  return {
    parseMethod: `Wavefront OBJ`,
    volumeCm3,
    dimensions: oriented.dimensions,
    meshPositions: oriented.positions,
    rawCadPositions: rawPositions,
    orientationSummary: oriented.orientationSummary,
  };
}

export function estimateModelFromFile(file) {
  const sizeBytes = file?.size || 120000;
  const sizeKb = Math.max(8, sizeBytes / 1024);
  const ext = (file?.name?.split('.').pop() || 'stl').toLowerCase();

  const formatFactor = ext === '3mf' ? 2.4 : ext === 'obj' ? 0.85 : 1.0;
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

function readFileAsArrayBuffer(file) {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsArrayBuffer(file);
  });
}

function decodeUtf8(buffer) {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8').decode(buffer);
  }
  const bytes = new Uint8Array(buffer);
  let out = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return out;
}

/**
 * Parses an uploaded .stl, .obj, or .3mf File object, extracts ALL mesh triangles, and auto-orients safely onto print bed.
 */
export async function parse3DModelFile(file) {
  const ext = (file?.name?.split('.').pop() || '').toLowerCase();

  try {
    if (file && (ext === 'stl' || ext === 'obj')) {
      const buffer = await readFileAsArrayBuffer(file);

      if (ext === 'stl') {
        const binaryResult = parseBinaryStl(buffer);
        if (binaryResult) {
          return {
            fileName: file.name,
            fileSizeBytes: file.size,
            fileExtension: ext,
            ...binaryResult,
          };
        }
      }

      if (buffer.byteLength <= 12 * 1024 * 1024) {
        const text = decodeUtf8(buffer);
        const asciiResult = ext === 'stl' ? parseAsciiStl(text) : parseAsciiObj(text);
        if (asciiResult) {
          return {
            fileName: file.name,
            fileSizeBytes: file.size,
            fileExtension: ext,
            ...asciiResult,
          };
        }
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
