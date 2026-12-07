import React, { useEffect, useRef, useState } from 'react';
import { Camera, MapPin, ShieldCheck, UserPlus, ScanFace, AlertTriangle, CheckCircle2, Square } from 'lucide-react';
import { FaceAuthWebEngine, initializeWebSdk, type FrameAnalysis } from '../../sdk/web/faceAuthWeb';

interface TesterProps {
  defaultLicenseKey?: string;
  apps?: Array<{ id: number; name: string; gpsRequired: boolean; livenessMode: string }>;
  licenses?: Array<{ appId: number; licenseKey: string }>;
}

export function FaceAuthTester({ defaultLicenseKey = '', apps = [], licenses = [] }: TesterProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<FaceAuthWebEngine | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [selectedAppId, setSelectedAppId] = useState<number>(apps[0]?.id || 0);
  const [apiKey, setApiKey] = useState('');
  const [licenseKey, setLicenseKey] = useState(defaultLicenseKey);
  const [externalUserId, setExternalUserId] = useState('emp_demo_101');
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [includeGps, setIncludeGps] = useState(false);

  const [modelReady, setModelReady] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [analysis, setAnalysis] = useState<FrameAnalysis | null>(null);

  // Liveness tracking across live frames
  const [challengesCompleted, setChallengesCompleted] = useState<string[]>([]);
  const [frameCount, setFrameCount] = useState(0);
  const [landmarkVariance, setLandmarkVariance] = useState(0);
  const prevNoseRef = useRef<{ x: number; y: number } | null>(null);
  const varianceAccRef = useRef<number>(0);
  const frameCountRef = useRef<number>(0);
  const challengesRef = useRef<Set<string>>(new Set());

  const [lastApiResult, setLastApiResult] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const matched = licenses.find((l) => l.appId === selectedAppId);
    if (matched) setLicenseKey(matched.licenseKey);
  }, [selectedAppId, licenses]);

  useEffect(() => {
    return () => {
      stopCamera();
      engineRef.current?.dispose();
    };
  }, []);

  const stopCamera = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startCamera = async () => {
    setErrorMsg('');
    setStatusMsg('Loading MediaPipe 478-landmark vision model...');
    try {
      if (!engineRef.current) {
        engineRef.current = new FaceAuthWebEngine();
      }
      await engineRef.current.loadModel();
      setModelReady(true);

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      challengesRef.current = new Set();
      frameCountRef.current = 0;
      varianceAccRef.current = 0;
      setChallengesCompleted([]);
      setFrameCount(0);
      setLandmarkVariance(0);
      setCameraActive(true);
      setStatusMsg('Camera active. Look at the lens, blink once, and slightly turn your head.');

      const tick = () => {
        if (!videoRef.current || !engineRef.current || videoRef.current.readyState < 2) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
        try {
          const res = engineRef.current.analyzeVideoFrame(videoRef.current, performance.now());
          setAnalysis(res);

          if (res.faceCount === 1 && res.landmarks) {
            frameCountRef.current += 1;
            const nose = res.landmarks[1];
            if (prevNoseRef.current) {
              const dx = nose.x - prevNoseRef.current.x;
              const dy = nose.y - prevNoseRef.current.y;
              varianceAccRef.current += Math.sqrt(dx * dx + dy * dy);
            }
            prevNoseRef.current = { x: nose.x, y: nose.y };

            if (res.eyeOpenLeft < 0.42 && res.eyeOpenRight < 0.42) {
              challengesRef.current.add('blink');
            }
            if (Math.abs(res.headYawDeg) > 9) {
              challengesRef.current.add('head_turn');
            }
            if (res.smileScore > 0.45) {
              challengesRef.current.add('smile');
            }

            setFrameCount(frameCountRef.current);
            setLandmarkVariance(
              Number((varianceAccRef.current / Math.max(1, frameCountRef.current)).toFixed(5))
            );
            setChallengesCompleted(Array.from(challengesRef.current));
          }

          // Render clean facial landmark overlay
          if (canvasRef.current && videoRef.current) {
            const canvas = canvasRef.current;
            canvas.width = videoRef.current.videoWidth || 640;
            canvas.height = videoRef.current.videoHeight || 480;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.clearRect(0, 0, canvas.width, canvas.height);
              if (res.landmarks) {
                ctx.fillStyle = res.faceCount === 1 ? '#2563eb' : '#dc2626';
                for (let i = 0; i < res.landmarks.length; i += 4) {
                  const pt = res.landmarks[i];
                  ctx.fillRect(pt.x * canvas.width - 1, pt.y * canvas.height - 1, 2.5, 2.5);
                }
              }
            }
          }
        } catch {
          // ignore transient frame read errors
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to access camera or load vision model.');
      setStatusMsg('');
    }
  };

  const captureGps = async () => {
    if (!includeGps || !navigator.geolocation) return undefined;
    return new Promise<{
      latitude: number;
      longitude: number;
      accuracyMeters: number;
      timestampMs: number;
    } | undefined>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy,
            timestampMs: pos.timestamp,
          }),
        () => resolve(undefined),
        { enableHighAccuracy: true, timeout: 6000 }
      );
    });
  };

  const runSdkAction = async (action: 'init' | 'enroll' | 'verify') => {
    setErrorMsg('');
    setLastApiResult(null);
    if (!apiKey.trim() || !licenseKey.trim()) {
      setErrorMsg('Enter an active Development or Production X-API-Key and Application License Key.');
      return;
    }
    setBusy(true);
    try {
      if (action === 'init') {
        const initRes = await initializeWebSdk({
          apiBaseUrl: window.location.origin,
          apiKey: apiKey.trim(),
          licenseKey: licenseKey.trim(),
        });
        setLastApiResult(initRes);
        setStatusMsg('SDK initialized and license validated.');
        return;
      }

      if (!analysis || !analysis.embedding) {
        throw new Error('Start camera and center exactly 1 face before biometric capture.');
      }

      const gps = await captureGps();
      const payload = {
        externalUserId: externalUserId.trim(),
        consentAccepted,
        embedding: analysis.embedding,
        quality: {
          faceCount: analysis.faceCount,
          luminance: analysis.luminance,
          sharpness: analysis.sharpness,
          faceAreaRatio: analysis.faceAreaRatio,
          occluded: analysis.occluded,
        },
        liveness: {
          blinkDetected: challengesCompleted.includes('blink'),
          eyeOpenLeft: analysis.eyeOpenLeft,
          eyeOpenRight: analysis.eyeOpenRight,
          smileScore: analysis.smileScore,
          headYawDeg: analysis.headYawDeg,
          headPitchDeg: analysis.headPitchDeg,
          challengesCompleted,
          requiredChallenges: ['blink', 'head_turn'],
          frameCount,
          landmarkVariance,
          textureVariance: analysis.textureVariance,
          moireFlickerScore: analysis.moireFlickerScore,
          motionCorrelation: 0.72,
        },
        gps,
      };

      const res = await fetch(`/api/v1/sdk/face/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey.trim(),
          'X-License-Key': licenseKey.trim(),
          'X-SDK-Platform': 'web',
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as Record<string, unknown>;
      setLastApiResult(json);
      if (!res.ok) {
        setErrorMsg(`${json.errorCode || 'ERROR'}: ${Array.isArray(json.reasons) ? json.reasons.join(' ') : json.message || 'Verification failed'}`);
      } else {
        setStatusMsg(action === 'enroll' ? 'Biometric template encrypted and enrolled.' : 'Face identity verified successfully.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'SDK request failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-[#060B18] bio-grid-bg text-slate-100 border border-slate-800 rounded-2xl p-4 sm:p-6 shadow-2xl space-y-6">
      <div className="bg-[#0B1226] border border-cyan-500/20 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <ScanFace className="w-4 h-4 text-cyan-400" />
              Web FaceAuth SDK Sandbox
            </h2>
            <p className="text-sm text-slate-400">
              Live WebRTC + MediaPipe 478-landmark biometric enrollment, layered anti-spoofing, and optional GPS verification
            </p>
          </div>
          <div className="flex items-center gap-3">
            {!cameraActive ? (
              <button
                onClick={startCamera}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Camera className="w-4 h-4" />
                Start Camera
              </button>
            ) : (
              <button
                onClick={stopCamera}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-red-600/90 hover:bg-red-600 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="w-4 h-4" />
                Stop Camera
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-6 items-stretch">
          {/* Camera Viewport */}
          <div className="lg:col-span-7 flex flex-col gap-4">
            <div className="relative bg-[#030610] rounded-xl overflow-hidden aspect-video border border-cyan-500/30 flex items-center justify-center">
              <video
                ref={videoRef}
                muted
                playsInline
                className="w-full h-full object-cover -scale-x-100"
              />
              <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full pointer-events-none -scale-x-100"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative w-48 h-48 sm:w-56 sm:h-56 flex items-center justify-center">
                  <div className="absolute inset-0 rounded-full border border-dashed border-cyan-400/25 animate-reticle-slow" />
                  <div className="absolute inset-4 rounded-full border border-dotted border-blue-400/30 animate-reticle-reverse" />
                </div>
              </div>
              {cameraActive && (
                <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-cyan-400 to-transparent opacity-80 animate-bio-scan" />
              )}
              {!cameraActive && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 p-6 text-center bg-[#030610]/70">
                  <ScanFace className="w-10 h-10 mb-3 text-cyan-400" />
                  <p className="text-sm font-medium text-white">Camera sensor idle</p>
                  <p className="text-xs text-slate-400 mt-1 max-w-sm">
                    Click Start Camera to extract 478 facial landmarks, blendshapes, and liveness telemetry locally in your browser.
                  </p>
                </div>
              )}
            </div>

            {/* Real-time Telemetry Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
              <div className="p-3 rounded-lg bg-[#060B18] border border-slate-800">
                <div className="text-slate-400">Faces</div>
                <div className="text-sm font-semibold text-cyan-200 mt-0.5">
                  {analysis ? analysis.faceCount : 0}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#060B18] border border-slate-800">
                <div className="text-slate-400">Light / Blur</div>
                <div className="text-sm font-semibold text-cyan-200 mt-0.5">
                  {analysis ? `${analysis.luminance} / ${analysis.sharpness}` : '0.00 / 0.00'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#060B18] border border-slate-800">
                <div className="text-slate-400">Head Yaw / Pitch</div>
                <div className="text-sm font-semibold text-cyan-200 mt-0.5">
                  {analysis ? `${analysis.headYawDeg}° / ${analysis.headPitchDeg}°` : '0° / 0°'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#060B18] border border-slate-800">
                <div className="text-slate-400">Frames / Motion</div>
                <div className="text-sm font-semibold text-cyan-200 mt-0.5">
                  {frameCount} / {landmarkVariance}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>Challenges Completed:</span>
              <span className={challengesCompleted.includes('blink') ? 'text-emerald-400 font-medium' : 'text-slate-500'}>
                {challengesCompleted.includes('blink') ? 'Blink Verified' : 'Blink Pending'}
              </span>
              <span aria-hidden="true">·</span>
              <span className={challengesCompleted.includes('head_turn') ? 'text-emerald-400 font-medium' : 'text-slate-500'}>
                {challengesCompleted.includes('head_turn') ? 'Head Turn Verified' : 'Head Turn Pending'}
              </span>
              <span aria-hidden="true">·</span>
              <span className={challengesCompleted.includes('smile') ? 'text-emerald-400 font-medium' : 'text-slate-500'}>
                {challengesCompleted.includes('smile') ? 'Smile Detected' : 'Smile Optional'}
              </span>
            </div>
          </div>

          {/* Credentials & Action Controls */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              {apps.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Application Preset
                  </label>
                  <select
                    value={selectedAppId}
                    onChange={(e) => setSelectedAppId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-[#060B18] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  >
                    {apps.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.livenessMode})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  X-API-Key (Paste newly generated Dev/Prod Key)
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="inc_dev_..."
                  className="w-full px-3 py-2 text-sm font-mono bg-[#060B18] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  X-License-Key
                </label>
                <input
                  type="text"
                  value={licenseKey}
                  onChange={(e) => setLicenseKey(e.target.value)}
                  placeholder="INC-FREE-..."
                  className="w-full px-3 py-2 text-sm font-mono bg-[#060B18] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  External User ID
                </label>
                <input
                  type="text"
                  value={externalUserId}
                  onChange={(e) => setExternalUserId(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#060B18] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentAccepted}
                    onChange={(e) => setConsentAccepted(e.target.checked)}
                    className="rounded border-slate-600"
                  />
                  Explicit Biometric Consent Granted (Required for enrollment)
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeGps}
                    onChange={(e) => setIncludeGps(e.target.checked)}
                    className="rounded border-slate-600"
                  />
                  <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                  Attach Device GPS Coordinates
                </label>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2">
              <button
                disabled={busy}
                onClick={() => runSdkAction('init')}
                className="px-3 py-2 text-xs font-medium border border-slate-700 bg-[#060B18] hover:border-cyan-500/50 text-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                Init License
              </button>
              <button
                disabled={busy || !modelReady}
                onClick={() => runSdkAction('enroll')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-100 hover:bg-white text-slate-950 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Enroll Face
              </button>
              <button
                disabled={busy || !modelReady}
                onClick={() => runSdkAction('verify')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Verify Face
              </button>
            </div>
          </div>
        </div>

        {(errorMsg || statusMsg) && (
          <div className="mt-5 pt-4 border-t border-slate-800">
            {errorMsg && (
              <div className="flex items-start gap-2 text-sm text-red-300">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                <span>{errorMsg}</span>
              </div>
            )}
            {!errorMsg && statusMsg && (
              <div className="flex items-start gap-2 text-sm text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                <span>{statusMsg}</span>
              </div>
            )}
          </div>
        )}

        {lastApiResult && (
          <pre className="mt-4 p-4 rounded-lg bg-[#030610] text-cyan-100 text-xs font-mono overflow-x-auto border border-slate-800">
            {JSON.stringify(lastApiResult, null, 2)}
          </pre>
        )}

        <p className="mt-4 text-xs text-slate-400">
          Security Notice: Basic blink checks alone do not defeat held photos or screen replays; this engine layers temporal micro-motion, pixel sharpness/moire checks, active challenges, and AES-256-GCM template encryption. GPS acts as an auxiliary geofence policy and is not standalone proof of identity.
        </p>
      </div>
    </div>
  );
}
