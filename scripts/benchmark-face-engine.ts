import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  extractAligned128Geometry,
  extractTanTriggs64Roi,
  extractMultiScaleHog128,
  extractUniformLbp128,
  assemble512BiometricEmbedding,
  type LandmarkPoint,
} from '../src/sdk/web/biometricFeatures.ts';
import { evaluateBiometricMatch, rawCosineRange } from '../src/server/services/faceEngine.ts';

// Shim browser globals so @vladmandic/face-api/dist/face-api.esm.js runs cleanly on TF.js CPU in Node
(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as Record<string, unknown>).document = { createElement: () => ({}) };

const MODEL_DIR = path.resolve(process.cwd(), 'node_modules/@vladmandic/face-api/model');
const TMP_DIR = '/tmp/incorrupt_face_bench';

// Map 68-landmark indices to canonical geometry indices matching MediaPipe facial structure
const LANDMARK68_CANONICAL = [
  30, 29, 28, 27, 21, 22, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 50, 51, 52, 54,
  56, 57, 58, 60, 62, 64, 66, 0, 4, 8, 12, 16, 17, 19, 24,
];
const LANDMARK68_ANCHORS = {
  nose: 30,
  leftEyeOuter: 36,
  rightEyeOuter: 45,
  chin: 8,
  forehead: 27,
  leftMouth: 48,
  rightMouth: 54,
  leftCheek: 2,
  rightCheek: 14,
  noseBridge: 27,
};

const DATASET_SAMPLES: Array<{ subject: string; label: string; url: string }> = [
  { subject: 'obama', label: 'obama_1', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/train/obama/obama.jpg' },
  { subject: 'obama', label: 'obama_2', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/train/obama/obama2.jpg' },
  { subject: 'obama', label: 'obama_3', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/test/obama1.jpg' },
  { subject: 'obama', label: 'obama_4', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/tests/test_images/obama3.jpg' },
  { subject: 'biden', label: 'biden_1', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/train/biden/biden.jpg' },
  { subject: 'biden', label: 'biden_2', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/train/biden/biden2.jpg' },
  { subject: 'kit_harington', label: 'kit_1', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/train/kit_harington/john1.jpeg' },
  { subject: 'kit_harington', label: 'kit_2', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/train/kit_harington/john2.jpeg' },
  { subject: 'kit_harington', label: 'kit_3', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/test/johnsnow_test1.jpg' },
  { subject: 'rose_leslie', label: 'rose_1', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/train/rose_leslie/img1.jpg' },
  { subject: 'rose_leslie', label: 'rose_2', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/train/rose_leslie/img2.jpg' },
  { subject: 'alex_lacamoire', label: 'alex_1', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/train/alex_lacamoire/img1.jpg' },
  { subject: 'alex_lacamoire', label: 'alex_2', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/knn_examples/test/alex_lacamoire1.jpg' },
  { subject: 'alex_lacamoire', label: 'alex_3', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/alex-lacamoire.png' },
  { subject: 'lin_manuel', label: 'lin_1', url: 'https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/lin-manuel-miranda.png' },
];

function decodeImageToRgb(filePath: string): { width: number; height: number; rgb: Uint8Array } {
  const probe = execFileSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', filePath],
    { encoding: 'utf8' }
  ).trim();
  const [rawW, rawH] = probe.split('x').map(Number);
  // Resize overly large images so max dimension is 192px for pure-JS CPU evaluation within task budget
  const maxDim = Math.max(rawW, rawH);
  const scale = maxDim > 192 ? 192 / maxDim : 1;
  const width = Math.max(64, Math.round(rawW * scale));
  const height = Math.max(64, Math.round(rawH * scale));
  const rgbBuf = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', filePath, '-vf', `scale=${width}:${height}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { maxBuffer: 25 * 1024 * 1024 }
  );
  return { width, height, rgb: new Uint8Array(rgbBuf) };
}

function l2Norm(v: number[]): number[] {
  const n = Math.max(1e-6, Math.sqrt(v.reduce((s, x) => s + x * x, 0)));
  return v.map((x) => x / n);
}

interface ExtractedSample {
  subject: string;
  label: string;
  legacyGeomHog256: number[];
  upgradedAppearance384: number[];
  neuralOnly128: number[];
  hybrid512: number[];
}

async function run() {
  fs.mkdirSync(TMP_DIR, { recursive: true });

  // Redirect only /models/faceapi/... requests to local node_modules weights; pass external URLs to real fetch
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (rawUrl.includes('/models/faceapi/')) {
      const rel = rawUrl.replace(/^.*\/models\/faceapi\//, '');
      const diskPath = path.resolve(MODEL_DIR, rel);
      return new Response(fs.readFileSync(diskPath));
    }
    return origFetch(input as any, init);
  }) as typeof fetch;

  const faceapi = await import('@vladmandic/face-api/dist/face-api.esm.js');
  const tfRuntime = faceapi.tf as unknown as {
    setBackend: (b: string) => Promise<void>;
    ready: () => Promise<void>;
  };
  await tfRuntime.setBackend('cpu');
  await tfRuntime.ready();

  console.log('Loading TinyFaceDetector, FaceLandmark68Net, and ResNet-34 FaceRecognitionNet...');
  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri('/models/faceapi'),
    faceapi.nets.faceLandmark68Net.loadFromUri('/models/faceapi'),
    faceapi.nets.faceRecognitionNet.loadFromUri('/models/faceapi'),
  ]);

  const samples: ExtractedSample[] = [];
  for (const item of DATASET_SAMPLES) {
    const ext = path.extname(new URL(item.url).pathname) || '.jpg';
    const localPath = path.join(TMP_DIR, `${item.label}${ext}`);
    if (!fs.existsSync(localPath)) {
      fs.mkdirSync(TMP_DIR, { recursive: true });
      const resp = await origFetch(item.url, { signal: AbortSignal.timeout(10000) }).catch(() => null);
      if (!resp || !resp.ok) {
        execFileSync('curl', ['-fsSL', '--max-time', '10', '-o', localPath, item.url]);
      } else {
        fs.writeFileSync(localPath, Buffer.from(await resp.arrayBuffer()));
      }
    }

    const { width, height, rgb } = decodeImageToRgb(localPath);
    const grays = new Float32Array(width * height);
    for (let i = 0, p = 0; p < grays.length; i += 3, p++) {
      grays[p] = (0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2]) / 255;
    }

    const imgTensor = faceapi.tf.tensor3d(rgb, [height, width, 3], 'int32');
    const detections = await faceapi
      .detectAllFaces(imgTensor as any, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.35 }))
      .withFaceLandmarks()
      .withFaceDescriptors();
    imgTensor.dispose();

    if (!detections || detections.length === 0) {
      console.warn(`No face detected in ${item.label}, skipping`);
      continue;
    }
    // Select primary largest face
    const primary = detections.sort(
      (a: any, b: any) =>
        b.detection.box.width * b.detection.box.height - a.detection.box.width * a.detection.box.height
    )[0];

    const pts: LandmarkPoint[] = primary.landmarks.positions.map((pt: { x: number; y: number }) => ({
      x: pt.x / width,
      y: pt.y / height,
      z: 0,
    }));

    const geom128 = extractAligned128Geometry(pts, LANDMARK68_CANONICAL, LANDMARK68_ANCHORS);
    const leftEye = pts[36];
    const rightEye = pts[45];
    const patch64 = extractTanTriggs64Roi(leftEye, rightEye, grays, width, height);
    const hog128 = extractMultiScaleHog128(patch64);
    const lbp128 = extractUniformLbp128(patch64);
    const neural128 = Array.from(primary.descriptor as Float32Array);

    // Baseline 256-dim (geom + HOG without neural/Tan-Triggs LBP separation)
    const legacyGeomHog256 = l2Norm([...geom128.map((v) => v * 0.45), ...hog128.map((v) => v * 0.55)]);
    const upgradedAppearance384 = l2Norm([
      ...geom128.map((v) => v * 0.3),
      ...hog128.map((v) => v * 0.42),
      ...lbp128.map((v) => v * 0.28),
    ]);
    const hybrid512 = assemble512BiometricEmbedding(neural128, geom128, hog128, lbp128);

    samples.push({
      subject: item.subject,
      label: item.label,
      legacyGeomHog256,
      upgradedAppearance384,
      neuralOnly128: l2Norm(neural128),
      hybrid512,
    });
    console.log(`Processed ${item.label} (${item.subject}) — ${width}x${height}`);
  }

  console.log(`\nTotal faces benchmarked: ${samples.length} across ${new Set(samples.map((s) => s.subject)).size} subjects`);

  const genuinePairs: Array<[ExtractedSample, ExtractedSample]> = [];
  const impostorPairs: Array<[ExtractedSample, ExtractedSample]> = [];
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      if (samples[i].subject === samples[j].subject) genuinePairs.push([samples[i], samples[j]]);
      else impostorPairs.push([samples[i], samples[j]]);
    }
  }
  console.log(`Pairs: ${genuinePairs.length} Genuine (same person), ${impostorPairs.length} Impostor (different people)\n`);

  function evaluatePipeline(
    name: string,
    scoreFn: (a: ExtractedSample, b: ExtractedSample, threshold: number) => { verified: boolean; score: number }
  ) {
    const gScores = genuinePairs.map(([a, b]) => scoreFn(a, b, 0.78).score);
    const iScores = impostorPairs.map(([a, b]) => scoreFn(a, b, 0.78).score);
    const stats = (arr: number[]) => ({
      min: Math.min(...arr),
      mean: arr.reduce((s, v) => s + v, 0) / arr.length,
      max: Math.max(...arr),
    });
    const gs = stats(gScores);
    const is = stats(iScores);
    console.log(`=== ${name} ===`);
    console.log(`Genuine  scores: min=${gs.min.toFixed(4)} mean=${gs.mean.toFixed(4)} max=${gs.max.toFixed(4)}`);
    console.log(`Impostor scores: min=${is.min.toFixed(4)} mean=${is.mean.toFixed(4)} max=${is.max.toFixed(4)}`);
    console.log(`Separation gap (Genuine min - Impostor max): ${(gs.min - is.max).toFixed(4)}`);

    let bestAcc = 0;
    let bestThresh = 0.78;
    let bestEerDiff = 1;
    let eer = 0;
    let eerThresh = 0.78;

    for (let t = 0.6; t <= 0.94; t += 0.02) {
      const th = Number(t.toFixed(2));
      const fn = genuinePairs.filter(([a, b]) => !scoreFn(a, b, th).verified).length;
      const fp = impostorPairs.filter(([a, b]) => scoreFn(a, b, th).verified).length;
      const frr = fn / genuinePairs.length;
      const far = fp / impostorPairs.length;
      const acc = (genuinePairs.length - fn + (impostorPairs.length - fp)) / (genuinePairs.length + impostorPairs.length);
      if (acc >= bestAcc) {
        bestAcc = acc;
        bestThresh = th;
      }
      if (Math.abs(far - frr) < bestEerDiff) {
        bestEerDiff = Math.abs(far - frr);
        eer = (far + frr) / 2;
        eerThresh = th;
      }
      console.log(
        `  thresh=${th.toFixed(2)} | FAR=${(far * 100).toFixed(2)}% (${fp}/${impostorPairs.length}) | FRR=${(frr * 100).toFixed(2)}% (${fn}/${genuinePairs.length}) | Acc=${(acc * 100).toFixed(2)}%`
      );
    }
    console.log(
      `Summary -> Best Accuracy: ${(bestAcc * 100).toFixed(2)}% @ ${bestThresh.toFixed(2)} | Approx EER: ${(eer * 100).toFixed(2)}% @ ${eerThresh.toFixed(2)}\n`
    );
  }

  evaluatePipeline('1. Geometry + 64x64 HOG (256-dim fallback)', (a, b, th) => {
    const score = rawCosineRange(a.legacyGeomHog256, b.legacyGeomHog256);
    return { score, verified: score >= th };
  });

  evaluatePipeline('2. Upgraded Geometry + Tan-Triggs HOG + Uniform LBP (384-dim)', (a, b, th) => {
    const score = rawCosineRange(a.upgradedAppearance384, b.upgradedAppearance384);
    return { score, verified: score >= th };
  });

  evaluatePipeline('3. ResNet-34 Deep Neural Only (128-dim)', (a, b, th) => {
    const score = rawCosineRange(a.neuralOnly128, b.neuralOnly128);
    return { score, verified: score >= th };
  });

  evaluatePipeline('4. Production 512-dim Neural+Hybrid (evaluateBiometricMatch)', (a, b, th) => {
    const res = evaluateBiometricMatch(a.hybrid512, b.hybrid512, th);
    return { score: res.similarityScore, verified: res.verified };
  });

  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
