import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Fingerprint,
  Loader2,
  Mail,
  RotateCcw,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  VolumeX,
  AlertTriangle,
} from 'lucide-react';
import {
  enumerateVideoCameras,
  FaceAuthWebEngine,
  pickPreferredFrontCamera,
  type FrameAnalysis,
} from '../../sdk/web/faceAuthWeb';
import {
  buildRandomizedChallenges,
  LivenessChallengeStateMachine,
  type ChallengeType,
  type LivenessMachineState,
} from '../../sdk/web/livenessStateMachine';
import { VoiceGuidanceEngine, type VoiceLanguage } from '../../sdk/web/voiceGuidance';

interface DemoVerificationPageProps {
  onBackHome: () => void;
  onContactSupport: () => void;
  onOpenConsole?: () => void;
  isSignedIn?: boolean;
}

type DemoPhase =
  | 'ready'
  | 'initializing'
  | 'scanning'
  | 'submitting'
  | 'verified'
  | 'already_verified'
  | 'failed';

interface DemoOutcomeData {
  verificationRef?: string;
  verifiedAt?: string;
  qualityScore?: number;
  livenessScore?: number;
  hasNeuralDescriptor?: boolean;
  errorCode?: string;
  message?: string;
}

const DEMO_CHALLENGE_POOL: ChallengeType[] = [
  'look_straight',
  'turn_left',
  'turn_right',
  'blink',
  'return_center',
];

function mapChallengeToVoiceKey(ch: ChallengeType) {
  switch (ch) {
    case 'turn_left':
      return 'turn_left' as const;
    case 'turn_right':
      return 'turn_right' as const;
    case 'look_up':
      return 'look_up' as const;
    case 'look_down':
      return 'look_down' as const;
    case 'blink':
      return 'blink' as const;
    case 'smile':
      return 'smile' as const;
    case 'return_center':
      return 'return_center' as const;
    default:
      return 'look_straight' as const;
  }
}

export function DemoVerificationPage({
  onBackHome,
  onContactSupport,
  onOpenConsole,
  isSignedIn = false,
}: DemoVerificationPageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const engineRef = useRef<FaceAuthWebEngine | null>(null);
  const machineRef = useRef<LivenessChallengeStateMachine | null>(null);
  const voiceRef = useRef<VoiceGuidanceEngine | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeRunRef = useRef(false);
  const submittingRef = useRef(false);
  const lastSpokenChallengeRef = useRef<string | null>(null);
  const lastPositionVoiceAtRef = useRef(0);
  const sessionIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `demo-${Date.now()}`
  );

  const [consentAccepted, setConsentAccepted] = useState(false);
  const [voiceLang, setVoiceLang] = useState<VoiceLanguage>('en');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [subtitle, setSubtitle] = useState(
    'Review and accept biometric consent below to start live camera verification.'
  );
  const [phase, setPhase] = useState<DemoPhase>('ready');
  const [cameraError, setCameraError] = useState('');
  const [frame, setFrame] = useState<FrameAnalysis | null>(null);
  const [livenessState, setLivenessState] = useState<LivenessMachineState | null>(null);
  const [outcome, setOutcome] = useState<DemoOutcomeData | null>(null);
  const [neuralModelActive, setNeuralModelActive] = useState<boolean | null>(null);

  const voice = useMemo(() => {
    const engine = new VoiceGuidanceEngine({
      language: 'en',
      enabled: true,
      onSubtitle: (text) => setSubtitle(text),
    });
    return engine;
  }, []);

  useEffect(() => {
    voiceRef.current = voice;
    return () => {
      voice.dispose();
    };
  }, [voice]);

  useEffect(() => {
    voice.updateConfig({ language: voiceLang, enabled: voiceEnabled });
  }, [voice, voiceLang, voiceEnabled]);

  const stopCameraAndLoop = useCallback((preserveSubtitle = false) => {
    activeRunRef.current = false;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (engineRef.current) {
      engineRef.current.dispose();
      engineRef.current = null;
    }
    if (!preserveSubtitle) {
      voiceRef.current?.stopSpeechOnly();
    }
  }, []);

  useEffect(() => {
    return () => {
      stopCameraAndLoop(false);
    };
  }, [stopCameraAndLoop]);

  const submitVerification = useCallback(
    async (
      finalFrame: FrameAnalysis,
      embedding: number[],
      machineSnap: LivenessMachineState,
      challengeToken: string,
      clientSessionId: string
    ) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setPhase('submitting');
      stopCameraAndLoop(true);
      voiceRef.current?.speak('demo_checking_liveness', { force: true, clearPending: true });

      try {
        const res = await fetch('/api/demo-verification/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            consentAccepted: true,
            consentVersion: 'demo-v1.0',
            challengeToken,
            clientSessionId,
            embedding,
            voiceLanguage: voiceLang,
            quality: {
              faceCount: finalFrame.faceCount,
              luminance: finalFrame.luminance,
              brightness: finalFrame.brightness,
              sharpness: finalFrame.sharpness,
              blurScore: finalFrame.blurScore,
              faceAreaRatio: finalFrame.faceAreaRatio,
              facePosition: finalFrame.facePosition,
              occluded: finalFrame.occluded,
              eyeOcclusionScore: finalFrame.eyeOcclusionScore,
              mouthOcclusionScore: finalFrame.mouthOcclusionScore,
            },
            liveness: {
              blinkDetected: machineSnap.completedIds.includes('blink'),
              eyeOpenLeft: finalFrame.eyeOpenLeft,
              eyeOpenRight: finalFrame.eyeOpenRight,
              smileScore: finalFrame.smileScore,
              headYawDeg: finalFrame.headYawDeg,
              headPitchDeg: finalFrame.headPitchDeg,
              headRollDeg: finalFrame.headRollDeg,
              challengesCompleted: machineSnap.completedIds,
              frameCount: machineSnap.frameCount,
              landmarkVariance: machineSnap.landmarkVariance,
              textureVariance: finalFrame.textureVariance,
              moireFlickerScore: finalFrame.moireFlickerScore,
              boundaryContrast: finalFrame.boundaryContrast,
              motionCorrelation: finalFrame.motionCorrelation,
            },
          }),
        });

        const data = await res.json();

        if (res.status === 409 && data.errorCode === 'ALREADY_VERIFIED_DEMO') {
          setPhase('already_verified');
          setOutcome({
            verifiedAt: data.verifiedAt,
            verificationRef: data.verificationRef,
            errorCode: data.errorCode,
            message: data.message || 'Your face is already verified. You cannot verify again.',
          });
          voiceRef.current?.speak('demo_already_verified', { force: true, clearPending: true });
          return;
        }

        if (!res.ok || !data.verified) {
          setPhase('failed');
          setOutcome({
            errorCode: data.errorCode || 'VERIFICATION_FAILED',
            message: data.message || 'Face verification failed. Please retry in good lighting.',
          });
          voiceRef.current?.speak(
            data.status === 'liveness_failed' ? 'fail_liveness' : 'fail_generic',
            { force: true, clearPending: true }
          );
          return;
        }

        setPhase('verified');
        setOutcome({
          verificationRef: data.verificationRef,
          verifiedAt: data.verifiedAt,
          qualityScore: data.qualityScore,
          livenessScore: data.livenessScore,
          hasNeuralDescriptor: data.hasNeuralDescriptor,
          message: data.message || 'Face verification successful.',
        });
        voiceRef.current?.speak('verified_success', { force: true, clearPending: true });
      } catch (err: unknown) {
        setPhase('failed');
        setOutcome({
          errorCode: 'NETWORK_ERROR',
          message:
            err instanceof Error
              ? err.message
              : 'Network error while communicating with verification server.',
        });
        voiceRef.current?.speak('fail_generic', { force: true, clearPending: true });
      } finally {
        submittingRef.current = false;
      }
    },
    [stopCameraAndLoop, voiceLang]
  );

  const startLiveVerification = useCallback(async () => {
    if (!consentAccepted) {
      setCameraError('Please confirm the biometric verification consent checkbox first.');
      return;
    }

    stopCameraAndLoop(false);
    submittingRef.current = false;
    lastSpokenChallengeRef.current = null;
    setOutcome(null);
    setCameraError('');
    setFrame(null);
    setPhase('initializing');

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setPhase('failed');
      setCameraError('Camera API is unavailable in this browser or requires a secure HTTPS context.');
      return;
    }

    try {
      voiceRef.current?.speak('demo_welcome', { force: true, clearPending: true });

      // 1. Request server-issued single-use challenge session bound to clientSessionId
      const chRes = await fetch('/api/demo-verification/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          consentAccepted: true,
          clientSessionId: sessionIdRef.current,
        }),
      });
      const chData = await chRes.json();
      if (!chRes.ok || !chData.challengeToken || !Array.isArray(chData.requiredChallenges)) {
        throw new Error(chData.message || 'Could not initialize server verification challenge.');
      }
      const activeSessionId: string = chData.clientSessionId || sessionIdRef.current;
      sessionIdRef.current = activeSessionId;
      const challengeToken: string = chData.challengeToken;
      const challengesOrder: ChallengeType[] = chData.requiredChallenges.filter(
        (c: string): c is ChallengeType => DEMO_CHALLENGE_POOL.includes(c as ChallengeType)
      );

      const cameras = await enumerateVideoCameras().catch(() => []);
      const preferredId = pickPreferredFrontCamera(cameras);

      const stream = await navigator.mediaDevices.getUserMedia({
        video: preferredId
          ? { deviceId: { exact: preferredId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const engine = new FaceAuthWebEngine();
      await engine.loadModel();
      engineRef.current = engine;
      const neuralLoaded = engine.isNeuralModelReady();
      setNeuralModelActive(neuralLoaded);

      if (!neuralLoaded) {
        stopCameraAndLoop(false);
        setPhase('failed');
        setOutcome({
          errorCode: 'NEURAL_MODEL_LOAD_FAILED',
          message:
            'ResNet-34 FaceRecognitionNet model failed to load in this browser. Fallback geometry/HOG/LBP descriptors are insufficient for duplicate-protected demo verification.',
        });
        return;
      }

      const machine = new LivenessChallengeStateMachine({
        challenges:
          challengesOrder.length > 0 ? challengesOrder : buildRandomizedChallenges(DEMO_CHALLENGE_POOL),
        maxRetries: 2,
        timeoutMs: 14000,
      });
      machine.start();
      machineRef.current = machine;
      setLivenessState(machine.getState());

      activeRunRef.current = true;
      setPhase('scanning');

      const firstChallenge = machine.getState().currentChallenge;
      if (firstChallenge) {
        lastSpokenChallengeRef.current = firstChallenge;
        voiceRef.current?.speak(mapChallengeToVoiceKey(firstChallenge), {
          force: true,
          minIntervalMs: 1200,
        });
      }

      let lastAnalyzeAt = 0;

      const tick = async () => {
        if (!activeRunRef.current || !videoRef.current || !engineRef.current || !machineRef.current) {
          return;
        }
        const video = videoRef.current;
        const now = performance.now();

        if (video.readyState >= 2 && video.videoWidth > 0 && now - lastAnalyzeAt >= 90) {
          lastAnalyzeAt = now;
          try {
            const analysis = engineRef.current.analyzeVideoFrame(video, now);
            setFrame(analysis);

            // Real-time positioning/quality voice hints throttled cleanly
            if (Date.now() - lastPositionVoiceAtRef.current > 3600) {
              if (analysis.faceCount === 0) {
                lastPositionVoiceAtRef.current = Date.now();
                voiceRef.current?.speak('no_face');
              } else if (analysis.faceCount > 1) {
                lastPositionVoiceAtRef.current = Date.now();
                voiceRef.current?.speak('multi_face');
              } else if (analysis.luminance < 0.2) {
                lastPositionVoiceAtRef.current = Date.now();
                voiceRef.current?.speak('low_light');
              } else if (analysis.facePosition !== 'centered' && analysis.facePosition !== 'no_face') {
                lastPositionVoiceAtRef.current = Date.now();
                voiceRef.current?.speak(analysis.facePosition);
              }
            }

            const stepEvent = machineRef.current.processFrame(analysis);
            const snap = machineRef.current.getState();
            setLivenessState(snap);

            if (stepEvent.retriedChallenge) {
              voiceRef.current?.speak('challenge_failed', { force: true });
              voiceRef.current?.speak(mapChallengeToVoiceKey(stepEvent.retriedChallenge), {
                force: true,
              });
              lastSpokenChallengeRef.current = stepEvent.retriedChallenge;
            } else if (
              stepEvent.advancedTo &&
              stepEvent.advancedTo !== lastSpokenChallengeRef.current
            ) {
              lastSpokenChallengeRef.current = stepEvent.advancedTo;
              voiceRef.current?.speak(mapChallengeToVoiceKey(stepEvent.advancedTo), {
                force: true,
              });
            }

            if (stepEvent.failedAll || snap.status === 'failed') {
              stopCameraAndLoop(true);
              setPhase('failed');
              setOutcome({
                errorCode: 'LIVENESS_TIMEOUT_OR_FAILED',
                message:
                  snap.failureReason ||
                  'Active liveness challenges did not complete in time. Please try again.',
              });
              voiceRef.current?.speak('fail_liveness', { force: true, clearPending: true });
              return;
            }

            if (stepEvent.completedAll || snap.status === 'completed') {
              // Ensure crisp capture frame with ResNet-34 neural descriptor
              const vector = await engineRef.current.extractCaptureEmbedding(video, analysis);
              const hasNeural =
                Array.isArray(vector) &&
                vector.length === 512 &&
                vector.slice(0, 128).some((v) => Math.abs(v) > 1e-6);

              if (!vector || !hasNeural) {
                stopCameraAndLoop(true);
                setPhase('failed');
                setOutcome({
                  errorCode: 'NEURAL_DESCRIPTOR_REQUIRED',
                  message:
                    'Could not extract a ResNet-34 neural facial descriptor for this frame. Hold still in bright lighting and retry.',
                });
                voiceRef.current?.speak('fail_generic', { force: true, clearPending: true });
                return;
              }
              await submitVerification(analysis, vector, snap, challengeToken, activeSessionId);
              return;
            }
          } catch (loopErr) {
            console.error('Demo frame analysis error:', loopErr);
          }
        }

        if (activeRunRef.current) {
          rafRef.current = requestAnimationFrame(tick);
        }
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch (err: unknown) {
      stopCameraAndLoop(true);
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Camera permission was denied. Please allow front camera access in browser settings and retry.'
          : err instanceof DOMException && err.name === 'NotFoundError'
            ? 'No camera device was detected on this machine.'
            : err instanceof Error
              ? err.message
              : 'Failed to initialize live camera verification.';
      setCameraError(msg);
      setPhase('failed');
      setOutcome({
        errorCode: 'CAMERA_UNAVAILABLE',
        message: msg,
      });
    }
  }, [consentAccepted, stopCameraAndLoop, submitVerification]);

  const cameraLive = phase === 'initializing' || phase === 'scanning';

  return (
    <div className="min-h-screen bg-[#050914] text-slate-100 relative overflow-x-hidden">
      {/* Ambient Obsidian Glow & Biometric Grid */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-36 left-1/4 w-[560px] h-[560px] rounded-full bg-blue-600/12 blur-[140px]" />
        <div className="absolute bottom-0 right-1/4 w-[520px] h-[460px] rounded-full bg-cyan-500/10 blur-[140px]" />
        <div className="absolute inset-0 bio-grid-bg opacity-35" />
      </div>

      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#050914]/90 backdrop-blur-xl border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                stopCameraAndLoop(false);
                onBackHome();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0B1226] border border-slate-800 hover:border-cyan-500/60 text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" />
              Back to Home
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 flex items-center justify-center shrink-0">
                <ScanFace className="w-4 h-4 text-white" />
              </span>
              <span className="text-sm sm:text-base font-bold text-white truncate">
                INCORRUPT FaceAuth · Live Demo Verification
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <select
              value={voiceLang}
              onChange={(e) => setVoiceLang(e.target.value as VoiceLanguage)}
              aria-label="Voice guidance language"
              className="px-2.5 py-1.5 text-xs bg-[#0B1226] border border-slate-800 text-slate-200 rounded-lg focus:outline-none focus:border-cyan-400"
            >
              <option value="en">Voice: English</option>
              <option value="hi">Voice: हिन्दी</option>
              <option value="hinglish">Voice: Hinglish</option>
            </select>
            <button
              type="button"
              onClick={() => setVoiceEnabled((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#0B1226] border border-slate-800 hover:border-slate-700 text-slate-200 rounded-lg whitespace-nowrap shrink-0"
              aria-label={voiceEnabled ? 'Mute voice guidance' : 'Enable voice guidance'}
            >
              {voiceEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-500" />
              )}
              <span className="hidden sm:inline">{voiceEnabled ? 'Voice On' : 'Muted'}</span>
            </button>
            {isSignedIn && onOpenConsole && (
              <button
                type="button"
                onClick={() => {
                  stopCameraAndLoop(false);
                  onOpenConsole();
                }}
                className="px-3.5 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-lg whitespace-nowrap shrink-0"
              >
                Open Console
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-7xl mx-auto px-5 sm:px-6 py-8 lg:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Futuristic 3D Biometric Scanner HUD */}
          <section className="lg:col-span-7 bg-[#0B1226] border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
              <div className="flex items-center gap-2.5">
                <Fingerprint className="w-4 h-4 text-cyan-400" />
                <div>
                  <h1 className="text-base sm:text-lg font-bold text-white">
                    Public One-Time Face Verification Demo
                  </h1>
                  <p className="text-xs text-slate-400">
                    Real-time ResNet-34 + 478-landmark liveness check · Strictly 1 verification per person
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono border whitespace-nowrap ${
                  phase === 'verified'
                    ? 'bg-emerald-950/60 border-emerald-700/70 text-emerald-300'
                    : phase === 'already_verified'
                      ? 'bg-amber-950/60 border-amber-700/70 text-amber-300'
                      : phase === 'failed'
                        ? 'bg-red-950/60 border-red-700/70 text-red-300'
                        : cameraLive
                          ? 'bg-cyan-950/60 border-cyan-700/70 text-cyan-300'
                          : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                {phase === 'scanning'
                  ? 'LIVE CAMERA SCAN'
                  : phase === 'initializing'
                    ? 'STARTING SENSOR'
                    : phase === 'submitting'
                      ? 'VERIFYING UNIQUENESS'
                      : phase === 'verified'
                        ? 'VERIFIED'
                        : phase === 'already_verified'
                          ? 'ALREADY VERIFIED'
                          : phase === 'failed'
                            ? 'ACTION REQUIRED'
                            : 'STANDBY'}
              </span>
            </div>

            {/* Biometric Viewport */}
            <div className="relative aspect-[4/3] w-full rounded-xl bg-[#030610] border border-cyan-500/25 overflow-hidden flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover scale-x-[-1] transition-opacity duration-300 ${
                  cameraLive ? 'opacity-100' : 'opacity-20'
                }`}
              />

              {/* Concentric Animated Biometric Reticle HUD */}
              <svg
                viewBox="0 0 320 240"
                className="pointer-events-none absolute inset-0 w-full h-full"
                aria-hidden="true"
              >
                <g transform="translate(160, 120)">
                  <circle
                    r="86"
                    fill="none"
                    stroke="rgba(34,211,238,0.28)"
                    strokeWidth="1.2"
                    strokeDasharray="10 8"
                    className="animate-reticle-slow"
                  />
                  <circle
                    r="72"
                    fill="none"
                    stroke="rgba(59,130,246,0.35)"
                    strokeWidth="1"
                    strokeDasharray="4 6"
                    className="animate-reticle-reverse"
                  />
                  <ellipse
                    rx="58"
                    ry="74"
                    fill="none"
                    stroke={
                      frame?.faceCount === 1 && frame?.facePosition === 'centered'
                        ? 'rgba(16,185,129,0.75)'
                        : 'rgba(34,211,238,0.45)'
                    }
                    strokeWidth="1.8"
                  />
                </g>
              </svg>

              {/* Corner Brackets */}
              <div className="pointer-events-none absolute inset-4">
                <span className="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-cyan-400/75" />
                <span className="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-cyan-400/75" />
                <span className="absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 border-cyan-400/75" />
                <span className="absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 border-cyan-400/75" />
              </div>

              {/* Laser Scan Beam when live */}
              {phase === 'scanning' && (
                <div
                  className="pointer-events-none absolute inset-x-10 h-0.5 bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_16px_rgba(34,211,238,0.85)] animate-bio-scan"
                  aria-hidden="true"
                />
              )}

              {/* Standby / Submitting / Outcome Overlay */}
              {!cameraLive && (
                <div className="absolute inset-0 bg-[#030610]/88 backdrop-blur-xs flex items-center justify-center p-6">
                  {phase === 'submitting' && (
                    <div className="text-center space-y-3 max-w-sm">
                      <Loader2 className="w-10 h-10 text-cyan-400 animate-spin mx-auto" />
                      <div className="text-base font-bold text-white">
                        Verifying Liveness & 1:N Demo Uniqueness
                      </div>
                      <p className="text-xs text-slate-400">
                        Comparing encrypted 512-dim biometric vector inside isolated demo registry...
                      </p>
                    </div>
                  )}

                  {phase === 'verified' && outcome && (
                    <div className="text-center space-y-4 max-w-md animate-[fadeIn_0.3s_ease-out]">
                      <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center mx-auto">
                        <CheckCircle2 className="w-8 h-8 text-emerald-400" />
                      </div>
                      <div>
                        <div className="text-xs font-mono uppercase tracking-[0.16em] text-emerald-400">
                          Identity Enrolled & Verified
                        </div>
                        <h2 className="mt-1 text-xl font-bold text-white">
                          Face Verification Successful
                        </h2>
                        <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                          Your face passed layered active liveness and was enrolled once in the isolated demo registry.
                        </p>
                      </div>
                      <div className="bg-[#0B1226] border border-slate-800 rounded-xl p-3.5 text-left text-xs font-mono tabular-nums space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Verification Ref</span>
                          <span className="text-cyan-300">{outcome.verificationRef}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Verified At</span>
                          <span className="text-slate-200">
                            {outcome.verifiedAt ? new Date(outcome.verifiedAt).toLocaleString() : 'Just now'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Quality / Liveness</span>
                          <span className="text-emerald-300">
                            {((outcome.qualityScore || 0) * 100).toFixed(0)}% /{' '}
                            {((outcome.livenessScore || 0) * 100).toFixed(0)}%
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-3">
                        <button
                          type="button"
                          onClick={startLiveVerification}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B1226] border border-slate-700 hover:border-cyan-500 text-slate-200 rounded-lg"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
                          Test Duplicate Guard
                        </button>
                        <button
                          type="button"
                          onClick={onBackHome}
                          className="px-4 py-2 text-xs font-semibold bg-gradient-to-r from-blue-600 to-cyan-500 text-white rounded-lg"
                        >
                          Back to Home
                        </button>
                      </div>
                    </div>
                  )}

                  {phase === 'already_verified' && outcome && (
                    <div className="text-center space-y-4 max-w-md animate-[fadeIn_0.3s_ease-out]">
                      <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/50 flex items-center justify-center mx-auto shadow-[0_0_24px_rgba(245,158,11,0.2)]">
                        <ShieldAlert className="w-9 h-9 text-amber-400" />
                      </div>
                      <div>
                        <div className="inline-block px-2.5 py-0.5 rounded-md bg-amber-950/70 border border-amber-700/70 text-[11px] font-mono uppercase tracking-[0.14em] text-amber-300">
                          Status: Already Verified
                        </div>
                        <h2 className="mt-2 text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                          YOUR FACE IS ALREADY VERIFIED!
                        </h2>
                        <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                          Each person can complete the public live demo verification only once. Duplicate verifications are blocked unless an INCORRUPT PRIVATE LIMITED Super Admin deletes your demo record.
                        </p>
                      </div>
                      <div className="bg-[#0B1226] border border-amber-800/40 rounded-xl p-3.5 text-left text-xs font-mono tabular-nums space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Verification Status</span>
                          <span className="text-amber-300 font-semibold">Already Verified</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Verified Date</span>
                          <span className="text-slate-200">
                            {outcome.verifiedAt ? new Date(outcome.verifiedAt).toLocaleString() : 'Recorded'}
                          </span>
                        </div>
                        {outcome.verificationRef && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Demo Ref ID</span>
                            <span className="text-slate-300">{outcome.verificationRef}</span>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-3">
                        <button
                          type="button"
                          onClick={onContactSupport}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white rounded-lg"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          Contact Support
                        </button>
                        <button
                          type="button"
                          onClick={onBackHome}
                          className="px-4 py-2 text-xs font-semibold bg-[#0B1226] border border-slate-700 hover:border-slate-500 text-slate-200 rounded-lg"
                        >
                          Back to Home
                        </button>
                      </div>
                    </div>
                  )}

                  {phase === 'failed' && (
                    <div className="text-center space-y-4 max-w-md">
                      <div className="w-14 h-14 rounded-2xl bg-red-500/15 border border-red-500/40 flex items-center justify-center mx-auto">
                        <AlertTriangle className="w-8 h-8 text-red-400" />
                      </div>
                      <div>
                        <div className="text-xs font-mono uppercase tracking-[0.14em] text-red-400">
                          {outcome?.errorCode || 'VERIFICATION_INCOMPLETE'}
                        </div>
                        <h2 className="mt-1 text-lg font-bold text-white">
                          Verification Did Not Complete
                        </h2>
                        <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                          {cameraError || outcome?.message || 'Please check lighting and camera permissions and retry.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={startLiveVerification}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-gradient-to-r from-blue-600 to-cyan-500 text-white rounded-xl"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Retry Live Verification
                      </button>
                    </div>
                  )}

                  {phase === 'ready' && (
                    <div className="text-center space-y-3 max-w-sm">
                      <div className="w-12 h-12 rounded-2xl bg-blue-600/15 border border-cyan-500/35 flex items-center justify-center mx-auto">
                        <Camera className="w-6 h-6 text-cyan-400" />
                      </div>
                      <div className="text-sm font-semibold text-white">
                        Front Camera Biometric Scanner Standby
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Accept the biometric consent notice and click Start Live Face Verification to activate camera + liveness guidance.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Live Subtitle Prompt Banner */}
            <div className="rounded-xl bg-[#030610] border border-slate-800 px-4 py-3 flex items-center gap-3">
              <Volume2 className="w-4 h-4 text-cyan-400 shrink-0" />
              <p className="text-xs text-slate-200 leading-relaxed">{subtitle}</p>
            </div>

            {/* Live Sensor Telemetry Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
              <div className="bg-[#030610] border border-slate-800/80 rounded-xl p-3">
                <div className="text-slate-500 font-sans text-[11px]">Faces Detected</div>
                <div className="mt-1 font-semibold text-white">{frame ? frame.faceCount : 0}</div>
              </div>
              <div className="bg-[#030610] border border-slate-800/80 rounded-xl p-3">
                <div className="text-slate-500 font-sans text-[11px]">Alignment</div>
                <div className="mt-1 font-semibold text-cyan-300">
                  {frame ? frame.facePosition.replace('_', ' ') : '—'}
                </div>
              </div>
              <div className="bg-[#030610] border border-slate-800/80 rounded-xl p-3">
                <div className="text-slate-500 font-sans text-[11px]">Neural Model</div>
                <div className={`mt-1 font-semibold ${neuralModelActive === true ? 'text-emerald-300' : neuralModelActive === false ? 'text-red-300' : 'text-slate-300'}`}>
                  {neuralModelActive === true
                    ? 'ResNet-34 Active'
                    : neuralModelActive === false
                      ? 'Unavailable'
                      : 'On Start'}
                </div>
              </div>
              <div className="bg-[#030610] border border-slate-800/80 rounded-xl p-3">
                <div className="text-slate-500 font-sans text-[11px]">Sharpness</div>
                <div className="mt-1 font-semibold text-emerald-300">
                  {frame ? `${(frame.sharpness * 100).toFixed(0)}%` : '—'}
                </div>
              </div>
            </div>
          </section>

          {/* Right Column: Consent Gate + Liveness Challenge Progress + Policy */}
          <aside className="lg:col-span-5 space-y-5">
            {/* Explicit Biometric Consent Card */}
            <div className="bg-[#0B1226] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.14em] text-cyan-400">
                <ShieldCheck className="w-4 h-4" />
                Biometric Consent & Isolation Notice
              </div>

              <div className="text-xs text-slate-300 leading-relaxed space-y-2">
                <p>
                  This live public demo uses real-time MediaPipe 478-point landmark tracking and ResNet-34 512-dim encrypted embeddings.
                </p>
                <ul className="space-y-1.5 text-slate-400 list-disc list-inside">
                  <li>Raw camera frames are processed transiently and never saved.</li>
                  <li>Your encrypted facial template is isolated from all client production databases.</li>
                  <li>
                    <strong className="text-slate-200">One-Time Rule:</strong> Each identifiable person can verify only once unless cleared by a Super Admin.
                  </li>
                </ul>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#030610] border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => {
                    setConsentAccepted(e.target.checked);
                    if (e.target.checked) setCameraError('');
                  }}
                  disabled={cameraLive || phase === 'submitting'}
                  className="mt-0.5 rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                />
                <span className="text-xs text-slate-200 leading-relaxed">
                  I consent to live facial liveness checks and AES-256-GCM encrypted duplicate-prevention template storage for this public demo.
                </span>
              </label>

              {cameraError && (
                <div className="p-3 rounded-xl bg-red-950/60 border border-red-800/70 text-xs text-red-300">
                  {cameraError}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                {!cameraLive ? (
                  <button
                    type="button"
                    disabled={!consentAccepted || phase === 'submitting'}
                    onClick={startLiveVerification}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-xs font-semibold bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 disabled:opacity-45 disabled:cursor-not-allowed text-white rounded-xl shadow-lg shadow-blue-600/20 transition-all"
                  >
                    <Camera className="w-4 h-4" />
                    {phase === 'submitting' ? 'Verifying...' : 'Start Live Face Verification'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      stopCameraAndLoop(false);
                      setPhase('ready');
                    }}
                    className="flex-1 px-5 py-3 text-xs font-semibold bg-red-950/70 border border-red-800 hover:bg-red-900/70 text-red-200 rounded-xl transition-colors"
                  >
                    Cancel Camera Session
                  </button>
                )}
              </div>
            </div>

            {/* Active Liveness Steps Checklist */}
            <div className="bg-[#0B1226] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white">Layered Liveness Sequence</h2>
                <span className="text-[11px] font-mono text-slate-400">
                  {livenessState
                    ? `${livenessState.completedIds.length}/${livenessState.challenges.length}`
                    : '5 steps'}
                </span>
              </div>

              <div className="space-y-2">
                {(livenessState?.challenges || [
                  { id: 'look_straight', label: 'Look Straight', status: 'pending' },
                  { id: 'turn_left', label: 'Turn Head Left', status: 'pending' },
                  { id: 'turn_right', label: 'Turn Head Right', status: 'pending' },
                  { id: 'blink', label: 'Blink Eyes', status: 'pending' },
                  { id: 'return_center', label: 'Return Center', status: 'pending' },
                ]).map((ch, idx) => (
                  <div
                    key={ch.id}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs ${
                      ch.status === 'passed'
                        ? 'bg-emerald-950/35 border-emerald-700/60 text-emerald-200'
                        : ch.status === 'active'
                          ? 'bg-cyan-950/45 border-cyan-500/70 text-white'
                          : ch.status === 'failed'
                            ? 'bg-red-950/45 border-red-700/70 text-red-200'
                            : 'bg-[#030610] border-slate-800/80 text-slate-400'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-[11px] text-slate-500">0{idx + 1}</span>
                      <span className="font-medium">{ch.label}</span>
                    </div>
                    <span className="font-mono text-[11px] uppercase">
                      {ch.status === 'passed'
                        ? 'Passed'
                        : ch.status === 'active'
                          ? 'Active'
                          : ch.status === 'failed'
                            ? 'Failed'
                            : 'Queued'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
