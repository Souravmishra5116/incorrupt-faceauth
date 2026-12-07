export type FacePositionState =
  | 'centered'
  | 'too_far'
  | 'too_close'
  | 'too_high'
  | 'too_low'
  | 'too_left'
  | 'too_right'
  | 'no_face';

export interface FaceQualityInput {
  faceCount: number;
  luminance: number; // 0.0 - 1.0
  brightness?: number; // 0.0 - 1.0 alias
  sharpness: number; // 0.0 - 1.0
  blurScore?: number; // 0.0 - 1.0 (higher = blurrier)
  faceAreaRatio: number; // 0.0 - 1.0
  facePosition?: FacePositionState;
  occluded?: boolean;
  eyeOcclusionScore?: number; // 0.0 - 1.0 (higher = more occluded)
  mouthOcclusionScore?: number; // 0.0 - 1.0
}

export interface LivenessSignalsInput {
  blinkDetected: boolean;
  eyeOpenLeft: number; // 0.0 - 1.0
  eyeOpenRight: number; // 0.0 - 1.0
  smileScore: number; // 0.0 - 1.0
  headYawDeg: number;
  headPitchDeg: number;
  headRollDeg?: number;
  challengesCompleted: string[];
  requiredChallenges?: string[];
  frameCount: number;
  landmarkVariance: number; // micro-motion across captured frames
  textureVariance: number; // local gradient/specular richness (0.0 - 1.0)
  moireFlickerScore: number; // 0.0 - 1.0 (higher = suspected screen replay)
  boundaryContrast?: number; // 0.0 - 1.0 face-to-background boundary edge sharpness
  motionCorrelation: number; // 0.0 - 1.0 (head vs depth parallax consistency)
}

export interface QualityAssessmentResult {
  passed: boolean;
  qualityScore: number;
  errorCode: string;
  reasons: string[];
}

export interface LivenessEvaluationResult {
  passed: boolean;
  spoofRiskScore: number;
  errorCode: string;
  reasons: string[];
  limitationsNote: string;
  checks: {
    staticPhotoRisk: number;
    screenReplayRisk: number;
    videoReplayRisk: number;
    activeChallengesPassed: boolean;
    temporalMotionScore: number;
  };
}

export function normalizeEmbedding(raw: unknown): number[] {
  if (!Array.isArray(raw) || raw.length < 32 || raw.length > 512) {
    throw new Error('INVALID_EMBEDDING_VECTOR');
  }
  const vec: number[] = [];
  let sumSq = 0;
  for (const val of raw) {
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new Error('INVALID_EMBEDDING_VALUE');
    }
    vec.push(val);
    sumSq += val * val;
  }
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-6) {
    throw new Error('ZERO_NORM_EMBEDDING');
  }
  return vec.map((v) => v / norm);
}

export function rawCosineRange(vecA: number[], vecB: number[], start = 0, end?: number): number {
  const limit = Math.min(vecA.length, vecB.length, end ?? Math.min(vecA.length, vecB.length));
  if (limit <= start) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = start; i < limit; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom < 1e-8) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  const len = Math.min(vecA.length, vecB.length);
  if (len === 0) return 0;
  if (vecA.length === vecB.length) {
    return rawCosineRange(vecA, vecB, 0, vecA.length);
  }
  // Graceful cross-version comparison (e.g., 512-dim vs legacy 256-dim or 128-dim)
  // For 512-dim, indices [128..255] hold geometry and [256..383] hold HOG, whereas legacy 256-dim holds [0..127] geom + [128..255] HOG
  if ((vecA.length === 512 && vecB.length === 256) || (vecA.length === 256 && vecB.length === 512)) {
    const v512 = vecA.length === 512 ? vecA : vecB;
    const v256 = vecA.length === 256 ? vecA : vecB;
    const geomSim = rawCosineRange(v512.slice(128, 256), v256.slice(0, 128));
    const hogSim = rawCosineRange(v512.slice(256, 384), v256.slice(128, 256));
    return Number((geomSim * 0.45 + hogSim * 0.55).toFixed(4));
  }
  return rawCosineRange(vecA, vecB, 0, Math.min(128, len));
}

export interface BiometricMatchBreakdown {
  verified: boolean;
  similarityScore: number;
  threshold: number;
  mode: 'neural_hybrid_512' | 'legacy_hybrid_256' | 'legacy_128';
  subspaces: {
    neuralIdentityScore: number | null;
    geometryScore: number | null;
    appearanceHogScore: number | null;
    textureLbpScore: number | null;
  };
  rejectionReason: string;
}

/**
 * Evaluates 1:1 biometric similarity across full vector + subspace agreement checks.
 * For 512-dim neural+hybrid vectors ([0..127] ResNet-34 neural descriptor, [128..255] roll-aligned 3D geometry,
 * [256..383] 64x64 Tan-Triggs HOG, [384..511] Uniform LBP), verifies both combined score and neural/appearance integrity
 * so similar jawline/pose geometry alone cannot bypass identity checks.
 */
export interface BiometricMatchOptions {
  requireNeuralDescriptor?: boolean;
  disallowNeuralFallback?: boolean;
}

export function evaluateBiometricMatch(
  probeVec: number[],
  enrolledVec: number[],
  threshold: number,
  options?: BiometricMatchOptions
): BiometricMatchBreakdown {
  if (probeVec.length === 512 && enrolledVec.length === 512) {
    const neuralSliceProbe = probeVec.slice(0, 128);
    const neuralSliceEnrolled = enrolledVec.slice(0, 128);
    const hasNeuralProbe = neuralSliceProbe.some((v) => Math.abs(v) > 1e-6);
    const hasNeuralEnrolled = neuralSliceEnrolled.some((v) => Math.abs(v) > 1e-6);

    if (options?.requireNeuralDescriptor && (!hasNeuralProbe || !hasNeuralEnrolled)) {
      return {
        verified: false,
        similarityScore: 0,
        threshold,
        mode: 'neural_hybrid_512',
        subspaces: {
          neuralIdentityScore: null,
          geometryScore: null,
          appearanceHogScore: null,
          textureLbpScore: null,
        },
        rejectionReason: 'ResNet-34 neural descriptor is required on both probe and enrolled templates.',
      };
    }

    if (options?.disallowNeuralFallback && hasNeuralEnrolled && !hasNeuralProbe) {
      return {
        verified: false,
        similarityScore: 0,
        threshold,
        mode: 'neural_hybrid_512',
        subspaces: {
          neuralIdentityScore: null,
          geometryScore: null,
          appearanceHogScore: null,
          textureLbpScore: null,
        },
        rejectionReason: 'Probe missing neural identity subspace; fallback comparison disallowed.',
      };
    }

    const neuralScore =
      hasNeuralProbe && hasNeuralEnrolled
        ? Number(rawCosineRange(neuralSliceProbe, neuralSliceEnrolled).toFixed(4))
        : null;
    const geomScore = Number(rawCosineRange(probeVec, enrolledVec, 128, 256).toFixed(4));
    const hogScore = Number(rawCosineRange(probeVec, enrolledVec, 256, 384).toFixed(4));
    const lbpScore = Number(rawCosineRange(probeVec, enrolledVec, 384, 512).toFixed(4));

    const overallScore =
      neuralScore !== null
        ? Number((neuralScore * 0.72 + geomScore * 0.1 + hogScore * 0.1 + lbpScore * 0.08).toFixed(4))
        : Number((geomScore * 0.3 + hogScore * 0.42 + lbpScore * 0.28).toFixed(4));

    const scoreFloor = Math.max(0.55, threshold - 0.06);
    let verified = overallScore >= threshold;
    let rejectionReason = '';

    if (!verified) {
      rejectionReason = `Similarity ${(overallScore * 100).toFixed(1)}% below threshold ${(threshold * 100).toFixed(0)}%.`;
    } else if (neuralScore !== null && neuralScore < Math.max(0.68, threshold - 0.03)) {
      verified = false;
      rejectionReason = `Neural identity subspace ${(neuralScore * 100).toFixed(1)}% below required identity floor.`;
    } else if (hogScore < scoreFloor * 0.88 && lbpScore < scoreFloor * 0.88) {
      verified = false;
      rejectionReason = `Facial appearance & texture subspaces disagreed with geometric pose.`;
    }

    return {
      verified,
      similarityScore: overallScore,
      threshold,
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

  if (options?.requireNeuralDescriptor) {
    return {
      verified: false,
      similarityScore: 0,
      threshold,
      mode: probeVec.length === 256 && enrolledVec.length === 256 ? 'legacy_hybrid_256' : 'legacy_128',
      subspaces: {
        neuralIdentityScore: null,
        geometryScore: null,
        appearanceHogScore: null,
        textureLbpScore: null,
      },
      rejectionReason: '512-dim ResNet-34 neural hybrid vector is required.',
    };
  }

  const score = Number(cosineSimilarity(probeVec, enrolledVec).toFixed(4));
  const verified = score >= threshold;
  return {
    verified,
    similarityScore: score,
    threshold,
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

export interface DuplicateCandidateRecord {
  templateId: number;
  companyId: number;
  appId: number;
  externalUserId: string;
  embedding: number[];
}

export interface DuplicateCandidateMatch {
  templateId: number;
  companyId: number;
  appId: number;
  externalUserId: string;
  similarityScore: number;
}

export function findDuplicateFaceCandidates(
  probeVec: number[],
  candidates: DuplicateCandidateRecord[],
  threshold: number
): DuplicateCandidateMatch | null {
  let bestMatch: DuplicateCandidateMatch | null = null;
  for (const candidate of candidates) {
    const matchRes = evaluateBiometricMatch(probeVec, candidate.embedding, threshold, {
      disallowNeuralFallback: true,
    });
    const score = matchRes.similarityScore;
    if (matchRes.verified && (!bestMatch || score > bestMatch.similarityScore)) {
      bestMatch = {
        templateId: candidate.templateId,
        companyId: candidate.companyId,
        appId: candidate.appId,
        externalUserId: candidate.externalUserId,
        similarityScore: score,
      };
    }
  }
  return bestMatch;
}

export function assessFaceQuality(input: FaceQualityInput): QualityAssessmentResult {
  const reasons: string[] = [];
  let errorCode = '';

  if (input.faceCount === 0) {
    return {
      passed: false,
      qualityScore: 0,
      errorCode: 'NO_FACE_DETECTED',
      reasons: ['No human face detected in frame.'],
    };
  }
  if (input.faceCount > 1) {
    return {
      passed: false,
      qualityScore: 0.15,
      errorCode: 'MULTI_FACE_DETECTED',
      reasons: [`Detected ${input.faceCount} faces; exactly 1 face is required.`],
    };
  }

  const lum = input.brightness ?? input.luminance;
  const sharp = input.blurScore !== undefined ? Math.max(0, 1 - input.blurScore) : input.sharpness;

  if (lum < 0.2) {
    errorCode = errorCode || 'LOW_LIGHT';
    reasons.push('Ambient illumination is too low for reliable facial embedding extraction.');
  }
  if (sharp < 0.28) {
    errorCode = errorCode || 'POOR_CAMERA_QUALITY';
    reasons.push('Camera frame sharpness is below threshold (motion blur or out of focus).');
  }
  if (input.faceAreaRatio < 0.08) {
    errorCode = errorCode || 'FACE_TOO_SMALL';
    reasons.push('Subject is too far from camera sensor.');
  }
  if (input.faceAreaRatio > 0.72) {
    errorCode = errorCode || 'FACE_TOO_CLOSE';
    reasons.push('Subject is too close to the camera frame.');
  }
  if (input.facePosition && input.facePosition !== 'centered' && input.facePosition !== 'no_face') {
    const posMsg: Record<string, string> = {
      too_far: 'Move slightly closer to the camera.',
      too_close: 'Move slightly further from the camera.',
      too_high: 'Move your face slightly downward inside the oval guide.',
      too_low: 'Move your face slightly upward inside the oval guide.',
      too_left: 'Center your face horizontally inside the guide.',
      too_right: 'Center your face horizontally inside the guide.',
    };
    if (posMsg[input.facePosition]) {
      errorCode = errorCode || 'FACE_MISALIGNED';
      reasons.push(posMsg[input.facePosition]);
    }
  }
  if (
    input.occluded ||
    (input.eyeOcclusionScore !== undefined && input.eyeOcclusionScore > 0.55) ||
    (input.mouthOcclusionScore !== undefined && input.mouthOcclusionScore > 0.65)
  ) {
    errorCode = errorCode || 'FACE_OCCLUDED';
    reasons.push('Facial landmarks occluded by eyewear, mask, or obstruction.');
  }

  const qualityScore = Number(
    Math.max(
      0,
      Math.min(
        1,
        lum * 0.25 +
          sharp * 0.35 +
          Math.min(1, input.faceAreaRatio / 0.32) * 0.25 +
          (input.occluded ? 0 : 0.15)
      )
    ).toFixed(4)
  );

  return {
    passed: reasons.length === 0,
    qualityScore,
    errorCode,
    reasons,
  };
}

function isChallengeSatisfied(reqChallenge: string, completedSet: Set<string>): boolean {
  if (completedSet.has(reqChallenge)) return true;
  if (reqChallenge === 'head_turn') {
    return completedSet.has('turn_left') || completedSet.has('turn_right');
  }
  if (reqChallenge === 'turn_left' || reqChallenge === 'turn_right') {
    return completedSet.has('head_turn') && completedSet.has(reqChallenge);
  }
  return false;
}

export function evaluateLayeredLiveness(
  mode: string,
  signals: LivenessSignalsInput
): LivenessEvaluationResult {
  const reasons: string[] = [];
  let errorCode = '';
  let spoofRisk = 0;

  // Layer 1: Temporal micro-motion & static photo spoof check
  let staticPhotoRisk = 0;
  if (signals.frameCount < 3 || signals.landmarkVariance < 0.00035) {
    staticPhotoRisk += 0.48;
    errorCode = errorCode || 'PHOTO_SPOOF_SUSPECTED';
    reasons.push('Insufficient temporal micro-motion across frames (static photograph risk).');
  }

  // Layer 2: Passive texture, boundary contrast & screen moire/replay check
  if (signals.textureVariance < 0.16) {
    staticPhotoRisk += 0.24;
    errorCode = errorCode || 'PHOTO_SPOOF_SUSPECTED';
    reasons.push('Low skin micro-texture variance indicates printed or flattened media.');
  }

  let screenReplayRisk = 0;
  if (signals.moireFlickerScore > 0.62) {
    screenReplayRisk += 0.44;
    errorCode = errorCode || 'SCREEN_REPLAY_SUSPECTED';
    reasons.push('High display moire / refresh-band artifact score (screen replay risk).');
  }
  if (signals.boundaryContrast !== undefined && signals.boundaryContrast > 0.88 && signals.moireFlickerScore > 0.45) {
    screenReplayRisk += 0.18;
  }

  let videoReplayRisk = 0;
  if (signals.motionCorrelation < 0.25) {
    videoReplayRisk += 0.32;
    errorCode = errorCode || 'VIDEO_REPLAY_SUSPECTED';
    reasons.push('Abnormal planar motion consistency across facial depth planes.');
  }

  spoofRisk = staticPhotoRisk + screenReplayRisk + videoReplayRisk;

  // Layer 3: Active challenge verification (never relied upon in isolation)
  let activeChallengesPassed = true;
  if (mode === 'active' || mode === 'layered') {
    const required =
      signals.requiredChallenges && signals.requiredChallenges.length > 0
        ? signals.requiredChallenges
        : ['blink', 'turn_left'];
    const completedSet = new Set(signals.challengesCompleted || []);
    const missing = required.filter((c) => !isChallengeSatisfied(c, completedSet));
    if (missing.length > 0) {
      activeChallengesPassed = false;
      spoofRisk += 0.36;
      errorCode = errorCode || 'ACTIVE_CHALLENGE_FAILED';
      reasons.push(`Uncompleted liveness challenge(s): ${missing.join(', ')}.`);
    }
  }

  const clampedRisk = Number(Math.max(0, Math.min(1, spoofRisk)).toFixed(4));
  const passed = reasons.length === 0 && clampedRisk < 0.45;

  return {
    passed,
    spoofRiskScore: clampedRisk,
    errorCode: passed ? '' : errorCode || 'LIVENESS_FAILED',
    reasons,
    limitationsNote:
      'Layered anti-spoofing combines temporal landmark variance, texture/moire analysis, boundary contrast, and randomized active challenges. Standard RGB cameras cannot equal dedicated IR/ToF hardware against precision 3D silicone masks or virtual-camera video injection.',
    checks: {
      staticPhotoRisk: Number(Math.min(1, staticPhotoRisk).toFixed(3)),
      screenReplayRisk: Number(Math.min(1, screenReplayRisk).toFixed(3)),
      videoReplayRisk: Number(Math.min(1, videoReplayRisk).toFixed(3)),
      activeChallengesPassed,
      temporalMotionScore: Number(Math.min(1, signals.landmarkVariance * 120).toFixed(3)),
    },
  };
}
