import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  MapPin,
  ShieldCheck,
  UserPlus,
  ScanFace,
  AlertTriangle,
  CheckCircle2,
  Square,
  RefreshCw,
  Volume2,
  VolumeX,
  Play,
  Pause,
  RotateCcw,
  Trash2,
  Users,
  BarChart3,
  Database,
  Search,
  Check,
  Edit3,
  SwitchCamera,
  Headphones,
  Wifi,
  KeyRound,
  CopyCheck,
} from 'lucide-react';
import {
  FaceAuthWebEngine,
  enumerateVideoCameras,
  localCosineSimilarity,
  localEvaluateBiometricMatch,
  pickPreferredFrontCamera,
  type FrameAnalysis,
} from '../../sdk/web/faceAuthWeb';
import { VoiceGuidanceEngine, type VoiceLanguage, type VoicePromptKey } from '../../sdk/web/voiceGuidance';
import {
  LivenessChallengeStateMachine,
  buildRandomizedChallenges,
  type ChallengeType,
  type LivenessMachineState,
} from '../../sdk/web/livenessStateMachine';
import { useAuth } from '../context/AuthContext';

type LabSubTab = 'studio' | 'users' | 'history' | 'data';
type LabMode = 'local' | 'backend';

interface LocalTemplateRecord {
  externalUserId: string;
  fullName: string;
  embedding: number[];
  qualityScore: number;
  enrolledAt: string;
}

interface LocalSessionRecord {
  id: string;
  externalUserId: string;
  mode: 'local';
  sessionType: 'enroll' | 'verify';
  similarityScore: number | null;
  livenessPassed: boolean;
  gpsPassed: boolean;
  gpsStatus: string;
  status: 'passed' | 'failed' | 'blocked';
  errorCode: string;
  durationMs: number;
  createdAt: string;
}

interface TestingLabProps {
  apps: Array<{
    id: number;
    name: string;
    gpsEnabled?: boolean;
    gpsRequired: boolean;
    geofenceLat?: number | null;
    geofenceLng?: number | null;
    geofenceRadiusM?: number;
    gpsAccuracyThresholdM?: number;
    livenessMode: string;
    requiredChallenges?: string[];
    voiceLanguage?: string;
    matchThreshold?: number;
  }>;
  licenses: Array<{ appId: number; licenseKey: string; status: string }>;
}

const POSITION_TEXT: Record<string, string> = {
  centered: 'Face centered cleanly inside guide',
  too_far: 'Move closer to camera',
  too_close: 'Move slightly back from camera',
  too_high: 'Move slightly down',
  too_low: 'Move slightly up',
  too_left: 'Center horizontally',
  too_right: 'Center horizontally',
  no_face: 'No face detected',
};

const RESOLUTION_PRESETS: Record<string, { w: number; h: number }> = {
  '640x480': { w: 640, h: 480 },
  '1280x720': { w: 1280, h: 720 },
  '1920x1080': { w: 1920, h: 1080 },
};

export function TestingLab({ apps = [], licenses = [] }: TestingLabProps) {
  const { apiFetch } = useAuth();

  const [subTab, setSubTab] = useState<LabSubTab>('studio');
  const [labMode, setLabMode] = useState<LabMode>('local');

  // Credentials & App Policy
  const [selectedAppId, setSelectedAppId] = useState<number>(apps[0]?.id || 0);
  const [apiKey, setApiKey] = useState('');
  const [licenseKey, setLicenseKey] = useState(licenses[0]?.licenseKey || '');
  const [externalUserId, setExternalUserId] = useState('qa_user_101');
  const [fullNameInput, setFullNameInput] = useState('QA Test Subject');
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [matchThreshold, setMatchThreshold] = useState(0.78);

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<FaceAuthWebEngine | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [resolutionKey, setResolutionKey] = useState<string>('640x480');
  const [cameraPermission, setCameraPermission] = useState<'prompt' | 'granted' | 'denied'>('prompt');
  const [cameraActive, setCameraActive] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [neuralReady, setNeuralReady] = useState(false);
  const [analysis, setAnalysis] = useState<FrameAnalysis | null>(null);
  const [fps, setFps] = useState(0);
  const fpsCounterRef = useRef<{ frames: number; lastTs: number }>({ frames: 0, lastTs: performance.now() });

  // Voice Guidance state
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voiceLang, setVoiceLang] = useState<VoiceLanguage>('en');
  const [voiceVolume, setVoiceVolume] = useState(0.95);
  const [voiceRate, setVoiceRate] = useState(1.0);
  const [subtitleText, setSubtitleText] = useState('Ready. Click Start Guided Verification or Start Camera.');
  const [voiceQueueState, setVoiceQueueState] = useState({ isSpeaking: false, currentText: '', queueLength: 0 });
  const [showVoiceTester, setShowVoiceTester] = useState(false);
  const voiceRef = useRef<VoiceGuidanceEngine | null>(null);

  // GPS state
  const [gpsEnabled, setGpsEnabled] = useState(true);
  const [gpsRequired, setGpsRequired] = useState(false);
  const [gpsState, setGpsState] = useState<{
    status: 'idle' | 'capturing' | 'captured' | 'denied' | 'unavailable' | 'disabled';
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
    timestampMs?: number;
  }>({ status: 'idle' });

  // Liveness State Machine
  const machineRef = useRef<LivenessChallengeStateMachine>(new LivenessChallengeStateMachine());
  const [livenessState, setLivenessState] = useState<LivenessMachineState>(() =>
    machineRef.current.getState()
  );
  const [guidedFlowPhase, setGuidedFlowPhase] = useState<
    'idle' | 'camera_gps' | 'positioning' | 'liveness' | 'verifying' | 'passed' | 'failed'
  >('idle');
  const guidedActionRef = useRef<'enroll' | 'verify'>('verify');
  const guidedRunningRef = useRef<boolean>(false);
  const flowStartedAtRef = useRef<number>(0);
  const latestAnalysisRef = useRef<FrameAnalysis | null>(null);
  const latestGpsRef = useRef<typeof gpsState>({ status: 'idle' });
  const centeredStreakRef = useRef<number>(0);

  // Local Testing Mode store (completely separate from backend & production)
  const [localTemplates, setLocalTemplates] = useState<Record<string, LocalTemplateRecord>>({});
  const [localSessions, setLocalSessions] = useState<LocalSessionRecord[]>([]);

  // Backend Testing Lab Data
  const [testUsersList, setTestUsersList] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userEnrolledFilter, setUserEnrolledFilter] = useState('all');
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [userHistoryModal, setUserHistoryModal] = useState<any>(null);

  const [newUserFullName, setNewUserFullName] = useState('');
  const [newUserExtId, setNewUserExtId] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserDept, setNewUserDept] = useState('QA Engineering');

  const [backendSessions, setBackendSessions] = useState<any[]>([]);
  const [perfRecords, setPerfRecords] = useState<any[]>([]);
  const [labConfig, setLabConfig] = useState<any>(null);

  // Result & Reset UI
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastResult, setLastResult] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetPhrase, setResetPhrase] = useState('');

  // Initialize Voice Guidance instance once
  useEffect(() => {
    voiceRef.current = new VoiceGuidanceEngine({
      language: voiceLang,
      enabled: voiceEnabled,
      volume: voiceVolume,
      rate: voiceRate,
      onSubtitle: (text) => setSubtitleText(text),
      onQueueChange: (q) => setVoiceQueueState(q),
    });
    return () => {
      stopCamera();
      voiceRef.current?.dispose();
      engineRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    voiceRef.current?.updateConfig({
      language: voiceLang,
      enabled: voiceEnabled,
      volume: voiceVolume,
      rate: voiceRate,
    });
  }, [voiceLang, voiceEnabled, voiceVolume, voiceRate]);

  useEffect(() => {
    const app = apps.find((a) => a.id === selectedAppId);
    if (app) {
      setMatchThreshold(app.matchThreshold ?? 0.78);
      setGpsEnabled(app.gpsEnabled ?? true);
      setGpsRequired(app.gpsRequired ?? false);
      if (app.voiceLanguage === 'en' || app.voiceLanguage === 'hi' || app.voiceLanguage === 'hinglish') {
        setVoiceLang(app.voiceLanguage);
      }
    }
    const matchedLic = licenses.find((l) => l.appId === selectedAppId);
    if (matchedLic) setLicenseKey(matchedLic.licenseKey);
  }, [selectedAppId, apps, licenses]);

  const loadLabData = useCallback(async () => {
    try {
      const [cfgRes, usersRes, sessRes, perfRes] = await Promise.all([
        apiFetch<any>('/api/portal/testing-lab/settings'),
        apiFetch<any>(
          `/api/portal/testing-lab/users?search=${encodeURIComponent(userSearch)}&enrolled=${userEnrolledFilter}`
        ),
        apiFetch<any>('/api/portal/testing-lab/sessions'),
        apiFetch<any>('/api/portal/testing-lab/performance'),
      ]);
      setLabConfig(cfgRes.config);
      setTestUsersList(usersRes.users || []);
      setBackendSessions(sessRes.sessions || []);
      setPerfRecords(perfRes.records || []);
    } catch {
      // ignore initial auth loading races
    }
  }, [apiFetch, userSearch, userEnrolledFilter]);

  useEffect(() => {
    loadLabData();
  }, [loadLabData]);

  const stopCamera = useCallback(() => {
    guidedRunningRef.current = false;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    voiceRef.current?.stopSpeechOnly();
  }, []);

  const captureGpsOnce = useCallback(async (enabled: boolean, required: boolean) => {
    if (!enabled) {
      const st = { status: 'disabled' as const };
      latestGpsRef.current = st;
      setGpsState(st);
      return st;
    }
    if (!navigator.geolocation) {
      const st = { status: 'unavailable' as const };
      latestGpsRef.current = st;
      setGpsState(st);
      return st;
    }
    setGpsState({ status: 'capturing' });
    return new Promise<typeof gpsState>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const st = {
            status: 'captured' as const,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy,
            timestampMs: pos.timestamp,
          };
          latestGpsRef.current = st;
          setGpsState(st);
          resolve(st);
        },
        (err) => {
          const st = { status: err.code === 1 ? ('denied' as const) : ('unavailable' as const) };
          latestGpsRef.current = st;
          setGpsState(st);
          if (required && err.code === 1) {
            voiceRef.current?.speak('gps_required_denied', { force: true });
          } else if (!required) {
            voiceRef.current?.speak('gps_optional_denied', { force: true });
          }
          resolve(st);
        },
        { enableHighAccuracy: true, timeout: 7000 }
      );
    });
  }, []);

  const executeFinalSubmission = useCallback(
    async (action: 'enroll' | 'verify', frame: FrameAnalysis, livenessSnapshot: LivenessMachineState) => {
      guidedRunningRef.current = false;
      setGuidedFlowPhase('verifying');
      voiceRef.current?.speak('verifying', { force: true });
      setBusy(true);
      setErrorMsg('');

      const tMatch0 = performance.now();
      const gpsCur = latestGpsRef.current;
      const gpsPayload =
        gpsEnabled && gpsCur.status === 'captured'
          ? {
              latitude: gpsCur.latitude,
              longitude: gpsCur.longitude,
              accuracyMeters: gpsCur.accuracyMeters,
              timestampMs: gpsCur.timestampMs,
              permissionStatus: 'granted' as const,
            }
          : {
              permissionStatus:
                gpsCur.status === 'denied' ? ('denied' as const) : ('unavailable' as const),
            };

      const totalDurationMs = Math.round(performance.now() - flowStartedAtRef.current);

      try {
        const captureEmbedding =
          (videoRef.current
            ? await engineRef.current?.extractCaptureEmbedding(videoRef.current, frame)
            : null) || frame.embedding;
        const neuralLoaded = Boolean(engineRef.current?.isNeuralModelReady());
        setNeuralReady(neuralLoaded);

        if (labMode === 'local') {
          // Real Local Testing Mode (512-dim ResNet-34 Neural + Hybrid subspace matching + liveness + GPS)
          if (!captureEmbedding) throw new Error('Face embedding unavailable.');
          if (gpsEnabled && gpsRequired && gpsCur.status !== 'captured') {
            voiceRef.current?.speak('fail_gps', { force: true });
            setGuidedFlowPhase('failed');
            throw new Error('GPS_LOCATION_REQUIRED: Location is required for this test.');
          }

          if (action === 'enroll') {
            if (!consentAccepted) throw new Error('CONSENT_REQUIRED: Explicit biometric consent is required.');
            const rec: LocalTemplateRecord = {
              externalUserId: externalUserId.trim(),
              fullName: fullNameInput.trim() || externalUserId.trim(),
              embedding: captureEmbedding,
              qualityScore: Number(((frame.luminance * 0.3 + frame.sharpness * 0.4 + 0.3)).toFixed(3)),
              enrolledAt: new Date().toISOString(),
            };
            setLocalTemplates((prev) => ({ ...prev, [rec.externalUserId]: rec }));
            const sess: LocalSessionRecord = {
              id: `loc-${Date.now()}`,
              externalUserId: rec.externalUserId,
              mode: 'local',
              sessionType: 'enroll',
              similarityScore: 1,
              livenessPassed: true,
              gpsPassed: true,
              gpsStatus: gpsCur.status,
              status: 'passed',
              errorCode: '',
              durationMs: totalDurationMs,
              createdAt: new Date().toISOString(),
            };
            setLocalSessions((prev) => [sess, ...prev]);
            setLastResult({
              enrolled: true,
              embeddingDim: captureEmbedding.length,
              matchingMode: neuralLoaded ? 'neural_hybrid_512' : 'hybrid_appearance_384',
              ...sess,
            });
            setStatusMsg(
              `Local template enrolled for ${rec.externalUserId} (${captureEmbedding.length}-dim ${
                neuralLoaded ? 'ResNet-34 Neural + Hybrid' : 'Geometry + HOG + LBP'
              } vector).`
            );
            setGuidedFlowPhase('passed');
            voiceRef.current?.speak('enroll_success', { force: true });
          } else {
            const enrolled = localTemplates[externalUserId.trim()];
            if (!enrolled) {
              voiceRef.current?.speak('fail_generic', { force: true });
              setGuidedFlowPhase('failed');
              throw new Error('TEMPLATE_NOT_FOUND: Enroll this test user in Local Mode first.');
            }
            const matchRes = localEvaluateBiometricMatch(captureEmbedding, enrolled.embedding, matchThreshold);
            const score = matchRes.similarityScore;
            const verified = matchRes.verified;
            const sess: LocalSessionRecord = {
              id: `loc-${Date.now()}`,
              externalUserId: enrolled.externalUserId,
              mode: 'local',
              sessionType: 'verify',
              similarityScore: score,
              livenessPassed: true,
              gpsPassed: true,
              gpsStatus: gpsCur.status,
              status: verified ? 'passed' : 'failed',
              errorCode: verified ? '' : 'FACE_MISMATCH',
              durationMs: totalDurationMs,
              createdAt: new Date().toISOString(),
            };
            setLocalSessions((prev) => [sess, ...prev]);
            setLastResult({
              mode: 'local',
              verified,
              similarityScore: score,
              threshold: matchThreshold,
              matchingMode: matchRes.mode,
              subspaces: matchRes.subspaces,
              rejectionReason: matchRes.rejectionReason || undefined,
              challengesCompleted: livenessSnapshot.completedIds,
              gpsStatus: gpsCur.status,
              durationMs: totalDurationMs,
            });
            if (verified) {
              setStatusMsg(`Local Verification Passed (${(score * 100).toFixed(1)}% match · ${matchRes.mode}).`);
              setGuidedFlowPhase('passed');
              voiceRef.current?.speak('verified_success', { force: true });
            } else {
              setErrorMsg(
                `FACE_MISMATCH: ${matchRes.rejectionReason || `Similarity ${(score * 100).toFixed(1)}% < ${(matchThreshold * 100).toFixed(0)}%.`}`
              );
              setGuidedFlowPhase('failed');
              voiceRef.current?.speak('fail_face_mismatch', { force: true });
            }
          }
          const matchingMs = Number((performance.now() - tMatch0).toFixed(2));
          apiFetch('/api/portal/testing-lab/performance', {
            method: 'POST',
            body: JSON.stringify({
              mode: 'local',
              detectionMs: frame.detectionMs,
              embeddingMs: frame.embeddingMs,
              matchingMs,
              totalDurationMs,
              fps,
              cameraResolution: frame.resolution,
              platform: 'web',
            }),
          }).catch(() => {});
          return;
        }

        // Backend API Testing Mode (isolated test_users + test_face_templates)
        const endpoint = action === 'enroll' ? '/api/portal/testing-lab/enroll' : '/api/portal/testing-lab/verify';
        const appObj = apps.find((a) => a.id === selectedAppId);
        const bodyPayload = {
          externalUserId: externalUserId.trim(),
          fullName: fullNameInput.trim() || externalUserId.trim(),
          consentAccepted,
          embedding: captureEmbedding,
          apiKey: apiKey.trim() || undefined,
          licenseKey: licenseKey.trim() || undefined,
          matchThreshold,
          voiceLanguage: voiceLang,
          durationMs: totalDurationMs,
          gpsEnabled,
          gpsRequired,
          geofenceLat: appObj?.geofenceLat ?? null,
          geofenceLng: appObj?.geofenceLng ?? null,
          geofenceRadiusM: appObj?.geofenceRadiusM ?? 500,
          gpsAccuracyThresholdM: appObj?.gpsAccuracyThresholdM ?? 300,
          livenessMode: appObj?.livenessMode ?? 'layered',
          quality: {
            faceCount: frame.faceCount,
            luminance: frame.luminance,
            brightness: frame.brightness,
            sharpness: frame.sharpness,
            blurScore: frame.blurScore,
            faceAreaRatio: frame.faceAreaRatio,
            facePosition: frame.facePosition,
            occluded: frame.occluded,
          },
          liveness: {
            blinkDetected: livenessSnapshot.completedIds.includes('blink'),
            eyeOpenLeft: frame.eyeOpenLeft,
            eyeOpenRight: frame.eyeOpenRight,
            smileScore: frame.smileScore,
            headYawDeg: frame.headYawDeg,
            headPitchDeg: frame.headPitchDeg,
            headRollDeg: frame.headRollDeg,
            challengesCompleted: livenessSnapshot.completedIds,
            requiredChallenges: livenessSnapshot.challenges.map((c) => c.id),
            frameCount: Math.max(4, livenessSnapshot.frameCount),
            landmarkVariance: Math.max(0.0005, livenessSnapshot.landmarkVariance),
            textureVariance: frame.textureVariance,
            moireFlickerScore: frame.moireFlickerScore,
            boundaryContrast: frame.boundaryContrast,
            motionCorrelation: frame.motionCorrelation,
          },
          gps: gpsPayload,
        };

        const json = await apiFetch<any>(endpoint, {
          method: 'POST',
          body: JSON.stringify(bodyPayload),
        }).catch((err: unknown) => {
          throw err;
        });

        setLastResult(json);
        const matchingMs = Number((performance.now() - tMatch0).toFixed(2));
        apiFetch('/api/portal/testing-lab/performance', {
          method: 'POST',
          body: JSON.stringify({
            mode: 'backend',
            detectionMs: frame.detectionMs,
            embeddingMs: frame.embeddingMs,
            matchingMs,
            totalDurationMs,
            fps,
            cameraResolution: frame.resolution,
            platform: 'web',
          }),
        }).catch(() => {});

        if (action === 'enroll' && json.enrolled) {
          setStatusMsg(
            `Enrolled test user ${json.externalUserId} cleanly (${json.embeddingDim || 512}-dim AES-256-GCM).`
          );
          setGuidedFlowPhase('passed');
          voiceRef.current?.speak('enroll_success', { force: true });
        } else if (action === 'verify' && json.verified) {
          setStatusMsg(
            `Identity verified (${(json.similarityScore * 100).toFixed(1)}% >= ${(json.threshold * 100).toFixed(0)}%).`
          );
          setGuidedFlowPhase('passed');
          voiceRef.current?.speak('verified_success', { force: true });
        } else {
          setGuidedFlowPhase('failed');
          voiceRef.current?.speak('fail_generic', { force: true });
          setErrorMsg(json.message || json.errorCode || 'Verification failed');
        }
        await loadLabData();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Verification failed';
        setErrorMsg(msg);
        setGuidedFlowPhase('failed');
        const lower = msg.toLowerCase();
        if (lower.includes('expired') || lower.includes('revoked') || lower.includes('license')) {
          voiceRef.current?.speak('fail_license_expired', { force: true });
        } else if (lower.includes('mismatch') || lower.includes('not matched')) {
          voiceRef.current?.speak('fail_face_mismatch', { force: true });
        } else if (lower.includes('gps') || lower.includes('geofence') || lower.includes('location')) {
          voiceRef.current?.speak('fail_gps', { force: true });
        } else if (lower.includes('liveness') || lower.includes('spoof') || lower.includes('challenge')) {
          voiceRef.current?.speak('fail_liveness', { force: true });
        } else {
          voiceRef.current?.speak('fail_generic', { force: true });
        }
      } finally {
        setBusy(false);
      }
    },
    [
      apiFetch,
      apiKey,
      apps,
      consentAccepted,
      externalUserId,
      fps,
      fullNameInput,
      gpsEnabled,
      gpsRequired,
      labMode,
      licenseKey,
      loadLabData,
      localTemplates,
      matchThreshold,
      selectedAppId,
      voiceLang,
    ]
  );

  const startCameraStream = useCallback(
    async (overrideDeviceId?: string, overrideRes?: string) => {
      setErrorMsg('');
      setStatusMsg('Loading 478-landmark + ResNet-34 biometric models & camera...');
      try {
        if (!engineRef.current) engineRef.current = new FaceAuthWebEngine();
        await engineRef.current.loadModel();
        setModelReady(true);
        setNeuralReady(engineRef.current.isNeuralModelReady());

        const resCfg = RESOLUTION_PRESETS[overrideRes || resolutionKey] || RESOLUTION_PRESETS['640x480'];
        const deviceIdToUse = overrideDeviceId || selectedCameraId;

        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
        }

        const videoConstraint: MediaTrackConstraints = deviceIdToUse
          ? { deviceId: { exact: deviceIdToUse }, width: { ideal: resCfg.w }, height: { ideal: resCfg.h } }
          : { facingMode: 'user', width: { ideal: resCfg.w }, height: { ideal: resCfg.h } };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: false,
        });

        setCameraPermission('granted');
        streamRef.current = stream;

        const cams = await enumerateVideoCameras();
        setCameras(cams);
        if (!deviceIdToUse && cams.length > 0) {
          const preferred = pickPreferredFrontCamera(cams);
          if (preferred) setSelectedCameraId(preferred);
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);
        setStatusMsg('Camera active.');

        const tick = () => {
          if (!videoRef.current || !engineRef.current || videoRef.current.readyState < 2) {
            rafRef.current = requestAnimationFrame(tick);
            return;
          }
          try {
            const res = engineRef.current.analyzeVideoFrame(videoRef.current, performance.now());
            latestAnalysisRef.current = res;
            setAnalysis(res);

            // FPS counter
            fpsCounterRef.current.frames += 1;
            const now = performance.now();
            if (now - fpsCounterRef.current.lastTs >= 1000) {
              setFps(Math.round((fpsCounterRef.current.frames * 1000) / (now - fpsCounterRef.current.lastTs)));
              fpsCounterRef.current.frames = 0;
              fpsCounterRef.current.lastTs = now;
            }

            // Guided Verification State Machine progression
            if (guidedRunningRef.current) {
              const mach = machineRef.current;
              const machState = mach.getState();

              if (machState.status === 'idle') {
                // Positioning phase before starting active liveness
                if (res.faceCount === 0) {
                  centeredStreakRef.current = 0;
                  voiceRef.current?.speak('no_face');
                } else if (res.faceCount > 1) {
                  centeredStreakRef.current = 0;
                  voiceRef.current?.speak('multi_face');
                } else if (res.luminance < 0.2) {
                  centeredStreakRef.current = 0;
                  voiceRef.current?.speak('low_light');
                } else if (res.sharpness < 0.28) {
                  centeredStreakRef.current = 0;
                  voiceRef.current?.speak('blurry');
                } else if (res.facePosition !== 'centered') {
                  centeredStreakRef.current = 0;
                  voiceRef.current?.speak(res.facePosition as VoicePromptKey);
                } else {
                  centeredStreakRef.current += 1;
                  if (centeredStreakRef.current >= 5) {
                    const pool =
                      apps.find((a) => a.id === selectedAppId)?.requiredChallenges ||
                      labConfig?.defaultChallenges;
                    const seq = buildRandomizedChallenges(pool);
                    mach.start(seq);
                    setLivenessState(mach.getState());
                    setGuidedFlowPhase('liveness');
                    voiceRef.current?.speak(seq[0] as VoicePromptKey, { force: true });
                  } else {
                    voiceRef.current?.speak('centered');
                  }
                }
              } else if (machState.status === 'running') {
                const evt = mach.processFrame(res);
                const nextState = mach.getState();
                setLivenessState(nextState);

                if (evt.advancedTo) {
                  voiceRef.current?.speak(evt.advancedTo as VoicePromptKey, { force: true });
                } else if (evt.retriedChallenge) {
                  voiceRef.current?.speak('challenge_failed', { force: true });
                  setTimeout(() => {
                    if (guidedRunningRef.current) {
                      voiceRef.current?.speak(evt.retriedChallenge as VoicePromptKey, { force: true });
                    }
                  }, 1800);
                } else if (evt.failedAll) {
                  guidedRunningRef.current = false;
                  setGuidedFlowPhase('failed');
                  setErrorMsg(nextState.failureReason || 'Liveness verification failed.');
                  voiceRef.current?.speak('fail_liveness', { force: true });
                } else if (evt.completedAll) {
                  executeFinalSubmission(guidedActionRef.current, res, nextState);
                }
              }
            }

            // Render bounding box, positioning guide, and 478 landmarks
            if (canvasRef.current && videoRef.current) {
              const canvas = canvasRef.current;
              canvas.width = videoRef.current.videoWidth || 640;
              canvas.height = videoRef.current.videoHeight || 480;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.clearRect(0, 0, canvas.width, canvas.height);

                // Positioning oval guide
                ctx.save();
                ctx.strokeStyle =
                  res.faceCount === 1 && res.facePosition === 'centered'
                    ? 'rgba(16, 185, 129, 0.85)'
                    : 'rgba(148, 163, 184, 0.65)';
                ctx.lineWidth = 2;
                ctx.setLineDash([6, 6]);
                ctx.beginPath();
                ctx.ellipse(
                  canvas.width / 2,
                  canvas.height / 2,
                  canvas.width * 0.21,
                  canvas.height * 0.36,
                  0,
                  0,
                  Math.PI * 2
                );
                ctx.stroke();
                ctx.restore();

                if (res.bbox) {
                  ctx.strokeStyle = res.faceCount === 1 ? '#2563eb' : '#dc2626';
                  ctx.lineWidth = 2;
                  ctx.strokeRect(
                    res.bbox.x * canvas.width,
                    res.bbox.y * canvas.height,
                    res.bbox.width * canvas.width,
                    res.bbox.height * canvas.height
                  );
                }

                if (res.landmarks) {
                  ctx.fillStyle = res.faceCount === 1 ? '#3b82f6' : '#ef4444';
                  for (let i = 0; i < res.landmarks.length; i += 2) {
                    const pt = res.landmarks[i];
                    ctx.fillRect(pt.x * canvas.width - 1, pt.y * canvas.height - 1, 2, 2);
                  }
                }
              }
            }
          } catch {
            // ignore transient decode error
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
        return true;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Camera permission or vision initialization failed.';
        if (/denied|notallowed/i.test(msg)) {
          setCameraPermission('denied');
        }
        setErrorMsg(msg);
        setStatusMsg('');
        return false;
      }
    },
    [apps, executeFinalSubmission, labConfig, resolutionKey, selectedAppId, selectedCameraId]
  );

  const startGuidedVerification = async (action: 'enroll' | 'verify') => {
    setErrorMsg('');
    setStatusMsg('');
    setLastResult(null);
    guidedActionRef.current = action;
    flowStartedAtRef.current = performance.now();
    centeredStreakRef.current = 0;

    machineRef.current = new LivenessChallengeStateMachine({
      maxRetries: labConfig?.maxChallengeRetries ?? 2,
      timeoutMs: labConfig?.challengeTimeoutMs ?? 12000,
    });
    setLivenessState(machineRef.current.getState());
    setGuidedFlowPhase('camera_gps');
    voiceRef.current?.speak('welcome', { force: true });

    // Capture GPS concurrently when enabled
    const gpsPromise = captureGpsOnce(gpsEnabled, gpsRequired);
    const camOk = cameraActive ? true : await startCameraStream();
    if (!camOk) {
      setGuidedFlowPhase('failed');
      return;
    }

    const gpsResult = await gpsPromise;
    if (gpsEnabled && gpsRequired && gpsResult.status !== 'captured') {
      setGuidedFlowPhase('failed');
      setErrorMsg('GPS verification failed: Location permission is required by policy.');
      return;
    }

    setGuidedFlowPhase('positioning');
    guidedRunningRef.current = true;
  };

  const handlePauseResume = () => {
    const st = machineRef.current.getState().status;
    if (st === 'running') {
      machineRef.current.pause();
      voiceRef.current?.stopSpeechOnly();
    } else if (st === 'paused') {
      machineRef.current.resume();
    }
    setLivenessState(machineRef.current.getState());
  };

  const handleSwitchCamera = async () => {
    if (cameras.length < 2) return;
    const idx = cameras.findIndex((c) => c.deviceId === selectedCameraId);
    const nextCam = cameras[(idx + 1) % cameras.length];
    if (nextCam) {
      setSelectedCameraId(nextCam.deviceId);
      if (cameraActive) {
        await startCameraStream(nextCam.deviceId);
      }
    }
  };

  const handleInitLicense = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!apiKey.trim() || !licenseKey.trim()) {
      setErrorMsg('Enter both your API Key (inc_dev_... / inc_live_...) and License Key to initialize the SDK.');
      return;
    }
    setBusy(true);
    try {
      const appObj = apps.find((a) => a.id === selectedAppId);
      const res = await fetch('/api/v1/sdk/init', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey.trim(),
          'X-License-Key': licenseKey.trim(),
          'X-SDK-Platform': 'web',
          ...(appObj ? { 'X-App-Id': String(appObj.id) } : {}),
        },
        body: JSON.stringify({
          sdkVersion: '2.4.0',
          deviceFingerprint: `web-lab-${navigator.userAgent.slice(0, 24)}`,
          deviceName: 'Testing Lab Browser',
        }),
      });
      const json = await res.json();
      setLastResult(json);
      if (!res.ok) {
        setErrorMsg(`${json.errorCode || 'INIT_FAILED'}: ${json.message || 'License initialization rejected.'}`);
      } else {
        setStatusMsg(`SDK Initialized cleanly for bound app "${json.policy?.appName}". Request ID: ${json.requestId}`);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to initialize license');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckConnection = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!apiKey.trim() || !licenseKey.trim()) {
      setErrorMsg('Provide API Key and License Key to check authenticated SDK connection.');
      return;
    }
    setBusy(true);
    try {
      const appObj = apps.find((a) => a.id === selectedAppId);
      const res = await fetch('/api/v1/sdk/license/validate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey.trim(),
          'X-License-Key': licenseKey.trim(),
          'X-SDK-Platform': 'web',
          ...(appObj ? { 'X-App-Id': String(appObj.id) } : {}),
        },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      setLastResult(json);
      if (!res.ok) {
        setErrorMsg(`${json.errorCode || 'CONNECTION_FAILED'}: ${json.message || 'Validation failed.'}`);
      } else {
        setStatusMsg(`Connection verified (${json.tier} · Bound to ${json.boundAppName} · Request ${json.requestId}).`);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Connection test failed');
    } finally {
      setBusy(false);
    }
  };

  const handleTestDuplicateFace = async () => {
    setErrorMsg('');
    setStatusMsg('');
    const frame = latestAnalysisRef.current;
    if (!cameraActive || !frame || frame.faceCount !== 1 || !frame.embedding) {
      setErrorMsg('Start the camera and center a single clear face before running 1:N Duplicate Face detection.');
      return;
    }

    setBusy(true);
    try {
      const cleanId = externalUserId.trim();
      const probeEmbedding =
        (videoRef.current
          ? await engineRef.current?.extractCaptureEmbedding(videoRef.current, frame)
          : null) || frame.embedding;

      if (labMode === 'local') {
        let bestMatch: { externalUserId: string; score: number } | null = null;
        for (const rec of Object.values(localTemplates)) {
          if (rec.externalUserId.toLowerCase() === cleanId.toLowerCase()) continue;
          const matchRes = localEvaluateBiometricMatch(probeEmbedding, rec.embedding, 0.88);
          if (matchRes.verified && (!bestMatch || matchRes.similarityScore > bestMatch.score)) {
            bestMatch = { externalUserId: rec.externalUserId, score: matchRes.similarityScore };
          }
        }
        if (bestMatch) {
          const prompt = voiceRef.current?.formatDuplicatePrompt('same_client', bestMatch.externalUserId) || '';
          voiceRef.current?.speakCustom(prompt, { force: true });
          setLastResult({
            mode: 'local',
            isDuplicate: true,
            existingExternalUserId: bestMatch.externalUserId,
            similarityScore: bestMatch.score,
            thresholdUsed: 0.88,
          });
          setErrorMsg(
            `DUPLICATE FACE DETECTED: Matches enrolled subject "${bestMatch.externalUserId}" (${(
              bestMatch.score * 100
            ).toFixed(1)}%).`
          );
        } else {
          setLastResult({
            mode: 'local',
            isDuplicate: false,
            scannedTemplates: Object.keys(localTemplates).length,
            thresholdUsed: 0.88,
          });
          setStatusMsg('No duplicate face found across Local Testing templates.');
        }
        return;
      }

      const json = await apiFetch<any>('/api/portal/testing-lab/duplicate-check', {
        method: 'POST',
        body: JSON.stringify({
          externalUserId: cleanId,
          embedding: probeEmbedding,
          threshold: 0.88,
        }),
      });
      setLastResult(json);
      if (json.isDuplicate) {
        const prompt =
          voiceRef.current?.formatDuplicatePrompt('same_client', json.existingExternalUserId) ||
          json.voicePrompts?.[voiceLang];
        if (prompt) voiceRef.current?.speakCustom(prompt, { force: true });
        setErrorMsg(
          `DUPLICATE FACE DETECTED: Matches Test User "${json.existingExternalUserId}" (${(
            json.similarityScore * 100
          ).toFixed(1)}% cosine similarity).`
        );
      } else {
        setStatusMsg(`Unique face confirmed across ${json.scannedTemplates} Testing Lab templates.`);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Duplicate face check failed');
    } finally {
      setBusy(false);
    }
  };

  // Compute current 11-step progress checklist
  const checklist = [
    { label: 'Camera Permission', done: cameraPermission === 'granted', active: guidedFlowPhase === 'camera_gps' },
    { label: 'GPS Policy Ready', done: !gpsEnabled || gpsState.status === 'captured' || (!gpsRequired && gpsState.status !== 'idle'), active: gpsState.status === 'capturing' },
    { label: 'Single Face Detected', done: Boolean(analysis && analysis.faceCount === 1), active: guidedFlowPhase === 'positioning' },
    { label: 'Face Centered & Clear', done: Boolean(analysis && analysis.facePosition === 'centered' && analysis.luminance >= 0.2), active: guidedFlowPhase === 'positioning' },
    ...livenessState.challenges.map((c) => ({
      label: c.label,
      done: c.status === 'passed',
      active: c.status === 'active',
    })),
    { label: 'Anti-Spoofing Gate', done: guidedFlowPhase === 'passed' || guidedFlowPhase === 'verifying', active: guidedFlowPhase === 'verifying' },
    { label: 'Biometric Match Result', done: guidedFlowPhase === 'passed', active: guidedFlowPhase === 'verifying' },
  ];

  const avgPerf =
    perfRecords.length > 0
      ? {
          detection: (perfRecords.reduce((s, r) => s + r.detectionMs, 0) / perfRecords.length).toFixed(1),
          embedding: (perfRecords.reduce((s, r) => s + r.embeddingMs, 0) / perfRecords.length).toFixed(1),
          fps: Math.round(perfRecords.reduce((s, r) => s + r.fps, 0) / perfRecords.length),
        }
      : null;

  return (
    <div className="bg-[#060B18] bio-grid-bg text-slate-100 border border-slate-800 rounded-2xl p-4 sm:p-6 shadow-2xl space-y-6">
      {/* Sub-navigation & Mode Switcher */}
      <div className="bg-[#0B1226] border border-cyan-500/20 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'studio', label: 'Live Verification Studio', icon: <ScanFace className="w-3.5 h-3.5" /> },
            { id: 'users', label: `Test Users (${testUsersList.length})`, icon: <Users className="w-3.5 h-3.5" /> },
            { id: 'history', label: 'Auth History & Telemetry', icon: <BarChart3 className="w-3.5 h-3.5" /> },
            { id: 'data', label: 'Delete & Reset Lab', icon: <Database className="w-3.5 h-3.5" /> },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id as LabSubTab)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-cyan-500 text-slate-950 font-semibold shadow-sm shadow-cyan-500/30'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-cyan-300'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">Environment:</span>
          <div className="inline-flex p-0.5 bg-[#030610] border border-slate-800 rounded-lg">
            <button
              onClick={() => setLabMode('local')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                labMode === 'local'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Local Testing Mode
            </button>
            <button
              onClick={() => setLabMode('backend')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                labMode === 'backend'
                  ? 'bg-blue-600/30 text-blue-200 border border-blue-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Backend API Mode
            </button>
          </div>
        </div>
      </div>

      {/* SUB-TAB 1: LIVE VERIFICATION STUDIO */}
      {subTab === 'studio' && (
        <div className="space-y-6">
          <div className="bg-[#0B1226] border border-cyan-500/20 rounded-xl p-5 sm:p-6 space-y-5">
            {/* Top Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <ScanFace className="w-4 h-4 text-cyan-400" />
                  Voice-Guided FaceAuth Testing Studio ({labMode === 'local' ? 'On-Device Local' : 'Backend Encrypted API'})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Auto Camera · 478 Landmarks ·{' '}
                  {neuralReady
                    ? 'ResNet-34 Neural + 512-dim Geometry/HOG/LBP'
                    : '512-dim Geometry + Tan-Triggs HOG + Uniform LBP'}{' '}
                  · Randomized Liveness · Multi-Language TTS · Auto GPS
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowVoiceTester((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#060B18] border border-slate-700 text-slate-200 hover:border-cyan-500/50 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Headphones className="w-3.5 h-3.5 text-cyan-400" />
                  Test Voice
                </button>
                {!cameraActive ? (
                  <button
                    onClick={() => startCameraStream()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#060B18] border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/10 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Preview Camera
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => startCameraStream()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#060B18] border border-slate-700 text-slate-200 hover:border-cyan-500/50 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Restart
                    </button>
                    <button
                      onClick={stopCamera}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-red-600/90 hover:bg-red-600 text-white rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Square className="w-3.5 h-3.5" />
                      Stop
                    </button>
                  </>
                )}
                {cameras.length > 1 && (
                  <button
                    onClick={handleSwitchCamera}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#060B18] border border-slate-700 text-slate-200 hover:border-cyan-500/50 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <SwitchCamera className="w-3.5 h-3.5" />
                    Switch
                  </button>
                )}
              </div>
            </div>

            {showVoiceTester && (
              <div className="p-4 rounded-xl bg-[#060B18] border border-cyan-500/20 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">
                      Sequential Voice Queue Tester ({voiceLang.toUpperCase()})
                    </div>
                    <div className="text-slate-400 mt-0.5">
                      Each instruction awaits utterance completion (`onend`/`onerror`) without cutting off prior phrases.
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-cyan-300 tabular-nums">
                      Queue: {voiceQueueState.queueLength} · {voiceQueueState.isSpeaking ? 'Speaking' : 'Idle'}
                    </span>
                    <button
                      type="button"
                      onClick={() => voiceRef.current?.playTestSequence()}
                      className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold rounded-lg whitespace-nowrap shrink-0"
                    >
                      Play Full Sequence
                    </button>
                    <button
                      type="button"
                      onClick={() => voiceRef.current?.stopSpeechOnly()}
                      className="px-2.5 py-1.5 border border-slate-700 text-slate-300 hover:border-slate-500 rounded-lg"
                    >
                      Stop
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      'welcome',
                      'look_straight',
                      'turn_left',
                      'turn_right',
                      'blink',
                      'liveness_complete',
                      'verified_success',
                      'fail_generic',
                    ] as VoicePromptKey[]
                  ).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => voiceRef.current?.speak(k, { force: true })}
                      className="px-2.5 py-1 border border-slate-700 bg-[#0B1226] text-slate-200 rounded-md hover:border-cyan-500/50 font-mono"
                    >
                      {k}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const msg = voiceRef.current?.formatDuplicatePrompt('same_client', 'emp_1042');
                      if (msg) voiceRef.current?.speakCustom(msg, { force: true });
                    }}
                    className="px-2.5 py-1 border border-amber-500/50 bg-amber-950/30 text-amber-300 rounded-md font-mono"
                  >
                    duplicate_warning
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Live 3D HUD Camera + Subtitles + Telemetry */}
              <div className="lg:col-span-7 space-y-4">
                <div className="relative bg-[#030610] rounded-xl overflow-hidden aspect-video border border-cyan-500/30 shadow-inner flex items-center justify-center">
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

                  {/* Futuristic Concentric Reticle HUD Overlay */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="relative w-52 h-52 sm:w-64 sm:h-64 flex items-center justify-center">
                      <div className="absolute inset-0 rounded-full border border-dashed border-cyan-400/25 animate-reticle-slow" />
                      <div className="absolute inset-4 rounded-full border border-dotted border-blue-400/30 animate-reticle-reverse" />
                    </div>
                  </div>

                  {/* Corner Targeting Brackets */}
                  <div className="pointer-events-none absolute top-3 left-3 w-5 h-5 border-t-2 border-l-2 border-cyan-400/70" />
                  <div className="pointer-events-none absolute top-3 right-3 w-5 h-5 border-t-2 border-r-2 border-cyan-400/70" />
                  <div className="pointer-events-none absolute bottom-3 left-3 w-5 h-5 border-b-2 border-l-2 border-cyan-400/70" />
                  <div className="pointer-events-none absolute bottom-3 right-3 w-5 h-5 border-b-2 border-r-2 border-cyan-400/70" />

                  {/* Animated Laser Scan Beam when camera is live */}
                  {cameraActive && (
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-cyan-400 to-transparent opacity-80 shadow-[0_0_16px_rgba(34,211,238,0.8)] animate-bio-scan" />
                  )}

                  {!cameraActive && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 p-6 text-center bg-[#030610]/70 backdrop-blur-[2px]">
                      <div className="w-12 h-12 rounded-full border border-cyan-500/40 bg-cyan-500/10 flex items-center justify-center mb-3">
                        <ScanFace className="w-6 h-6 text-cyan-400" />
                      </div>
                      <p className="text-sm font-semibold text-white">Optical Biometric Sensor Standby</p>
                      <p className="text-xs text-slate-400 mt-1 max-w-sm">
                        Camera & GPS permissions are used solely for live face verification, anti-spoofing, and optional location checks during your test session.
                      </p>
                    </div>
                  )}
                  {cameraActive && (
                    <div className="absolute top-3 left-9 px-2.5 py-1 rounded-md bg-[#030610]/85 border border-cyan-500/30 text-cyan-200 text-xs font-mono">
                      {analysis ? POSITION_TEXT[analysis.facePosition] : 'Initializing...'} · {fps} FPS
                    </div>
                  )}
                </div>

                {/* Live Voice Guidance Subtitles Bar */}
                <div className="p-3.5 rounded-lg bg-[#060B18] border border-cyan-500/20 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {voiceEnabled ? (
                      <Volume2 className="w-4 h-4 shrink-0 text-cyan-400" />
                    ) : (
                      <VolumeX className="w-4 h-4 shrink-0 text-slate-500" />
                    )}
                    <p className="text-xs font-medium text-slate-100 truncate">
                      {subtitleText}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {voiceQueueState.queueLength > 0 && (
                      <span className="text-[11px] font-mono text-cyan-400 tabular-nums">
                        +{voiceQueueState.queueLength} queued
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => voiceRef.current?.repeatLast()}
                      className="text-xs text-cyan-400 hover:underline font-medium whitespace-nowrap"
                    >
                      Repeat
                    </button>
                  </div>
                </div>

                {/* Camera / Voice / GPS Selector Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-400 mb-1">Camera & Resolution</label>
                    <div className="flex gap-1.5">
                      <select
                        value={selectedCameraId}
                        onChange={(e) => {
                          setSelectedCameraId(e.target.value);
                          if (cameraActive) startCameraStream(e.target.value);
                        }}
                        className="flex-1 min-w-0 px-2 py-1.5 bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
                      >
                        {cameras.length === 0 ? (
                          <option value="">Default Front Camera</option>
                        ) : (
                          cameras.map((c, idx) => (
                            <option key={c.deviceId || idx} value={c.deviceId}>
                              {c.label || `Camera ${idx + 1}`}
                            </option>
                          ))
                        )}
                      </select>
                      <select
                        value={resolutionKey}
                        onChange={(e) => {
                          setResolutionKey(e.target.value);
                          if (cameraActive) startCameraStream(undefined, e.target.value);
                        }}
                        className="px-2 py-1.5 font-mono bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
                      >
                        <option value="640x480">480p</option>
                        <option value="1280x720">720p</option>
                        <option value="1920x1080">1080p</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">Voice Language & Audio</label>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={voiceLang}
                        onChange={(e) => setVoiceLang(e.target.value as VoiceLanguage)}
                        className="flex-1 px-2 py-1.5 bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
                      >
                        <option value="en">English</option>
                        <option value="hi">Hindi (हिन्दी)</option>
                        <option value="hinglish">Hinglish</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setVoiceEnabled((v) => !v)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
                          voiceEnabled
                            ? 'border-cyan-500/60 text-cyan-300 bg-cyan-500/10'
                            : 'border-slate-700 text-slate-400 bg-[#060B18]'
                        }`}
                      >
                        {voiceEnabled ? 'Voice On' : 'Muted'}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">Voice Volume / Speed</label>
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={voiceVolume}
                        onChange={(e) => setVoiceVolume(Number(e.target.value))}
                        className="w-1/2 accent-cyan-400"
                        title="Volume"
                      />
                      <input
                        type="range"
                        min="0.7"
                        max="1.3"
                        step="0.1"
                        value={voiceRate}
                        onChange={(e) => setVoiceRate(Number(e.target.value))}
                        className="w-1/2 accent-cyan-400"
                        title="Speed"
                      />
                    </div>
                  </div>
                </div>

                {/* Live Biometric & Anti-Spoofing Telemetry */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
                  <div className="p-2.5 rounded-lg bg-[#060B18] border border-slate-800">
                    <div className="text-slate-400">Faces · Area</div>
                    <div className="font-semibold mt-0.5 text-cyan-200">
                      {analysis ? `${analysis.faceCount} · ${(analysis.faceAreaRatio * 100).toFixed(0)}%` : '0 · 0%'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#060B18] border border-slate-800">
                    <div className="text-slate-400">Light · Blur</div>
                    <div className="font-semibold mt-0.5 text-cyan-200">
                      {analysis ? `${analysis.luminance} · ${analysis.blurScore}` : '0.00 · 0.00'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#060B18] border border-slate-800">
                    <div className="text-slate-400">Yaw / Pitch / Roll</div>
                    <div className="font-semibold mt-0.5 text-cyan-200">
                      {analysis
                        ? `${analysis.headYawDeg}° / ${analysis.headPitchDeg}° / ${analysis.headRollDeg}°`
                        : '0° / 0° / 0°'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#060B18] border border-slate-800">
                    <div className="text-slate-400">Texture · Moiré</div>
                    <div className="font-semibold mt-0.5 text-cyan-200">
                      {analysis ? `${analysis.textureVariance} · ${analysis.moireFlickerScore}` : '0.00 · 0.00'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column: Configuration, Controls & 11-Step Progress Tracker */}
              <div className="lg:col-span-5 space-y-4">
                <div className="space-y-3 text-xs">
                  {labMode === 'backend' && apps.length > 0 && (
                    <div>
                      <label className="block font-medium text-slate-300 mb-1">
                        Application Policy Preset
                      </label>
                      <select
                        value={selectedAppId}
                        onChange={(e) => setSelectedAppId(Number(e.target.value))}
                        className="w-full px-3 py-2 bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
                      >
                        {apps.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({a.livenessMode})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {labMode === 'backend' && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block font-medium text-slate-300 mb-1">
                            X-API-Key
                          </label>
                          <input
                            type="password"
                            value={apiKey}
                            onChange={(e) => setApiKey(e.target.value)}
                            placeholder="inc_dev_... or inc_live_..."
                            className="w-full px-2.5 py-2 font-mono bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-slate-300 mb-1">
                            X-License-Key
                          </label>
                          <input
                            value={licenseKey}
                            onChange={(e) => setLicenseKey(e.target.value)}
                            placeholder="INC-FREE-..."
                            className="w-full px-2.5 py-2 font-mono bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleInitLicense}
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#060B18] border border-slate-700 text-slate-200 hover:border-cyan-500/50 rounded-lg"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-cyan-400" />
                          Initialize License
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleCheckConnection}
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#060B18] border border-slate-700 text-slate-200 hover:border-emerald-500/50 rounded-lg"
                        >
                          <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                          Check API Connection
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-medium text-slate-300 mb-1">
                        Test User External ID
                      </label>
                      <input
                        value={externalUserId}
                        onChange={(e) => setExternalUserId(e.target.value)}
                        className="w-full px-2.5 py-2 font-mono bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-300 mb-1">
                        Match Threshold ({(matchThreshold * 100).toFixed(0)}%)
                      </label>
                      <input
                        type="range"
                        min="0.55"
                        max="0.95"
                        step="0.01"
                        value={matchThreshold}
                        onChange={(e) => setMatchThreshold(Number(e.target.value))}
                        className="w-full mt-2 accent-cyan-400"
                      />
                    </div>
                  </div>

                  {/* GPS Config */}
                  <div className="p-3 rounded-lg bg-[#060B18] border border-slate-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 font-medium cursor-pointer text-slate-200">
                        <input
                          type="checkbox"
                          checked={gpsEnabled}
                          onChange={(e) => setGpsEnabled(e.target.checked)}
                        />
                        <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                        Auto GPS Location
                      </label>
                      {gpsEnabled && (
                        <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-400">
                          <input
                            type="checkbox"
                            checked={gpsRequired}
                            onChange={(e) => setGpsRequired(e.target.checked)}
                          />
                          Require GPS
                        </label>
                      )}
                    </div>
                    <div className="text-slate-400 font-mono">
                      Status: <span className="text-cyan-200">{gpsState.status}</span>
                      {gpsState.latitude !== undefined &&
                        ` · ${gpsState.latitude.toFixed(5)}, ${gpsState.longitude?.toFixed(5)} (±${Math.round(
                          gpsState.accuracyMeters || 0
                        )}m)`}
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={consentAccepted}
                      onChange={(e) => setConsentAccepted(e.target.checked)}
                    />
                    Explicit Biometric Consent Granted
                  </label>
                </div>

                {/* Guided Workflow Action Buttons */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => startGuidedVerification('enroll')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold bg-slate-100 text-slate-950 hover:bg-white rounded-lg disabled:opacity-50 whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Guided Enroll
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => startGuidedVerification('verify')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-lg disabled:opacity-50 whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Guided Verify
                  </button>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleTestDuplicateFace}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-amber-500/40 bg-amber-950/20 text-amber-300 hover:bg-amber-950/40 rounded-lg disabled:opacity-50"
                >
                  <CopyCheck className="w-3.5 h-3.5" />
                  Test 1:N Duplicate Face Detection (Live Frame)
                </button>

                {/* Pause / Resume / Restart / Cancel */}
                {(guidedFlowPhase === 'positioning' || guidedFlowPhase === 'liveness') && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePauseResume}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-700 text-slate-200 rounded-lg"
                    >
                      {livenessState.status === 'paused' ? (
                        <>
                          <Play className="w-3 h-3" /> Resume
                        </>
                      ) : (
                        <>
                          <Pause className="w-3 h-3" /> Pause
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => startGuidedVerification(guidedActionRef.current)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-700 text-slate-200 rounded-lg"
                    >
                      <RotateCcw className="w-3 h-3" /> Restart
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stopCamera();
                        setGuidedFlowPhase('idle');
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-400 border border-red-500/40 rounded-lg"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {/* Verification Step Progress Tracker */}
                <div className="p-3.5 rounded-lg bg-[#060B18] border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-white">
                    <span>Verification Checklist</span>
                    <span className="font-mono text-slate-400">
                      Retries: {livenessState.retriesUsed}/{livenessState.maxRetries}
                    </span>
                  </div>
                  <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                    {checklist.map((step, i) => (
                      <div key={i} className="flex items-center justify-between text-xs">
                        <span
                          className={
                            step.done
                              ? 'text-emerald-400 font-medium'
                              : step.active
                                ? 'text-cyan-400 font-semibold'
                                : 'text-slate-400'
                          }
                        >
                          {i + 1}. {step.label}
                        </span>
                        <span className="font-mono text-[11px] text-slate-300">
                          {step.done ? 'PASS' : step.active ? 'ACTIVE' : 'WAIT'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Result & Advisories */}
            {(errorMsg || statusMsg) && (
              <div className="pt-4 border-t border-slate-800">
                {errorMsg && (
                  <div className="flex items-start gap-2 text-xs text-red-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                    <span>{errorMsg}</span>
                  </div>
                )}
                {!errorMsg && statusMsg && (
                  <div className="flex items-start gap-2 text-xs text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                    <span>{statusMsg}</span>
                  </div>
                )}
              </div>
            )}

            {lastResult && Boolean((lastResult as any).subspaces) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
                {[
                  {
                    label: 'Neural Identity (ResNet-34)',
                    val: (lastResult as any).subspaces?.neuralIdentityScore,
                  },
                  {
                    label: 'Aligned 3D Geometry',
                    val: (lastResult as any).subspaces?.geometryScore,
                  },
                  {
                    label: '64×64 Tan-Triggs HOG',
                    val: (lastResult as any).subspaces?.appearanceHogScore,
                  },
                  {
                    label: 'Texture Uniform LBP',
                    val: (lastResult as any).subspaces?.textureLbpScore,
                  },
                ].map((sub) => {
                  const pct = typeof sub.val === 'number' ? Math.max(0, Math.min(100, sub.val * 100)) : 0;
                  return (
                    <div
                      key={sub.label}
                      className="p-3 rounded-lg bg-[#060B18] border border-cyan-500/20 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-400 font-sans truncate">{sub.label}</span>
                        <span className="font-semibold text-cyan-300">
                          {typeof sub.val === 'number' ? `${pct.toFixed(1)}%` : 'Fallback N/A'}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {lastResult && (
              <pre className="p-4 rounded-lg bg-[#030610] text-cyan-100 text-xs font-mono overflow-x-auto border border-slate-800">
                {JSON.stringify(lastResult, null, 2)}
              </pre>
            )}

            <p className="text-xs text-slate-400">
              Security Advisory: Layered anti-spoofing combines temporal micro-motion, skin texture/moiré/boundary analysis, and randomized active challenges. Commodity RGB cameras cannot replace dedicated IR/ToF hardware against precision 3D masks. GPS is an auxiliary risk signal, never standalone identity proof.
            </p>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: TEST USER MANAGEMENT */}
      {subTab === 'users' && (
        <div className="space-y-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setErrorMsg('');
              try {
                await apiFetch('/api/portal/testing-lab/users', {
                  method: 'POST',
                  body: JSON.stringify({
                    fullName: newUserFullName,
                    externalUserId: newUserExtId || undefined,
                    email: newUserEmail,
                    department: newUserDept,
                  }),
                });
                setNewUserFullName('');
                setNewUserExtId('');
                setNewUserEmail('');
                setStatusMsg('Test user created in Testing Lab.');
                await loadLabData();
              } catch (err: unknown) {
                setErrorMsg(err instanceof Error ? err.message : 'Failed to create test user');
              }
            }}
            className="bg-[#0B1226] border border-cyan-500/20 rounded-xl p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-white">Add Isolated Test User</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                required
                value={newUserFullName}
                onChange={(e) => setNewUserFullName(e.target.value)}
                placeholder="Full Name"
                className="px-3 py-2 text-xs bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
              />
              <input
                value={newUserExtId}
                onChange={(e) => setNewUserExtId(e.target.value)}
                placeholder="External User ID (auto if empty)"
                className="px-3 py-2 text-xs font-mono bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
              />
              <input
                type="email"
                value={newUserEmail}
                onChange={(e) => setNewUserEmail(e.target.value)}
                placeholder="Email (optional)"
                className="px-3 py-2 text-xs bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
              />
              <input
                value={newUserDept}
                onChange={(e) => setNewUserDept(e.target.value)}
                placeholder="Department"
                className="px-3 py-2 text-xs bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
              />
            </div>
            <button className="px-4 py-2 text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-lg whitespace-nowrap shrink-0">
              Create Test User
            </button>
          </form>

          <div className="bg-[#0B1226] border border-cyan-500/20 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1 min-w-56">
                <Search className="w-4 h-4 text-slate-400" />
                <input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search test users by name, ID, or department..."
                  className="flex-1 px-3 py-1.5 text-xs bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={userEnrolledFilter}
                  onChange={(e) => setUserEnrolledFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#060B18] border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-cyan-500"
                >
                  <option value="all">All Enrollment States</option>
                  <option value="enrolled">Enrolled Only</option>
                  <option value="unenrolled">Not Enrolled</option>
                </select>
                {selectedUserIds.length > 0 && (
                  <button
                    onClick={async () => {
                      await apiFetch('/api/portal/testing-lab/delete/selected-users', {
                        method: 'POST',
                        body: JSON.stringify({ ids: selectedUserIds }),
                      });
                      setSelectedUserIds([]);
                      await loadLabData();
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-lg"
                  >
                    Delete Selected ({selectedUserIds.length})
                  </button>
                )}
              </div>
            </div>

            {editingUser && (
              <div className="p-4 rounded-lg bg-[#060B18] border border-slate-700 flex flex-wrap items-center gap-3 text-xs">
                <input
                  value={editingUser.fullName}
                  onChange={(e) => setEditingUser({ ...editingUser, fullName: e.target.value })}
                  className="px-2.5 py-1.5 bg-[#0B1226] border border-slate-700 text-slate-100 rounded"
                />
                <input
                  value={editingUser.department}
                  onChange={(e) => setEditingUser({ ...editingUser, department: e.target.value })}
                  className="px-2.5 py-1.5 bg-[#0B1226] border border-slate-700 text-slate-100 rounded"
                />
                <button
                  onClick={async () => {
                    await apiFetch(`/api/portal/testing-lab/users/${editingUser.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({
                        fullName: editingUser.fullName,
                        department: editingUser.department,
                      }),
                    });
                    setEditingUser(null);
                    await loadLabData();
                  }}
                  className="px-3 py-1.5 bg-cyan-500 text-slate-950 rounded font-semibold"
                >
                  Save
                </button>
                <button onClick={() => setEditingUser(null)} className="text-slate-400">
                  Cancel
                </button>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2.5 pr-2">
                      <input
                        type="checkbox"
                        checked={testUsersList.length > 0 && selectedUserIds.length === testUsersList.length}
                        onChange={(e) =>
                          setSelectedUserIds(e.target.checked ? testUsersList.map((u) => u.id) : [])
                        }
                      />
                    </th>
                    <th className="py-2.5 pr-4">Subject / External ID</th>
                    <th className="py-2.5 pr-4">Department</th>
                    <th className="py-2.5 pr-4">Face Template</th>
                    <th className="py-2.5 pr-4">Sessions</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {testUsersList.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-2">
                        <input
                          type="checkbox"
                          checked={selectedUserIds.includes(u.id)}
                          onChange={(e) =>
                            setSelectedUserIds((prev) =>
                              e.target.checked ? [...prev, u.id] : prev.filter((id) => id !== u.id)
                            )
                          }
                        />
                      </td>
                      <td className="py-2.5 pr-4">
                        <div className="font-semibold text-white">{u.fullName}</div>
                        <div className="font-mono text-slate-400">{u.externalUserId}</div>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-300">{u.department}</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        {u.enrolled ? (
                          <span className="text-emerald-400 font-semibold">
                            Enrolled ({u.embeddingDim}d · Q:{u.qualityScore})
                          </span>
                        ) : (
                          <span className="text-slate-500">Not Enrolled</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        <button
                          onClick={() => setUserHistoryModal(u)}
                          className="text-cyan-400 hover:underline"
                        >
                          {u.sessionCount} runs
                        </button>
                      </td>
                      <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          onClick={() => {
                            setExternalUserId(u.externalUserId);
                            setFullNameInput(u.fullName);
                            setLabMode('backend');
                            setSubTab('studio');
                          }}
                          className="text-cyan-400 hover:underline font-medium"
                        >
                          Test
                        </button>
                        <button onClick={() => setEditingUser(u)} className="text-slate-400 hover:text-white">
                          <Edit3 className="w-3.5 h-3.5 inline" />
                        </button>
                        {u.enrolled && (
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/portal/testing-lab/users/${u.id}/template`, {
                                method: 'DELETE',
                              });
                              await loadLabData();
                            }}
                            className="text-amber-400 hover:underline"
                          >
                            Clear Face
                          </button>
                        )}
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/portal/testing-lab/users/${u.id}/reset`, {
                              method: 'POST',
                            });
                            await loadLabData();
                          }}
                          className="text-slate-400 hover:underline"
                        >
                          Reset
                        </button>
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/portal/testing-lab/users/${u.id}`, {
                              method: 'DELETE',
                            });
                            await loadLabData();
                          }}
                          className="text-red-400 hover:underline"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {testUsersList.length === 0 && (
                <p className="text-xs text-slate-400 py-4">No test users found.</p>
              )}
            </div>

            {userHistoryModal && (
              <div className="p-4 rounded-lg bg-[#060B18] border border-slate-800 space-y-2 text-xs">
                <div className="flex justify-between font-semibold text-white">
                  <span>Verification History: {userHistoryModal.fullName}</span>
                  <button onClick={() => setUserHistoryModal(null)} className="text-slate-400">
                    Close
                  </button>
                </div>
                {userHistoryModal.recentHistory?.length ? (
                  userHistoryModal.recentHistory.map((h: any) => (
                    <div key={h.id} className="font-mono flex justify-between border-b border-slate-800 py-1 text-slate-300">
                      <span>
                        {h.sessionType} · {h.status} {h.errorCode ? `(${h.errorCode})` : ''}
                      </span>
                      <span>
                        {h.similarityScore !== null ? `${(h.similarityScore * 100).toFixed(1)}%` : '—'} ·{' '}
                        {new Date(h.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="text-slate-400">No verification runs yet for this test user.</div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: AUTH HISTORY & PERFORMANCE TELEMETRY */}
      {subTab === 'history' && (
        <div className="space-y-6">
          {avgPerf && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-[#0B1226] border border-cyan-500/20 rounded-xl p-4">
                <div className="text-xs text-slate-400">Avg Detection Latency</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1 text-cyan-300">{avgPerf.detection} ms</div>
              </div>
              <div className="bg-[#0B1226] border border-cyan-500/20 rounded-xl p-4">
                <div className="text-xs text-slate-400">Avg Embedding Extraction</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1 text-cyan-300">{avgPerf.embedding} ms</div>
              </div>
              <div className="bg-[#0B1226] border border-cyan-500/20 rounded-xl p-4">
                <div className="text-xs text-slate-400">Avg Camera Pipeline FPS</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1 text-cyan-300">{avgPerf.fps} FPS</div>
              </div>
            </div>
          )}

          <div className="bg-[#0B1226] border border-cyan-500/20 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-white">
              Testing Lab Authentication History (Local & Backend Isolated Logs)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="border-b border-slate-800 text-slate-400 font-sans">
                  <tr>
                    <th className="py-2.5 pr-4">User ID</th>
                    <th className="py-2.5 pr-4">Mode</th>
                    <th className="py-2.5 pr-4">Type</th>
                    <th className="py-2.5 pr-4">Similarity</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Duration</th>
                    <th className="py-2.5 text-right">Delete</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {localSessions.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-4 text-slate-200">{s.externalUserId}</td>
                      <td className="py-2.5 pr-4 text-cyan-300">local</td>
                      <td className="py-2.5 pr-4">{s.sessionType}</td>
                      <td className="py-2.5 pr-4">
                        {s.similarityScore !== null ? `${(s.similarityScore * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className={`py-2.5 pr-4 font-semibold ${s.status === 'passed' ? 'text-emerald-400' : 'text-red-400'}`}>
                        {s.status} {s.errorCode}
                      </td>
                      <td className="py-2.5 pr-4">{s.durationMs} ms</td>
                      <td className="py-2.5 text-right">
                        <button
                          onClick={() => setLocalSessions((prev) => prev.filter((x) => x.id !== s.id))}
                          className="text-red-400 hover:underline"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                  {backendSessions.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-4 text-slate-200">{s.externalUserId}</td>
                      <td className="py-2.5 pr-4 text-blue-300">{s.mode}</td>
                      <td className="py-2.5 pr-4">{s.sessionType}</td>
                      <td className="py-2.5 pr-4">
                        {s.similarityScore !== null ? `${(s.similarityScore * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className={`py-2.5 pr-4 font-semibold ${s.status === 'passed' ? 'text-emerald-400' : 'text-red-400'}`}>
                        {s.status} {s.errorCode ? `(${s.errorCode})` : ''}
                      </td>
                      <td className="py-2.5 pr-4">{s.durationMs} ms</td>
                      <td className="py-2.5 text-right">
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/portal/testing-lab/sessions/${s.id}`, {
                              method: 'DELETE',
                            });
                            await loadLabData();
                          }}
                          className="text-red-400 hover:underline"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: DELETE / DATA MANAGEMENT PAGE */}
      {subTab === 'data' && (
        <div className="space-y-6">
          <div className="bg-[#0B1226] border border-cyan-500/20 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-white">
                Testing Lab Data Management & Safe Isolation Controls
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Every action below operates strictly on Testing Lab tables and local browser test storage. Your production Companies, Applications, API Keys, Licenses, Subscriptions, and Customer Biometric Templates are never affected.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-lg bg-[#060B18] border border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-white">Clear Local Browser Test Data</div>
                  <div className="text-slate-400 mt-0.5">
                    Removes in-memory Local Testing Mode templates ({Object.keys(localTemplates).length}) and local logs ({localSessions.length}).
                  </div>
                </div>
                <button
                  onClick={() => {
                    setLocalTemplates({});
                    setLocalSessions([]);
                    setLastResult(null);
                    setStatusMsg('Local browser testing data cleared.');
                  }}
                  className="px-3 py-1.5 font-semibold border border-slate-700 text-slate-200 rounded-lg hover:border-cyan-500/50 shrink-0"
                >
                  Clear Local
                </button>
              </div>

              <div className="p-4 rounded-lg bg-[#060B18] border border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-white">Delete All Test Face Templates</div>
                  <div className="text-slate-400 mt-0.5">
                    Erases encrypted biometric templates for all Testing Lab subjects while keeping test user profiles.
                  </div>
                </div>
                <button
                  onClick={async () => {
                    await apiFetch('/api/portal/testing-lab/delete/all-templates', { method: 'DELETE' });
                    setStatusMsg('All Testing Lab face templates deleted.');
                    await loadLabData();
                  }}
                  className="px-3 py-1.5 font-semibold text-red-400 border border-red-500/40 rounded-lg shrink-0"
                >
                  Delete Templates
                </button>
              </div>

              <div className="p-4 rounded-lg bg-[#060B18] border border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-white">Delete All Test Users</div>
                  <div className="text-slate-400 mt-0.5">
                    Removes all QA test user records and cascades their test face templates.
                  </div>
                </div>
                <button
                  onClick={async () => {
                    await apiFetch('/api/portal/testing-lab/delete/all-users', { method: 'DELETE' });
                    setStatusMsg('All Testing Lab users deleted.');
                    await loadLabData();
                  }}
                  className="px-3 py-1.5 font-semibold text-red-400 border border-red-500/40 rounded-lg shrink-0"
                >
                  Delete All Users
                </button>
              </div>

              <div className="p-4 rounded-lg bg-[#060B18] border border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-white">Delete All Test Sessions & Telemetry</div>
                  <div className="text-slate-400 mt-0.5">
                    Clears Testing Lab auth history ({backendSessions.length}) and performance logs ({perfRecords.length}).
                  </div>
                </div>
                <button
                  onClick={async () => {
                    await apiFetch('/api/portal/testing-lab/delete/all-sessions', { method: 'DELETE' });
                    setStatusMsg('All Testing Lab sessions and telemetry deleted.');
                    await loadLabData();
                  }}
                  className="px-3 py-1.5 font-semibold text-red-400 border border-red-500/40 rounded-lg shrink-0"
                >
                  Clear History
                </button>
              </div>
            </div>

            {/* Reset Entire Testing Lab Guard */}
            <div className="p-5 rounded-xl bg-red-950/30 border border-red-500/40 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-red-300">
                <Trash2 className="w-4 h-4" />
                Reset Entire Testing Lab
              </div>
              <p className="text-xs text-red-200/90">
                Deletes all test users, test templates, test verification history, performance records, and local test state. Type <code className="font-mono font-bold">RESET TEST LAB</code> below to confirm.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  value={resetPhrase}
                  onChange={(e) => setResetPhrase(e.target.value)}
                  placeholder="Type RESET TEST LAB"
                  className="px-3 py-2 text-xs font-mono bg-[#060B18] border border-red-500/40 text-slate-100 rounded-lg focus:outline-none focus:border-red-400"
                />
                <button
                  disabled={resetPhrase !== 'RESET TEST LAB'}
                  onClick={async () => {
                    await apiFetch('/api/portal/testing-lab/delete/reset-lab', {
                      method: 'POST',
                      body: JSON.stringify({ confirmation: resetPhrase }),
                    });
                    setLocalTemplates({});
                    setLocalSessions([]);
                    setResetPhrase('');
                    setStatusMsg('Testing Lab completely reset. Production data untouched.');
                    await loadLabData();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg disabled:opacity-40 whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  Confirm Reset Testing Lab
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
