export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

// 38 canonical anatomical MediaPipe 478 landmarks covering eyes, brows, nose bridge/tip, mouth, cheekbones, jawline
export const MEDIAPIPE_CANONICAL_INDICES = [
  1, 4, 5, 6, 10, 33, 61, 67, 70, 78, 84, 91, 95, 105, 107, 133, 145, 152, 159, 172, 195,
  234, 263, 291, 297, 300, 308, 314, 321, 324, 334, 336, 362, 374, 386, 397, 454, 168,
];

function dist3(a: LandmarkPoint, b: LandmarkPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z || 0) - (b.z || 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function l2Normalize(vec: number[]): number[] {
  const norm = Math.max(1e-6, Math.sqrt(vec.reduce((s, v) => s + v * v, 0)));
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

/**
 * Extracts a roll-aligned, similarity-normalized 128-dim 3D anatomical landmark + anthropometric ratio vector.
 */
export function extractAligned128Geometry(
  landmarks: LandmarkPoint[],
  indices = MEDIAPIPE_CANONICAL_INDICES,
  anchorIndices = {
    nose: 1,
    leftEyeOuter: 33,
    rightEyeOuter: 263,
    chin: 152,
    forehead: 10,
    leftMouth: 61,
    rightMouth: 291,
    leftCheek: 234,
    rightCheek: 454,
    noseBridge: 168,
  }
): number[] {
  const nose = landmarks[anchorIndices.nose] || landmarks[0];
  const leftEye = landmarks[anchorIndices.leftEyeOuter] || landmarks[0];
  const rightEye = landmarks[anchorIndices.rightEyeOuter] || landmarks[0];
  const chin = landmarks[anchorIndices.chin] || landmarks[0];
  const forehead = landmarks[anchorIndices.forehead] || landmarks[0];
  const leftMouth = landmarks[anchorIndices.leftMouth] || landmarks[0];
  const rightMouth = landmarks[anchorIndices.rightMouth] || landmarks[0];
  const leftCheek = landmarks[anchorIndices.leftCheek] || leftEye;
  const rightCheek = landmarks[anchorIndices.rightCheek] || rightEye;
  const noseBridge = landmarks[anchorIndices.noseBridge] || nose;

  const dxEye = rightEye.x - leftEye.x;
  const dyEye = rightEye.y - leftEye.y;
  const interOcular2D = Math.max(1e-4, Math.sqrt(dxEye * dxEye + dyEye * dyEye));
  const ux = dxEye / interOcular2D;
  const uy = dyEye / interOcular2D;
  const vx = -uy;
  const vy = ux;
  const interOcular3D = Math.max(1e-4, dist3(leftEye, rightEye));

  const vec: number[] = [];
  for (const idx of indices) {
    const lm = landmarks[idx] || nose;
    const rx = lm.x - nose.x;
    const ry = lm.y - nose.y;
    const rz = (lm.z || 0) - (nose.z || 0);
    // Project into roll-aligned eye coordinate frame
    vec.push((rx * ux + ry * uy) / interOcular2D);
    vec.push((rx * vx + ry * vy) / interOcular2D);
    vec.push(rz / interOcular3D);
  }

  // Anthropometric proportion invariants
  const faceHeight = dist3(forehead, chin) / interOcular3D;
  const mouthWidth = dist3(leftMouth, rightMouth) / interOcular3D;
  const jawWidth = dist3(leftCheek, rightCheek) / interOcular3D;
  const noseLength = dist3(noseBridge, nose) / interOcular3D;
  const noseToChin = dist3(nose, chin) / interOcular3D;
  const mouthCenter: LandmarkPoint = {
    x: (leftMouth.x + rightMouth.x) * 0.5,
    y: (leftMouth.y + rightMouth.y) * 0.5,
    z: ((leftMouth.z || 0) + (rightMouth.z || 0)) * 0.5,
  };
  const philtrum = dist3(nose, mouthCenter) / interOcular3D;
  const chinToMouth = dist3(mouthCenter, chin) / interOcular3D;
  const leftEyeToMouth = dist3(leftEye, leftMouth) / interOcular3D;
  const rightEyeToMouth = dist3(rightEye, rightMouth) / interOcular3D;
  const eyeMouthSym = Math.abs(leftEyeToMouth - rightEyeToMouth);

  vec.push(
    faceHeight,
    mouthWidth,
    jawWidth,
    noseLength,
    noseToChin,
    philtrum,
    chinToMouth,
    leftEyeToMouth,
    rightEyeToMouth,
    eyeMouthSym
  );

  while (vec.length < 128) vec.push(0);
  return l2Normalize(vec.slice(0, 128));
}

function bilinearSample(grays: Float32Array, w: number, h: number, x: number, y: number): number {
  const cx = Math.max(0, Math.min(w - 1.001, x));
  const cy = Math.max(0, Math.min(h - 1.001, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;

  const v00 = grays[y0 * w + x0];
  const v10 = grays[y0 * w + x1];
  const v01 = grays[y1 * w + x0];
  const v11 = grays[y1 * w + x1];
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
}

function gaussianBlur2D(src: Float32Array, size: number, sigma: number): Float32Array {
  const radius = Math.max(1, Math.ceil(sigma * 2));
  const kernel = new Float32Array(radius * 2 + 1);
  let kSum = 0;
  for (let i = -radius; i <= radius; i++) {
    const val = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + radius] = val;
    kSum += val;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

  const tmp = new Float32Array(size * size);
  const out = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const sx = Math.max(0, Math.min(size - 1, x + k));
        acc += src[y * size + sx] * kernel[k + radius];
      }
      tmp[y * size + x] = acc;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const sy = Math.max(0, Math.min(size - 1, y + k));
        acc += tmp[sy * size + x] * kernel[k + radius];
      }
      out[y * size + x] = acc;
    }
  }
  return out;
}

/**
 * Extracts a 64x64 eye-aligned bilinear face ROI with Tan-Triggs illumination normalization
 * (gamma correction -> Difference of Gaussians bandpass -> robust contrast equalization).
 */
export function extractTanTriggs64Roi(
  leftEye: LandmarkPoint,
  rightEye: LandmarkPoint,
  grays: Float32Array,
  frameW: number,
  frameH: number
): Float32Array {
  const cx = (leftEye.x + rightEye.x) * 0.5 * frameW;
  const cy = (leftEye.y + rightEye.y) * 0.5 * frameH;
  const dx = (rightEye.x - leftEye.x) * frameW;
  const dy = (rightEye.y - leftEye.y) * frameH;
  const eyeDist = Math.max(6, Math.sqrt(dx * dx + dy * dy));
  const angle = Math.atan2(dy, dx);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  const grid = 64;
  const roiSize = eyeDist * 2.15;
  const step = roiSize / grid;
  const patch = new Float32Array(grid * grid);

  for (let py = 0; py < grid; py++) {
    const oy = (py - grid * 0.34) * step;
    for (let px = 0; px < grid; px++) {
      const ox = (px - grid * 0.5) * step;
      const sx = cx + ox * cosA - oy * sinA;
      const sy = cy + ox * sinA + oy * cosA;
      const g = Math.max(0, Math.min(1, bilinearSample(grays, frameW, frameH, sx, sy)));
      // Step 1: Gamma correction (0.2)
      patch[py * grid + px] = Math.pow(g + 1e-4, 0.2);
    }
  }

  // Step 2: Difference of Gaussians bandpass filter (sigma1=1.0, sigma2=2.0)
  const g1 = gaussianBlur2D(patch, grid, 1.0);
  const g2 = gaussianBlur2D(patch, grid, 2.0);
  const dog = new Float32Array(grid * grid);
  let meanPow = 0;
  for (let i = 0; i < dog.length; i++) {
    dog[i] = g1[i] - g2[i];
    meanPow += Math.pow(Math.abs(dog[i]), 0.1);
  }
  const scale1 = Math.pow(Math.max(1e-6, meanPow / dog.length), 10);

  // Step 3: Robust contrast equalization + tanh compression
  let meanTruncPow = 0;
  for (let i = 0; i < dog.length; i++) {
    dog[i] /= scale1;
    const clipped = Math.min(10, Math.abs(dog[i]));
    meanTruncPow += Math.pow(clipped, 0.1);
  }
  const scale2 = Math.pow(Math.max(1e-6, meanTruncPow / dog.length), 10);
  for (let i = 0; i < dog.length; i++) {
    dog[i] = 10 * Math.tanh(dog[i] / (scale2 * 10));
  }
  return dog;
}

/**
 * 128-dim Multi-Scale L2-Hys Histogram of Oriented Gradients on 64x64 Tan-Triggs ROI (4x4 spatial grid x 8 bins).
 */
export function extractMultiScaleHog128(patch64: Float32Array): number[] {
  const grid = 64;
  const hog = new Array<number>(128).fill(0);
  const cellSize = grid / 4; // 16x16 per cell

  for (let y = 1; y < grid - 1; y++) {
    const cyCell = Math.min(3, Math.floor(y / cellSize));
    for (let x = 1; x < grid - 1; x++) {
      const cxCell = Math.min(3, Math.floor(x / cellSize));
      const gx = patch64[y * grid + (x + 1)] - patch64[y * grid + (x - 1)];
      const gy = patch64[(y + 1) * grid + x] - patch64[(y - 1) * grid + x];
      const mag = Math.sqrt(gx * gx + gy * gy);
      let theta = Math.atan2(gy, gx);
      if (theta < 0) theta += Math.PI;
      const binF = (theta / Math.PI) * 8;
      const b0 = Math.floor(binF) % 8;
      const b1 = (b0 + 1) % 8;
      const w1 = binF - Math.floor(binF);
      const w0 = 1 - w1;
      const base = (cyCell * 4 + cxCell) * 8;
      hog[base + b0] += mag * w0;
      hog[base + b1] += mag * w1;
    }
  }

  // L2-Hys normalization (clamp at 0.2 then re-normalize)
  const norm1 = Math.max(1e-6, Math.sqrt(hog.reduce((s, v) => s + v * v, 0)));
  const clipped = hog.map((v) => Math.min(0.2, v / norm1));
  return l2Normalize(clipped);
}

/**
 * 128-dim Uniform Local Binary Pattern texture descriptor on 64x64 Tan-Triggs ROI (4x4 spatial blocks x 8 texture buckets).
 */
export function extractUniformLbp128(patch64: Float32Array): number[] {
  const grid = 64;
  const lbp = new Array<number>(128).fill(0);
  const cellSize = grid / 4;
  const offsets: Array<[number, number]> = [
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
  ];

  for (let y = 1; y < grid - 1; y++) {
    const cyCell = Math.min(3, Math.floor(y / cellSize));
    for (let x = 1; x < grid - 1; x++) {
      const cxCell = Math.min(3, Math.floor(x / cellSize));
      const center = patch64[y * grid + x];
      const bits: number[] = [];
      let ones = 0;
      for (const [ox, oy] of offsets) {
        const b = patch64[(y + oy) * grid + (x + ox)] >= center ? 1 : 0;
        bits.push(b);
        ones += b;
      }
      let transitions = 0;
      for (let k = 0; k < 8; k++) {
        if (bits[k] !== bits[(k + 1) % 8]) transitions++;
      }
      // Map uniform (<= 2 transitions) to orientation/corner/spot bucket 0..6, non-uniform to bucket 7
      let bucket = 7;
      if (transitions <= 2) {
        if (ones === 0 || ones === 8) bucket = 0;
        else if (ones <= 2) bucket = 1;
        else if (ones === 3) bucket = 2;
        else if (ones === 4) {
          // distinguish horizontal/vertical/diagonal edge orientation
          const hDiff = Math.abs(bits[1] - bits[5]);
          bucket = hDiff > 0 ? 3 : 4;
        } else if (ones === 5) bucket = 5;
        else bucket = 6;
      }
      lbp[(cyCell * 4 + cxCell) * 8 + bucket] += 1;
    }
  }

  return l2Normalize(lbp);
}

/**
 * Legacy 256-dim fallback extractor (retained for backward comparison).
 */
export function extractLegacy256Embedding(
  landmarks: LandmarkPoint[],
  grays: Float32Array,
  frameW: number,
  frameH: number
): number[] {
  const nose = landmarks[1];
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  const chin = landmarks[152];
  const forehead = landmarks[10];
  const leftMouth = landmarks[61];
  const rightMouth = landmarks[291];
  const interOcular = Math.max(1e-4, dist3(leftEye, rightEye));

  const geomRaw: number[] = [];
  const legacyIndices = [
    1, 4, 5, 6, 10, 33, 61, 67, 70, 78, 84, 91, 95, 105, 107, 133, 145, 152, 159, 172, 195,
    234, 263, 291, 297, 300, 308, 314, 321, 324, 334, 336, 362, 374, 386, 397, 454, 13, 14,
    168, 197, 200,
  ];
  for (const idx of legacyIndices) {
    const lm = landmarks[idx];
    geomRaw.push((lm.x - nose.x) / interOcular);
    geomRaw.push((lm.y - nose.y) / interOcular);
    geomRaw.push(((lm.z || 0) - (nose.z || 0)) / interOcular);
  }
  geomRaw.push(dist3(leftMouth, rightMouth) / interOcular);
  geomRaw.push(dist3(forehead, chin) / interOcular);
  const geom = l2Normalize(geomRaw);

  const patch = extractTanTriggs64Roi(leftEye, rightEye, grays, frameW, frameH);
  const hog = extractMultiScaleHog128(patch);
  return l2Normalize([...geom.map((v) => v * 0.45), ...hog.map((v) => v * 0.55)]);
}

/**
 * Produces a 512-dim L2-normalized biometric embedding combining:
 *   [0..127]   ResNet-34 deep neural descriptor (or zeros when neural net is not loaded)
 *   [128..255] Roll-aligned 3D anatomical landmark + anthropometric ratio vector
 *   [256..383] 64x64 Tan-Triggs illumination-normalized Multi-Scale HOG
 *   [384..511] 64x64 Uniform Local Binary Pattern facial texture histogram
 */
export function assemble512BiometricEmbedding(
  neural128: number[] | null,
  geom128: number[],
  hog128: number[],
  lbp128: number[]
): number[] {
  const neuralNorm =
    neural128 && neural128.length === 128
      ? l2Normalize(neural128)
      : new Array<number>(128).fill(0);
  const hasNeural = neural128 && neural128.length === 128;

  const wN = hasNeural ? 0.72 : 0;
  const wG = hasNeural ? 0.1 : 0.3;
  const wH = hasNeural ? 0.1 : 0.42;
  const wL = hasNeural ? 0.08 : 0.28;

  const combined = [
    ...neuralNorm.map((v) => v * wN),
    ...geom128.map((v) => v * wG),
    ...hog128.map((v) => v * wH),
    ...lbp128.map((v) => v * wL),
  ];
  return l2Normalize(combined);
}

function sliceCosine(vecA: number[], vecB: number[], start: number, end: number): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = start; i < end; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom < 1e-8) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

export function localEvaluateBiometricMatch(
  probeVec: number[],
  enrolledVec: number[],
  threshold: number
): {
  verified: boolean;
  similarityScore: number;
  mode: 'neural_hybrid_512' | 'legacy_hybrid_256' | 'legacy_128';
  subspaces: {
    neuralIdentityScore: number | null;
    geometryScore: number | null;
    appearanceHogScore: number | null;
    textureLbpScore: number | null;
  };
  rejectionReason: string;
} {
  if (probeVec.length === 512 && enrolledVec.length === 512) {
    const hasNeural =
      probeVec.slice(0, 128).some((v) => Math.abs(v) > 1e-6) &&
      enrolledVec.slice(0, 128).some((v) => Math.abs(v) > 1e-6);
    const neuralScore = hasNeural ? Number(sliceCosine(probeVec, enrolledVec, 0, 128).toFixed(4)) : null;
    const geomScore = Number(sliceCosine(probeVec, enrolledVec, 128, 256).toFixed(4));
    const hogScore = Number(sliceCosine(probeVec, enrolledVec, 256, 384).toFixed(4));
    const lbpScore = Number(sliceCosine(probeVec, enrolledVec, 384, 512).toFixed(4));

    const overall =
      neuralScore !== null
        ? Number((neuralScore * 0.72 + geomScore * 0.1 + hogScore * 0.1 + lbpScore * 0.08).toFixed(4))
        : Number((geomScore * 0.3 + hogScore * 0.42 + lbpScore * 0.28).toFixed(4));

    const scoreFloor = Math.max(0.55, threshold - 0.06);
    let verified = overall >= threshold;
    let rejectionReason = '';

    if (!verified) {
      rejectionReason = `Similarity ${(overall * 100).toFixed(1)}% below threshold ${(threshold * 100).toFixed(0)}%.`;
    } else if (neuralScore !== null && neuralScore < Math.max(0.68, threshold - 0.03)) {
      verified = false;
      rejectionReason = `Neural identity subspace ${(neuralScore * 100).toFixed(1)}% below required identity floor.`;
    } else if (hogScore < scoreFloor * 0.88 && lbpScore < scoreFloor * 0.88) {
      verified = false;
      rejectionReason = 'Facial appearance & texture subspaces disagreed with geometric pose.';
    }

    return {
      verified,
      similarityScore: overall,
      mode: 'neural_hybrid_512',
      subspaces: {
        neuralIdentityScore: neuralScore,
        geometryScore: geomScore,
        appearanceHogScore: hogScore,
        textureLbpScore: lbpScore,
      },
      rejectionReason,
    };
  }

  const len = Math.min(probeVec.length, enrolledVec.length);
  const score = len > 0 ? Number(sliceCosine(probeVec, enrolledVec, 0, len).toFixed(4)) : 0;
  const verified = score >= threshold;
  return {
    verified,
    similarityScore: score,
    mode: probeVec.length === 256 && enrolledVec.length === 256 ? 'legacy_hybrid_256' : 'legacy_128',
    subspaces: {
      neuralIdentityScore: null,
      geometryScore: null,
      appearanceHogScore: null,
      textureLbpScore: null,
    },
    rejectionReason: verified
      ? ''
      : `Similarity ${(score * 100).toFixed(1)}% below threshold ${(threshold * 100).toFixed(0)}%.`,
  };
}
