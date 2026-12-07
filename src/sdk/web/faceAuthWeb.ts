import { FaceLandmarker, FilesetResolver, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import {
  assemble512BiometricEmbedding,
  extractAligned128Geometry,
  extractLegacy256Embedding,
  extractMultiScaleHog128,
  extractTanTriggs64Roi,
  extractUniformLbp128,
  localEvaluateBiometricMatch,
} from './biometricFeatures';

export type FacePositionState =
  | 'centered'
  | 'too_far'
  | 'too_close'
  | 'too_high'
  | 'too_low'
  | 'too_left'
  | 'too_right'
  | 'no_face';

export interface WebSdkConfig {
  apiBaseUrl: string;
  apiKey: string;
  licenseKey: string;
}

export interface FaceBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FrameAnalysis {
  faceCount: number;
  landmarks: NormalizedLandmark[] | null;
  bbox: FaceBoundingBox | null;
  facePosition: FacePositionState;
  embedding: number[] | null;
  luminance: number;
  brightness: number;
  sharpness: number;
  blurScore: number;
  faceAreaRatio: number;
  eyeOpenLeft: number;
  eyeOpenRight: number;
  smileScore: number;
  headYawDeg: number;
  headPitchDeg: number;
  headRollDeg: number;
  occluded: boolean;
  eyeOcclusionScore: number;
  mouthOcclusionScore: number;
  textureVariance: number;
  moireFlickerScore: number;
  boundaryContrast: number;
  motionCorrelation: number;
  detectionMs: number;
  embeddingMs: number;
  resolution: string;
}

export function extract128GeometryEmbedding(landmarks: NormalizedLandmark[]): number[] {
  return extractAligned128Geometry(landmarks);
}

export function extract256Embedding(
  landmarks: NormalizedLandmark[],
  grays: Float32Array,
  frameW: number,
  frameH: number
): number[] {
  return extractLegacy256Embedding(landmarks, grays, frameW, frameH);
}

export function extract512HybridEmbedding(
  landmarks: NormalizedLandmark[],
  grays: Float32Array,
  frameW: number,
  frameH: number,
  neural128: number[] | null = null
): number[] {
  const geom128 = extractAligned128Geometry(landmarks);
  const patch64 = extractTanTriggs64Roi(landmarks[33], landmarks[263], grays, frameW, frameH);
  const hog128 = extractMultiScaleHog128(patch64);
  const lbp128 = extractUniformLbp128(patch64);
  return assemble512BiometricEmbedding(neural128, geom128, hog128, lbp128);
}

export function localCosineSimilarity(vecA: number[], vecB: number[], threshold = 0.78): number {
  return localEvaluateBiometricMatch(vecA, vecB, threshold).similarityScore;
}

export { localEvaluateBiometricMatch };

export async function enumerateVideoCameras(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}

export function pickPreferredFrontCamera(cameras: MediaDeviceInfo[]): string | undefined {
  const front = cameras.find((c) => /front|user|facetime|integrated/i.test(c.label));
  return front?.deviceId || cameras[0]?.deviceId;
}

let activeTfliteFilters = 0;
let originalConsoleError: typeof console.error | null = null;

function retainTfliteLogFilter() {
  if (activeTfliteFilters === 0) {
    originalConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      const first = args[0];
      if (
        typeof first === 'string' &&
        (first.startsWith('INFO: Created TensorFlow Lite') || first.startsWith('INFO:'))
      ) {
        console.info(...args);
        return;
      }
      originalConsoleError?.apply(console, args);
    };
  }
  activeTfliteFilters += 1;
}

function releaseTfliteLogFilter() {
  activeTfliteFilters = Math.max(0, activeTfliteFilters - 1);
  if (activeTfliteFilters === 0 && originalConsoleError) {
    console.error = originalConsoleError;
    originalConsoleError = null;
  }
}

export class FaceAuthWebEngine {
  private landmarker: FaceLandmarker | null = null;
  private faceApiModule: any = null;
  private neuralReady = false;
  private analysisCanvas: HTMLCanvasElement;
  private analysisCtx: CanvasRenderingContext2D;
  private alignedCanvas150: HTMLCanvasElement;
  private alignedCtx150: CanvasRenderingContext2D;
  private lastGrays: Float32Array | null = null;
  private filterRetained = false;
  private readonly sampleW = 160;
  private readonly sampleH = 120;

  constructor() {
    this.analysisCanvas = document.createElement('canvas');
    this.analysisCanvas.width = this.sampleW;
    this.analysisCanvas.height = this.sampleH;
    const ctx = this.analysisCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.analysisCtx = ctx;

    this.alignedCanvas150 = document.createElement('canvas');
    this.alignedCanvas150.width = 150;
    this.alignedCanvas150.height = 150;
    const ctx150 = this.alignedCanvas150.getContext('2d', { willReadFrequently: true });
    if (!ctx150) throw new Error('Aligned 150x150 Canvas 2D context unavailable');
    this.alignedCtx150 = ctx150;
  }

  public isNeuralModelReady(): boolean {
    return this.neuralReady;
  }

  async loadModel(): Promise<void> {
    if (!this.filterRetained) {
      retainTfliteLogFilter();
      this.filterRetained = true;
    }
    if (!this.landmarker) {
      const fileset = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm'
      );
      this.landmarker = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
          delegate: 'CPU',
        },
        outputFaceBlendshapes: true,
        runningMode: 'VIDEO',
        numFaces: 3,
      });
    }
    if (!this.neuralReady) {
      try {
        const faceapi = await import('@vladmandic/face-api/dist/face-api.esm.js');
        await faceapi.nets.faceRecognitionNet.loadFromUri('/models/faceapi');
        this.faceApiModule = faceapi;
        this.neuralReady = true;
      } catch (err) {
        console.warn('ResNet-34 FaceRecognitionNet unavailable; continuing with 512-dim Geometry+TanTriggs-HOG+LBP pipeline:', err);
      }
    }
  }

  analyzeVideoFrame(video: HTMLVideoElement, timestampMs: number): FrameAnalysis {
    if (!this.landmarker) {
      throw new Error('FaceLandmarker model not loaded yet');
    }

    const t0 = performance.now();
    this.analysisCtx.drawImage(video, 0, 0, this.sampleW, this.sampleH);
    const img = this.analysisCtx.getImageData(0, 0, this.sampleW, this.sampleH).data;

    let lumSum = 0;
    let gradSum = 0;
    let highFreqAlt = 0;
    const grays = new Float32Array(this.sampleW * this.sampleH);

    for (let i = 0, p = 0; i < img.length; i += 4, p++) {
      const g = (0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2]) / 255;
      grays[p] = g;
      lumSum += g;
    }

    for (let y = 1; y < this.sampleH - 1; y++) {
      for (let x = 1; x < this.sampleW - 1; x++) {
        const idx = y * this.sampleW + x;
        const gx = Math.abs(grays[idx + 1] - grays[idx - 1]);
        const gy = Math.abs(grays[idx + this.sampleW] - grays[idx - this.sampleW]);
        gradSum += gx + gy;
        const lap = Math.abs(
          4 * grays[idx] -
            grays[idx - 1] -
            grays[idx + 1] -
            grays[idx - this.sampleW] -
            grays[idx + this.sampleW]
        );
        if (lap > 0.22) highFreqAlt++;
      }
    }

    const totalPixels = this.sampleW * this.sampleH;
    const luminance = Number((lumSum / totalPixels).toFixed(3));
    const sharpness = Number(Math.min(1, (gradSum / totalPixels) * 6.5).toFixed(3));
    const blurScore = Number(Math.max(0, 1 - sharpness).toFixed(3));
    const textureVariance = Number(Math.min(1, (gradSum / totalPixels) * 4.2).toFixed(3));
    const moireFlickerScore = Number(Math.min(1, (highFreqAlt / totalPixels) * 3.5).toFixed(3));
    const resolution = `${video.videoWidth || 640}x${video.videoHeight || 480}`;

    const result = this.landmarker.detectForVideo(video, timestampMs);
    const detectionMs = Number((performance.now() - t0).toFixed(2));
    const faceCount = result.faceLandmarks.length;

    if (faceCount === 0) {
      return {
        faceCount: 0,
        landmarks: null,
        bbox: null,
        facePosition: 'no_face',
        embedding: null,
        luminance,
        brightness: luminance,
        sharpness,
        blurScore,
        faceAreaRatio: 0,
        eyeOpenLeft: 0,
        eyeOpenRight: 0,
        smileScore: 0,
        headYawDeg: 0,
        headPitchDeg: 0,
        headRollDeg: 0,
        occluded: false,
        eyeOcclusionScore: 0,
        mouthOcclusionScore: 0,
        textureVariance,
        moireFlickerScore,
        boundaryContrast: 0,
        motionCorrelation: 0.72,
        detectionMs,
        embeddingMs: 0,
        resolution,
      };
    }

    const lms = result.faceLandmarks[0];
    let minX = 1,
      maxX = 0,
      minY = 1,
      maxY = 0;
    for (const lm of lms) {
      if (lm.x < minX) minX = lm.x;
      if (lm.x > maxX) maxX = lm.x;
      if (lm.y < minY) minY = lm.y;
      if (lm.y > maxY) maxY = lm.y;
    }
    const bbox: FaceBoundingBox = {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    };
    const faceAreaRatio = Number((bbox.width * bbox.height).toFixed(3));
    const centerX = minX + bbox.width / 2;
    const centerY = minY + bbox.height / 2;

    let facePosition: FacePositionState = 'centered';
    if (faceAreaRatio < 0.085) facePosition = 'too_far';
    else if (faceAreaRatio > 0.62) facePosition = 'too_close';
    else if (centerY < 0.28) facePosition = 'too_high';
    else if (centerY > 0.72) facePosition = 'too_low';
    else if (centerX < 0.3) facePosition = 'too_left';
    else if (centerX > 0.7) facePosition = 'too_right';

    const blendMap = new Map<string, number>();
    if (result.faceBlendshapes?.[0]?.categories) {
      for (const c of result.faceBlendshapes[0].categories) {
        blendMap.set(c.categoryName, c.score);
      }
    }

    const blinkL = blendMap.get('eyeBlinkLeft') ?? 0;
    const blinkR = blendMap.get('eyeBlinkRight') ?? 0;
    const smileL = blendMap.get('mouthSmileLeft') ?? 0;
    const smileR = blendMap.get('mouthSmileRight') ?? 0;

    // Estimate head yaw, pitch, roll from canonical landmarks
    const leftCheek = lms[234];
    const rightCheek = lms[454];
    const noseTip = lms[1];
    const leftEye = lms[33];
    const rightEye = lms[263];

    const faceWidth = Math.max(1e-4, rightCheek.x - leftCheek.x);
    const noseRatioX = (noseTip.x - leftCheek.x) / faceWidth - 0.5;
    const headYawDeg = Number((noseRatioX * 90).toFixed(1));

    const topHead = lms[10];
    const chin = lms[152];
    const faceH = Math.max(1e-4, chin.y - topHead.y);
    const noseRatioY = (noseTip.y - topHead.y) / faceH - 0.58;
    const headPitchDeg = Number((noseRatioY * 75).toFixed(1));

    const headRollDeg = Number(
      ((Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x) * 180) / Math.PI).toFixed(1)
    );

    // Boundary contrast around bounding box edge
    const bx1 = Math.max(1, Math.min(this.sampleW - 2, Math.round(minX * this.sampleW)));
    const bx2 = Math.max(1, Math.min(this.sampleW - 2, Math.round(maxX * this.sampleW)));
    const byMid = Math.max(1, Math.min(this.sampleH - 2, Math.round(centerY * this.sampleH)));
    const leftEdgeDiff = Math.abs(grays[byMid * this.sampleW + bx1] - grays[byMid * this.sampleW + (bx1 - 1)]);
    const rightEdgeDiff = Math.abs(grays[byMid * this.sampleW + bx2] - grays[byMid * this.sampleW + (bx2 + 1)]);
    const boundaryContrast = Number(Math.min(1, ((leftEdgeDiff + rightEdgeDiff) / 2) * 4).toFixed(3));

    this.lastGrays = grays;
    const tEmb0 = performance.now();
    const embedding =
      faceCount === 1 ? extract512HybridEmbedding(lms, grays, this.sampleW, this.sampleH, null) : null;
    const embeddingMs = Number((performance.now() - tEmb0).toFixed(2));

    const eyeOcclusionScore = Number((Math.min(1, Math.max(0, (blinkL + blinkR) / 2 - 0.85) * 4)).toFixed(3));
    const mouthOcclusionScore = 0;

    return {
      faceCount,
      landmarks: lms,
      bbox,
      facePosition,
      embedding,
      luminance,
      brightness: luminance,
      sharpness,
      blurScore,
      faceAreaRatio,
      eyeOpenLeft: Number((1 - blinkL).toFixed(3)),
      eyeOpenRight: Number((1 - blinkR).toFixed(3)),
      smileScore: Number(((smileL + smileR) / 2).toFixed(3)),
      headYawDeg,
      headPitchDeg,
      headRollDeg,
      occluded: faceAreaRatio < 0.04,
      eyeOcclusionScore,
      mouthOcclusionScore,
      textureVariance,
      moireFlickerScore,
      boundaryContrast,
      motionCorrelation: Number(Math.min(1, 0.55 + Math.min(0.4, textureVariance * 0.6)).toFixed(3)),
      detectionMs,
      embeddingMs,
      resolution,
    };
  }

  /**
   * Computes a capture-time 512-dim Neural + Hybrid biometric vector fusing ResNet-34 FaceRecognitionNet
   * (computed on an eye-aligned 150x150 crop) with roll-aligned 3D geometry, Tan-Triggs HOG, and Uniform LBP.
   */
  async extractCaptureEmbedding(video: HTMLVideoElement, frame: FrameAnalysis): Promise<number[] | null> {
    if (!frame.landmarks || frame.faceCount !== 1) return frame.embedding;
    const grays = this.lastGrays;
    if (!grays) return frame.embedding;

    let neural128: number[] | null = null;
    if (this.neuralReady && this.faceApiModule && video.videoWidth > 0 && video.videoHeight > 0) {
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const leftEye = frame.landmarks[33];
        const rightEye = frame.landmarks[263];
        const cx = ((leftEye.x + rightEye.x) * 0.5) * vw;
        const cy = ((leftEye.y + rightEye.y) * 0.5) * vh;
        const dx = (rightEye.x - leftEye.x) * vw;
        const dy = (rightEye.y - leftEye.y) * vh;
        const eyeDist = Math.max(12, Math.sqrt(dx * dx + dy * dy));
        const angle = Math.atan2(dy, dx);
        const scale = 150 / (eyeDist * 2.35);

        const ctx = this.alignedCtx150;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, 150, 150);
        ctx.translate(75, 52);
        ctx.rotate(-angle);
        ctx.scale(scale, scale);
        ctx.drawImage(video, -cx, -cy);
        ctx.restore();

        const desc = await this.faceApiModule.computeFaceDescriptor(this.alignedCanvas150);
        if (desc && desc.length === 128) {
          neural128 = Array.from(desc as Float32Array);
        }
      } catch (err) {
        console.warn('Capture neural descriptor fallback to hybrid 384 subspace:', err);
      }
    }

    return extract512HybridEmbedding(frame.landmarks, grays, this.sampleW, this.sampleH, neural128);
  }

  dispose() {
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
    if (this.filterRetained) {
      releaseTfliteLogFilter();
      this.filterRetained = false;
    }
  }
}

export async function initializeWebSdk(config: WebSdkConfig) {
  const res = await fetch(`${config.apiBaseUrl}/api/v1/sdk/init`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': config.apiKey,
      'X-License-Key': config.licenseKey,
      'X-SDK-Platform': 'web',
    },
    body: JSON.stringify({
      sdkVersion: '2.4.0',
      platform: 'web',
      deviceFingerprint: `web-${navigator.platform || 'browser'}-${screen.width}x${screen.height}`,
      deviceName: navigator.userAgent.slice(0, 60),
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || data.errorCode || 'SDK initialization failed');
  return data;
}
