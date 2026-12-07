import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Download,
  BookOpen,
  Cpu,
  MapPin,
  KeyRound,
  ArrowRight,
  Check,
  Terminal,
  Mail,
  Phone,
  Globe,
  Clock,
  MessageCircle,
  Send,
  X,
  ScanFace,
  Lock,
  Layers,
  Volume2,
  CopyCheck,
  ChevronDown,
  Menu,
  Fingerprint,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useAuth } from '../context/AuthContext';

interface PublicPlan {
  id: number;
  name: string;
  description: string;
  billingCycle: string;
  priceCents: number;
  currency: string;
  apiLimitMonthly: number;
  authLimitMonthly: number;
  enrollmentLimitMonthly?: number;
  deviceLimit: number;
  appLimit: number;
  transferLimit?: number;
  supportLevel: string;
}

interface PublicDoc {
  id: number;
  slug: string;
  title: string;
  category: string;
  sdkPlatform: string;
  sdkVersion: string;
  summary: string;
  contentMarkdown: string;
  codeExample: string;
}

interface SdkVer {
  id: number;
  platform: string;
  version: string;
  minCompatibleVersion: string;
  changelog: string;
  checksumSha256: string;
}

interface PublicCompanyProfile {
  companyName: string;
  companyLogoUrl: string;
  gstNumber: string;
  cinNumber: string;
  registeredOfficeAddress: string;
  businessContactNumber: string;
  whatsappNumber: string;
  whatsappDigits: string;
  whatsappConfigured: boolean;
  defaultWhatsappMessage: string;
  officialEmail: string;
  supportEmail: string;
  websiteUrl: string;
  businessHours: string;
  contactPersonName: string;
  companyDescription: string;
}

const CONTACT_REASONS = [
  'FaceAuth SDK Enquiry',
  'Subscription Plan Enquiry',
  'Pricing Enquiry',
  'Technical Support',
  'SDK Integration Help',
  'Payment Related',
  'Partnership / Business Enquiry',
  'Other',
];

const FAQ_ITEMS = [
  {
    q: 'How does the Single Active Application license binding and SDK Transfer work?',
    a: 'Each company workspace binds one active subscription and one license to a single logical application at any time (spanning Web origins, Android package IDs, iOS bundle IDs, Flutter, or React Native under that app). If you migrate to a new application, you can execute an atomic SDK Transfer in the Client Portal—immediately authorizing the new app and revoking the old one.',
  },
  {
    q: 'What security layers protect facial embeddings and API credentials?',
    a: 'All enrolled facial templates are AES-256-GCM encrypted at rest without storing raw camera photographs. API keys are SHA-256 hashed server-side and shown once on issuance. Web origins use explicit domain allowlists with wildcard origins rejected.',
  },
  {
    q: 'How do anti-spoofing and layered liveness detection prevent photo or screen attacks?',
    a: 'The verification engine combines randomized active head-pose, blink, and smile challenges with temporal micro-motion tracking, image sharpness/blur checks, skin texture LBP analysis, boundary contrast, and moiré pattern inspection.',
  },
  {
    q: 'How are commercial paid subscriptions and production keys activated?',
    a: 'Sandbox development plans activate immediately upon registration. Commercial paid plans create a pending subscription until you submit your payment reference and receipt in the Billing tab and INCORRUPT PRIVATE LIMITED independently verifies the transaction.',
  },
];

// Deterministic wireframe mesh nodes forming a balanced biometric facial topology
const MESH_NODES: Array<[number, number]> = [
  [140, 38], [108, 46], [172, 46], [80, 68], [200, 68],
  [66, 102], [214, 102], [62, 142], [218, 142], [72, 182], [208, 182],
  [92, 218], [188, 218], [118, 240], [162, 240], [140, 248],
  // Left & Right Brows
  [92, 104], [108, 98], [124, 104], [156, 104], [172, 98], [188, 104],
  // Left & Right Eyes
  [96, 122], [110, 118], [124, 122], [110, 127],
  [156, 122], [170, 118], [184, 122], [170, 127],
  // Nose bridge & tip
  [140, 114], [140, 134], [140, 154], [128, 162], [152, 162],
  // Mouth contour
  [114, 192], [128, 188], [140, 190], [152, 188], [166, 192], [140, 202],
];

const MESH_EDGES: Array<[number, number]> = [
  [0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 7], [6, 8],
  [7, 9], [8, 10], [9, 11], [10, 12], [11, 13], [12, 14], [13, 15], [14, 15],
  [16, 17], [17, 18], [19, 20], [20, 21],
  [22, 23], [23, 24], [24, 25], [25, 22],
  [26, 27], [27, 28], [28, 29], [29, 26],
  [30, 31], [31, 32], [32, 33], [32, 34], [33, 34],
  [35, 36], [36, 37], [37, 38], [38, 39], [39, 40], [40, 35],
  [18, 30], [19, 30], [24, 31], [26, 31], [33, 35], [34, 39], [32, 37],
  [5, 16], [6, 21], [7, 22], [8, 28], [9, 35], [10, 39], [40, 15],
];

export function LandingPage({
  onEnterConsole,
  onStartDemoVerification,
}: {
  onEnterConsole?: () => void;
  onStartDemoVerification?: () => void;
}) {
  const { firebaseUser, signInWithGoogle, signInAsDevAdmin } = useAuth();
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [docs, setDocs] = useState<PublicDoc[]>([]);
  const [sdks, setSdks] = useState<SdkVer[]>([]);
  const [companyProfile, setCompanyProfile] = useState<PublicCompanyProfile | null>(null);
  const [selectedDocSlug, setSelectedDocSlug] = useState<string>('getting-started');
  const [authError, setAuthError] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  // Subtle GPU 3D tilt state for the biometric scan visualizer
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });

  // WhatsApp direct contact modal state
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waReason, setWaReason] = useState(CONTACT_REASONS[0]);
  const [waCustomMsg, setWaCustomMsg] = useState('');

  // Public contact / enquiry form state
  const [enqName, setEnqName] = useState('');
  const [enqEmail, setEnqEmail] = useState('');
  const [enqMobile, setEnqMobile] = useState('');
  const [enqReason, setEnqReason] = useState(CONTACT_REASONS[0]);
  const [enqMessage, setEnqMessage] = useState('');
  const [enqSubmitting, setEnqSubmitting] = useState(false);
  const [enqError, setEnqError] = useState('');
  const [enqConfirmation, setEnqConfirmation] = useState<{ enquiryCode: string; message: string } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch('/api/plans').then((r) => r.json()),
      fetch('/api/docs').then((r) => r.json()),
      fetch('/api/sdk-versions').then((r) => r.json()),
      fetch('/api/company-profile').then((r) => r.json()),
    ])
      .then(([pData, dData, sData, cData]) => {
        setPlans(pData.plans || []);
        setDocs(dData.docs || []);
        setSdks(sData.sdkVersions || []);
        if (cData.profile) setCompanyProfile(cData.profile);
        if (dData.docs?.length) setSelectedDocSlug(dData.docs[0].slug);
      })
      .catch(() => {});
  }, []);

  const handlePrimaryCta = async () => {
    setAuthError('');
    if (firebaseUser && onEnterConsole) {
      onEnterConsole();
      return;
    }
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    }
  };

  const handleHeroTiltMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-py * 8).toFixed(2)),
      ry: Number((px * 9).toFixed(2)),
    });
  };

  const handleSubmitEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnqError('');
    setEnqConfirmation(null);
    setEnqSubmitting(true);
    try {
      const res = await fetch('/api/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorName: enqName,
          email: enqEmail,
          mobileNumber: enqMobile,
          reason: enqReason,
          message: enqMessage,
          sourceChannel: 'contact_form',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit enquiry.');
      }
      setEnqConfirmation({
        enquiryCode: data.enquiry?.enquiryCode || 'RECORDED',
        message: data.message || 'Enquiry recorded successfully.',
      });
      setEnqName('');
      setEnqEmail('');
      setEnqMobile('');
      setEnqMessage('');
    } catch (err: unknown) {
      setEnqError(err instanceof Error ? err.message : 'Failed to submit enquiry.');
    } finally {
      setEnqSubmitting(false);
    }
  };

  const buildWhatsappHref = () => {
    if (!companyProfile?.whatsappDigits) return '#contact';
    const baseText =
      companyProfile.defaultWhatsappMessage ||
      `Hello ${companyProfile.companyName || 'INCORRUPT PRIVATE LIMITED'}, I visited your website regarding INCORRUPT FaceAuth SDK.`;
    const composed = [
      baseText,
      `Enquiry Topic: ${waReason}`,
      waCustomMsg.trim() ? `Message: ${waCustomMsg.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return `https://wa.me/${companyProfile.whatsappDigits}?text=${encodeURIComponent(composed)}`;
  };

  const activeDoc = docs.find((d) => d.slug === selectedDocSlug) || docs[0];

  return (
    <div className="min-h-screen bg-[#050914] text-slate-100 relative overflow-x-hidden selection:bg-cyan-500/30 selection:text-cyan-100">
      {/* Subtle 3D Ambient Lighting Layer */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 left-1/4 w-[620px] h-[620px] rounded-full bg-blue-600/12 blur-[140px]" />
        <div className="absolute top-1/3 -right-32 w-[520px] h-[520px] rounded-full bg-cyan-500/10 blur-[140px]" />
        <div className="absolute bottom-0 left-1/3 w-[560px] h-[420px] rounded-full bg-violet-600/10 blur-[150px]" />
        <div className="absolute inset-0 bio-grid-bg opacity-35" />
      </div>

      {/* 3-Zone Sticky Glass Top Bar */}
      <header className="sticky top-0 z-40 bg-[#050914]/85 backdrop-blur-xl border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 h-16 flex items-center justify-between gap-6">
          <a href="#top" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-blue-600/25">
              <ScanFace className="w-4 h-4 text-white" />
            </span>
            <span className="text-base sm:text-lg font-bold tracking-tight text-white">
              INCORRUPT FaceAuth
            </span>
          </a>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-300">
            <a href="#capabilities" className="hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#security" className="hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0">
              Security
            </a>
            <a href="#sdks" className="hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0">
              SDKs
            </a>
            <a href="#plans" className="hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0">
              Pricing
            </a>
            <button
              type="button"
              onClick={() => onStartDemoVerification?.()}
              className="text-cyan-300 hover:text-cyan-200 font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Demo Verification
            </button>
            <a href="#contact" className="hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0">
              Contact Us
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {import.meta.env.DEV && (
              <button
                onClick={() => signInAsDevAdmin()}
                className="px-3.5 py-2 text-xs font-semibold bg-emerald-600/90 hover:bg-emerald-500 text-white rounded-lg border border-emerald-500/40 shadow-lg shadow-emerald-600/20 transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5"
                title="Instant Admin Access (Bypass Firebase for Local Testing)"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Admin Console (Dev Mode)</span>
              </button>
            )}
            <button
              onClick={handlePrimaryCta}
              className="px-4 py-2 text-xs font-semibold bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white rounded-lg shadow-lg shadow-blue-600/25 transition-all whitespace-nowrap shrink-0"
            >
              {firebaseUser ? 'Open Console' : 'Sign In with Google'}
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((o) => !o)}
              className="lg:hidden p-2 rounded-lg border border-slate-800 text-slate-300 hover:text-white"
              aria-label="Toggle navigation"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <div className="lg:hidden border-t border-slate-800/80 bg-[#0A1024] px-6 py-4 flex flex-col gap-3 text-sm text-slate-300">
            <a href="#capabilities" onClick={() => setMobileNavOpen(false)} className="hover:text-cyan-300">Capabilities</a>
            <a href="#security" onClick={() => setMobileNavOpen(false)} className="hover:text-cyan-300">Security</a>
            <a href="#sdks" onClick={() => setMobileNavOpen(false)} className="hover:text-cyan-300">SDKs</a>
            <a href="#docs" onClick={() => setMobileNavOpen(false)} className="hover:text-cyan-300">Documentation</a>
            <a href="#plans" onClick={() => setMobileNavOpen(false)} className="hover:text-cyan-300">Pricing</a>
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                onStartDemoVerification?.();
              }}
              className="text-left text-cyan-300 hover:text-cyan-200 font-semibold"
            >
              Demo Verification
            </button>
            <a href="#contact" onClick={() => setMobileNavOpen(false)} className="hover:text-cyan-300">Contact Us</a>
          </div>
        )}
      </header>

      {/* Hero Section */}
      <section id="top" className="relative z-10 max-w-7xl mx-auto px-5 sm:px-6 pt-14 pb-16 lg:pt-20 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55 }}
            className="lg:col-span-6 space-y-6"
          >
            <p className="text-xs font-mono uppercase tracking-[0.18em] text-cyan-400">
              Enterprise Biometric Platform · Web · Android · iOS · Flutter · React Native
            </p>
            <h1 className="text-4xl sm:text-5xl lg:text-[3.35rem] font-bold tracking-tight text-white leading-[1.08] [text-wrap:balance]">
              Next-Generation Face Authentication Technology
            </h1>
            <p className="text-base sm:text-lg text-slate-300 max-w-xl leading-relaxed">
              Deploy 1:1 biometric enrollment and verification with ResNet-34 + 478-landmark hybrid recognition, 3-layer active & passive liveness anti-spoofing, 1:N duplicate face detection, optional GPS geofencing, and atomic single-application licensing.
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-4">
              <button
                onClick={handlePrimaryCta}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white rounded-xl shadow-xl shadow-blue-600/25 transition-all whitespace-nowrap"
              >
                {firebaseUser ? 'Launch Workspace Console' : 'Get Started'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onStartDemoVerification?.()}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold bg-cyan-500/15 border border-cyan-400/60 hover:bg-cyan-500/25 text-cyan-200 rounded-xl transition-all whitespace-nowrap"
              >
                <ScanFace className="w-4 h-4 text-cyan-400" />
                Try Live Face Verification
              </button>
              <a
                href="#docs"
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium bg-[#0A1024] border border-slate-700/80 hover:border-cyan-500/60 text-slate-200 rounded-xl transition-colors whitespace-nowrap"
              >
                <BookOpen className="w-4 h-4 text-cyan-400" />
                Explore SDK
              </a>
            </div>
            {authError && <p className="text-sm text-red-400">{authError}</p>}

            <div className="pt-4 border-t border-slate-800/80 grid grid-cols-3 gap-4 text-xs">
              <div>
                <div className="font-mono font-semibold text-white">512-dim Hybrid</div>
                <div className="text-slate-400 mt-0.5">ResNet-34 + 3D + HOG + LBP</div>
              </div>
              <div>
                <div className="font-mono font-semibold text-white">AES-256-GCM</div>
                <div className="text-slate-400 mt-0.5">Encrypted Templates Only</div>
              </div>
              <div>
                <div className="font-mono font-semibold text-white">1-App Binding</div>
                <div className="text-slate-400 mt-0.5">Atomic SDK Transfer Ready</div>
              </div>
            </div>
          </motion.div>

          {/* Interactive 3D Biometric Scan Console */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.65, delay: 0.08 }}
            className="lg:col-span-6 perspective-1200"
            onMouseMove={handleHeroTiltMove}
            onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
          >
            <div
              className="preserve-3d transition-transform duration-200 ease-out rounded-2xl bio-glass p-5 sm:p-6 shadow-2xl shadow-blue-950/60 relative overflow-hidden"
              style={{
                transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              }}
            >
              {/* Subtle Top Accent Bar */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-800/80 text-xs">
                <span className="font-semibold text-slate-200 flex items-center gap-2">
                  <Fingerprint className="w-4 h-4 text-cyan-400" />
                  Biometric Verification Architecture
                </span>
                <span className="font-mono text-slate-400">SDK v2.4.0</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 pt-5 items-center">
                {/* 3D Biometric Wireframe Viewport */}
                <div className="md:col-span-6 relative aspect-square rounded-xl bg-[#040814] border border-cyan-500/20 flex items-center justify-center overflow-hidden">
                  {/* Rotating Dual Reticle Rings */}
                  <svg
                    viewBox="0 0 280 280"
                    className="absolute inset-0 w-full h-full pointer-events-none animate-reticle-slow opacity-55"
                    aria-hidden="true"
                  >
                    <circle
                      cx="140"
                      cy="140"
                      r="118"
                      fill="none"
                      stroke="rgba(6, 182, 212, 0.35)"
                      strokeWidth="1"
                      strokeDasharray="10 8"
                    />
                    <circle
                      cx="140"
                      cy="140"
                      r="102"
                      fill="none"
                      stroke="rgba(37, 99, 235, 0.4)"
                      strokeWidth="1"
                      strokeDasharray="3 12"
                    />
                  </svg>

                  <svg
                    viewBox="0 0 280 280"
                    className="absolute inset-0 w-full h-full pointer-events-none animate-reticle-reverse opacity-40"
                    aria-hidden="true"
                  >
                    <circle
                      cx="140"
                      cy="140"
                      r="86"
                      fill="none"
                      stroke="rgba(124, 58, 237, 0.45)"
                      strokeWidth="1"
                      strokeDasharray="24 18"
                    />
                  </svg>

                  {/* Precision Corner Brackets */}
                  <div className="absolute inset-3 pointer-events-none" aria-hidden="true">
                    <div className="absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 border-cyan-400/80" />
                    <div className="absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 border-cyan-400/80" />
                    <div className="absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 border-cyan-400/80" />
                    <div className="absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 border-cyan-400/80" />
                  </div>

                  {/* Cyan Laser Scan Sweep */}
                  <div
                    className="absolute inset-x-4 h-12 bg-gradient-to-b from-transparent via-cyan-400/25 to-transparent border-b border-cyan-400/70 animate-bio-scan pointer-events-none"
                    aria-hidden="true"
                  />

                  {/* 3D Wireframe Face Mesh */}
                  <svg viewBox="0 0 280 280" className="relative z-10 w-56 h-56" aria-label="Biometric facial landmark mesh">
                    <defs>
                      <radialGradient id="meshGlow" cx="50%" cy="48%" r="50%">
                        <stop offset="0%" stopColor="rgba(6, 182, 212, 0.25)" />
                        <stop offset="100%" stopColor="rgba(5, 9, 20, 0)" />
                      </radialGradient>
                    </defs>
                    <circle cx="140" cy="140" r="95" fill="url(#meshGlow)" />
                    {MESH_EDGES.map(([a, b], idx) => (
                      <line
                        key={idx}
                        x1={MESH_NODES[a][0]}
                        y1={MESH_NODES[a][1]}
                        x2={MESH_NODES[b][0]}
                        y2={MESH_NODES[b][1]}
                        stroke="rgba(56, 189, 248, 0.42)"
                        strokeWidth="1"
                      />
                    ))}
                    {MESH_NODES.map(([nx, ny], idx) => (
                      <circle
                        key={idx}
                        cx={nx}
                        cy={ny}
                        r={idx >= 22 && idx <= 34 ? 2.1 : 1.7}
                        fill={idx >= 22 && idx <= 29 ? '#22D3EE' : '#60A5FA'}
                      />
                    ))}
                  </svg>
                </div>

                {/* Live Architectural Pipeline Modules */}
                <div className="md:col-span-6 space-y-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-[#070D1F] border border-slate-800/90 flex items-start gap-3">
                    <Cpu className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-white">On-Device Landmark & Neural Engine</div>
                      <div className="text-slate-400 mt-0.5 leading-relaxed">
                        478-point MediaPipe / ML Kit / Vision landmarks + 512-d L2 vector extraction.
                      </div>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070D1F] border border-slate-800/90 flex items-start gap-3">
                    <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-white">Layered Liveness & Anti-Spoof</div>
                      <div className="text-slate-400 mt-0.5 leading-relaxed">
                        Randomized active challenges + micro-motion, moiré, and texture gates.
                      </div>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070D1F] border border-slate-800/90 flex items-start gap-3">
                    <MapPin className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-white">Optional GPS Geofencing</div>
                      <div className="text-slate-400 mt-0.5 leading-relaxed">
                        Haversine radius checks, accuracy ceilings, and mock-provider rejection.
                      </div>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070D1F] border border-slate-800/90 flex items-start gap-3">
                    <KeyRound className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-white">Zero-Trust License Authority</div>
                      <div className="text-slate-400 mt-0.5 leading-relaxed">
                        Single active app slot, 24h signed offline tokens, and instant revocation.
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Capabilities Grid */}
      <section id="capabilities" className="relative z-10 max-w-7xl mx-auto px-5 sm:px-6 py-16 border-t border-slate-800/70">
        <div className="max-w-2xl mb-10">
          <p className="text-xs font-mono uppercase tracking-[0.16em] text-cyan-400">
            Biometric Capabilities
          </p>
          <h2 className="mt-2 text-2xl sm:text-3xl font-bold text-white">
            Built for identity verification under real-world device conditions
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[
            {
              icon: <ScanFace className="w-5 h-5 text-cyan-400" />,
              title: '1:1 Face Verification',
              desc: 'Verify live user identity against AES-256-GCM encrypted enrolled templates using multi-subspace similarity scoring (ResNet-34 Neural Identity, 3D Geometry, Tan-Triggs HOG, and Uniform LBP).',
            },
            {
              icon: <Fingerprint className="w-5 h-5 text-blue-400" />,
              title: 'Secure Face Enrollment',
              desc: 'Capture explicit biometric consent, validate face framing, illumination, and sharpness gates, and encrypt normalized vectors without persisting raw photographs.',
            },
            {
              icon: <ShieldCheck className="w-5 h-5 text-emerald-400" />,
              title: 'Layered Liveness & Anti-Spoofing',
              desc: 'Randomized active challenges (head turns, blink, smile) paired with temporal landmark micro-motion, boundary contrast, texture variance, and screen moiré detection.',
            },
            {
              icon: <CopyCheck className="w-5 h-5 text-violet-400" />,
              title: '1:N Duplicate Face Detection',
              desc: 'Prevent duplicate account creation across an organization with strict cross-client identity masking and configurable duplicate similarity thresholds.',
            },
            {
              icon: <Volume2 className="w-5 h-5 text-cyan-300" />,
              title: 'Voice Guidance & Auto GPS',
              desc: 'Sequential multilingual voice prompts (English, Hindi, Hinglish) guide framing and liveness, while optional GPS verification enforces Haversine geofences.',
            },
            {
              icon: <Layers className="w-5 h-5 text-blue-300" />,
              title: 'Single-App Binding & Transfer',
              desc: 'Enforce 1-client-1-license-1-active-app integrity with an atomic SDK Transfer workflow in the Client Portal whenever you migrate platforms or app IDs.',
            },
          ].map((cap) => (
            <div
              key={cap.title}
              className="rounded-2xl bg-[#0A1024]/90 border border-slate-800/80 hover:border-cyan-500/40 p-6 transition-colors"
            >
              <div className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center mb-4">
                {cap.icon}
              </div>
              <h3 className="text-base font-semibold text-white">{cap.title}</h3>
              <p className="mt-2 text-sm text-slate-400 leading-relaxed">{cap.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Security & Privacy Architecture */}
      <section id="security" className="relative z-10 max-w-7xl mx-auto px-5 sm:px-6 py-16 border-t border-slate-800/70">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-xs font-mono uppercase tracking-[0.16em] text-cyan-400">
              Security & Compliance
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              Zero-trust credential governance & strict biometric erasure
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Every credential, domain origin, and biometric template is isolated per tenant. Keep Testing Lab sandboxes completely separate from live production keys and enforce configurable retention windows with formal deletion request workflows.
            </p>
          </div>
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              {
                icon: <Lock className="w-4 h-4 text-cyan-400" />,
                title: 'AES-256-GCM Template Encryption',
                detail: 'Embeddings are encrypted before persistence. Raw camera frames stay transient and are never archived.',
              },
              {
                icon: <KeyRound className="w-4 h-4 text-blue-400" />,
                title: 'SHA-256 Hashed API Keys',
                detail: 'Production keys unlock only after verified commercial activation and enforce explicit origin allowlists.',
              },
              {
                icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
                title: 'Signed 24h Offline Entitlements',
                detail: 'HMAC-signed tokens validate active bindings offline and automatically reject revoked or downgraded licenses.',
              },
              {
                icon: <Layers className="w-4 h-4 text-violet-400" />,
                title: 'Auditable Biometric Erasure',
                detail: 'Clients can purge enrolled templates directly or submit formal verification deletion requests for owner review.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-xl bg-[#0A1024] border border-slate-800/80 p-5 space-y-2"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  {item.icon}
                  {item.title}
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Commercial Plans */}
      <section id="plans" className="relative z-10 max-w-7xl mx-auto px-5 sm:px-6 py-16 border-t border-slate-800/70">
        <div className="max-w-2xl mb-10">
          <p className="text-xs font-mono uppercase tracking-[0.16em] text-cyan-400">
            Commercial Licensing Tiers
          </p>
          <h2 className="mt-2 text-2xl sm:text-3xl font-bold text-white">
            Predictable API, verification & device quotas
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Developer Sandbox activates immediately. Paid tiers require manual payment proof verification by INCORRUPT PRIVATE LIMITED before production activation.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {plans.map((p) => {
            const isPopular = p.priceCents > 0 && p.billingCycle === 'monthly';
            return (
              <div
                key={p.id}
                className={`rounded-2xl p-6 flex flex-col justify-between border transition-colors ${
                  isPopular
                    ? 'bg-gradient-to-b from-[#0E1838] to-[#090F22] border-cyan-500/50 shadow-xl shadow-blue-950/50'
                    : 'bg-[#0A1024] border-slate-800/80 hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-baseline justify-between gap-4">
                    <h3 className="text-base font-semibold text-white">{p.name}</h3>
                    <span className="text-xs font-mono text-cyan-400 capitalize">
                      {p.billingCycle.replace('_', '-')}
                    </span>
                  </div>
                  <div className="mt-3 flex items-baseline gap-1.5 font-mono tabular-nums">
                    <span className="text-3xl font-bold text-white">
                      ${(p.priceCents / 100).toFixed(0)}
                    </span>
                    <span className="text-xs text-slate-400">{p.currency}</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-400 leading-relaxed">{p.description}</p>
                  <ul className="mt-5 space-y-2.5 text-xs text-slate-300 font-mono tabular-nums">
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      {p.apiLimitMonthly.toLocaleString()} API requests / mo
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      {p.authLimitMonthly.toLocaleString()} biometric verifications / mo
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      Up to {p.deviceLimit.toLocaleString()} devices · {p.appLimit} bound app
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      Support: {p.supportLevel}
                    </li>
                  </ul>
                </div>
                <button
                  onClick={handlePrimaryCta}
                  className={`mt-6 w-full py-2.5 px-4 text-xs font-semibold rounded-xl transition-all ${
                    isPopular
                      ? 'bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white'
                      : 'border border-slate-700 hover:border-cyan-400 text-slate-200 hover:text-white'
                  }`}
                >
                  Select in Client Portal
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* SDK Downloads */}
      <section id="sdks" className="relative z-10 max-w-7xl mx-auto px-5 sm:px-6 py-16 border-t border-slate-800/70">
        <div className="mb-8">
          <p className="text-xs font-mono uppercase tracking-[0.16em] text-cyan-400">
            Multi-Platform SDKs
          </p>
          <h2 className="mt-2 text-2xl sm:text-3xl font-bold text-white">
            Native & Web SDK Packages
          </h2>
          <p className="mt-1.5 text-sm text-slate-400">
            Download verified ZIP distributions with camera capture, landmark pipelines, GPS integration, and build manifests.
          </p>
        </div>

        <div className="overflow-x-auto bg-[#0A1024] border border-slate-800/80 rounded-2xl">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 text-xs text-slate-400">
              <tr>
                <th className="py-3.5 px-5 font-medium">Platform</th>
                <th className="py-3.5 px-5 font-medium">Version</th>
                <th className="py-3.5 px-5 font-medium">Release Notes</th>
                <th className="py-3.5 px-5 font-medium">SHA-256 Checksum</th>
                <th className="py-3.5 px-5 font-medium text-right">Package</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {sdks.map((sdk) => (
                <tr key={sdk.id} className="hover:bg-slate-900/60 transition-colors">
                  <td className="py-3.5 px-5 font-semibold capitalize text-white">
                    {sdk.platform.replace('-', ' ')}
                  </td>
                  <td className="py-3.5 px-5 font-mono tabular-nums text-xs text-cyan-400">
                    v{sdk.version}
                  </td>
                  <td className="py-3.5 px-5 text-xs text-slate-400 max-w-md">{sdk.changelog}</td>
                  <td className="py-3.5 px-5 font-mono text-xs text-slate-500">
                    {sdk.checksumSha256.slice(0, 16)}...
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <a
                      href={`/api/sdk-download/${sdk.platform}`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download ZIP
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Public Documentation Viewer */}
      <section id="docs" className="relative z-10 max-w-7xl mx-auto px-5 sm:px-6 py-16 border-t border-slate-800/70">
        <div className="mb-8">
          <p className="text-xs font-mono uppercase tracking-[0.16em] text-cyan-400">
            Developer Reference
          </p>
          <h2 className="mt-2 text-2xl sm:text-3xl font-bold text-white">
            SDK Documentation & Integration Guides
          </h2>
          <p className="mt-1.5 text-sm text-slate-400">
            API authentication headers, verification endpoints, error codes, and client initialization samples.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-[#0A1024] border border-slate-800/80 rounded-2xl p-3 space-y-1 self-start">
            {docs.map((doc) => (
              <button
                key={doc.id}
                onClick={() => setSelectedDocSlug(doc.slug)}
                className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm transition-colors ${
                  activeDoc?.slug === doc.slug
                    ? 'bg-blue-600/20 border border-blue-500/40 text-cyan-200 font-medium'
                    : 'text-slate-300 hover:bg-slate-900/70 border border-transparent'
                }`}
              >
                <div>{doc.title}</div>
                <div className="text-xs text-slate-500 mt-0.5 font-mono">
                  {doc.category} · {doc.sdkPlatform} · v{doc.sdkVersion}
                </div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 bg-[#0A1024] border border-slate-800/80 rounded-2xl p-6">
            {activeDoc ? (
              <div>
                <div className="text-xs font-mono text-cyan-400 mb-1">
                  {activeDoc.category} · SDK {activeDoc.sdkPlatform} · v{activeDoc.sdkVersion}
                </div>
                <h3 className="text-xl font-bold text-white">{activeDoc.title}</h3>
                <p className="mt-2 text-sm text-slate-400">{activeDoc.summary}</p>
                <div className="mt-5 pt-5 border-t border-slate-800 whitespace-pre-wrap text-sm text-slate-300 leading-relaxed">
                  {activeDoc.contentMarkdown}
                </div>
                {activeDoc.codeExample && (
                  <div className="mt-6">
                    <div className="flex items-center gap-2 text-xs font-mono text-slate-400 mb-2">
                      <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                      Reference Code
                    </div>
                    <pre className="p-4 rounded-xl bg-[#040814] text-cyan-100 text-xs font-mono overflow-x-auto border border-slate-800">
                      {activeDoc.codeExample}
                    </pre>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-slate-500">Loading documentation...</p>
            )}
          </div>
        </div>
      </section>

      {/* FAQ Accordion */}
      <section className="relative z-10 max-w-7xl mx-auto px-5 sm:px-6 py-16 border-t border-slate-800/70">
        <div className="max-w-2xl mb-8">
          <p className="text-xs font-mono uppercase tracking-[0.16em] text-cyan-400">
            Technical & Licensing FAQ
          </p>
          <h2 className="mt-2 text-2xl sm:text-3xl font-bold text-white">
            Frequently Asked Questions
          </h2>
        </div>

        <div className="space-y-3">
          {FAQ_ITEMS.map((item, idx) => {
            const open = openFaqIdx === idx;
            return (
              <div
                key={item.q}
                className="rounded-xl bg-[#0A1024] border border-slate-800/80 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(open ? null : idx)}
                  className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 text-sm font-semibold text-white hover:bg-slate-900/40"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-cyan-400 shrink-0 transition-transform ${
                      open ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {open && (
                  <div className="px-5 pb-4 text-xs sm:text-sm text-slate-400 leading-relaxed border-t border-slate-800/60 pt-3">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Live Interactive Public Demo Section */}
      <section id="demo-verification" className="relative z-10 max-w-7xl mx-auto px-5 sm:px-6 py-16 border-t border-slate-800/70">
        <div className="rounded-2xl bio-glass border border-cyan-500/30 p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8 space-y-3">
            <p className="text-xs font-mono uppercase tracking-[0.16em] text-cyan-400">
              Live Public Biometric Experience
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              Test Real-Time Voice-Guided Liveness & Duplicate Protection
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
              Launch the interactive front-camera scanner to experience MediaPipe 478-landmark tracking, ResNet-34 hybrid embeddings, multilingual voice guidance, and strict one-verification-per-face enforcement inside an isolated demo registry.
            </p>
          </div>
          <div className="lg:col-span-4 flex lg:justify-end">
            <button
              type="button"
              onClick={() => onStartDemoVerification?.()}
              className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white rounded-xl shadow-xl shadow-blue-600/25 transition-all whitespace-nowrap"
            >
              <ScanFace className="w-4 h-4" />
              Launch Live Face Verification
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Dynamic Company Profile & Contact Us Section */}
      <section id="contact" className="relative z-10 max-w-7xl mx-auto px-5 sm:px-6 py-16 border-t border-slate-800/70">
        <div className="max-w-2xl mb-8">
          <p className="text-xs font-mono uppercase tracking-[0.16em] text-cyan-400">
            Enterprise Support Desk
          </p>
          <h2 className="mt-2 text-2xl sm:text-3xl font-bold text-white">
            Contact & Commercial Enquiries
          </h2>
          <p className="mt-1.5 text-sm text-slate-400">
            Reach out directly for commercial licensing, SDK integration support, manual billing verification, or custom enterprise terms.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Dynamic Company Details + WhatsApp Direct Contact */}
          <div className="lg:col-span-5 bg-[#0A1024] border border-slate-800/80 rounded-2xl p-6 space-y-5">
            <div className="flex items-start gap-4 pb-4 border-b border-slate-800">
              {companyProfile?.companyLogoUrl ? (
                <img
                  src={companyProfile.companyLogoUrl}
                  alt={companyProfile.companyName || 'Company Logo'}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-lg object-contain border border-slate-700 bg-white p-1 shrink-0"
                />
              ) : null}
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white">
                  {companyProfile?.companyName || 'INCORRUPT PRIVATE LIMITED'}
                </h3>
                {companyProfile?.contactPersonName && (
                  <p className="text-xs text-slate-400 mt-0.5">
                    Contact Desk: {companyProfile.contactPersonName}
                  </p>
                )}
              </div>
            </div>

            {companyProfile?.companyDescription && (
              <p className="text-xs text-slate-400 leading-relaxed">
                {companyProfile.companyDescription}
              </p>
            )}

            <dl className="space-y-3 text-xs">
              {companyProfile?.officialEmail && (
                <div className="flex items-start gap-2.5">
                  <Mail className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <dt className="text-slate-500">Official Email</dt>
                    <dd className="font-mono text-slate-200">
                      <a href={`mailto:${companyProfile.officialEmail}`} className="hover:text-cyan-300 hover:underline">
                        {companyProfile.officialEmail}
                      </a>
                    </dd>
                  </div>
                </div>
              )}

              {companyProfile?.supportEmail && (
                <div className="flex items-start gap-2.5">
                  <Mail className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <dt className="text-slate-500">Technical & Billing Support</dt>
                    <dd className="font-mono text-slate-200">
                      <a href={`mailto:${companyProfile.supportEmail}`} className="hover:text-cyan-300 hover:underline">
                        {companyProfile.supportEmail}
                      </a>
                    </dd>
                  </div>
                </div>
              )}

              {companyProfile?.businessContactNumber && (
                <div className="flex items-start gap-2.5">
                  <Phone className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <dt className="text-slate-500">Business Contact</dt>
                    <dd className="font-mono tabular-nums text-slate-200">
                      {companyProfile.businessContactNumber}
                    </dd>
                  </div>
                </div>
              )}

              {companyProfile?.registeredOfficeAddress && (
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <dt className="text-slate-500">Registered Office</dt>
                    <dd className="text-slate-300 whitespace-pre-line">
                      {companyProfile.registeredOfficeAddress}
                    </dd>
                  </div>
                </div>
              )}

              {companyProfile?.businessHours && (
                <div className="flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <dt className="text-slate-500">Business Hours</dt>
                    <dd className="text-slate-300">{companyProfile.businessHours}</dd>
                  </div>
                </div>
              )}

              {companyProfile?.websiteUrl && (
                <div className="flex items-start gap-2.5">
                  <Globe className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <dt className="text-slate-500">Website</dt>
                    <dd className="font-mono text-cyan-400">
                      <a href={companyProfile.websiteUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                        {companyProfile.websiteUrl}
                      </a>
                    </dd>
                  </div>
                </div>
              )}

              {(companyProfile?.gstNumber || companyProfile?.cinNumber) && (
                <div className="pt-3 border-t border-slate-800 space-y-1 font-mono text-[11px] text-slate-500">
                  {companyProfile.gstNumber && <div>GSTIN: {companyProfile.gstNumber}</div>}
                  {companyProfile.cinNumber && <div>CIN: {companyProfile.cinNumber}</div>}
                </div>
              )}
            </dl>

            <div className="pt-2 border-t border-slate-800 space-y-2">
              {companyProfile?.whatsappConfigured ? (
                <button
                  type="button"
                  onClick={() => {
                    setWaReason(CONTACT_REASONS[0]);
                    setWaCustomMsg('');
                    setWaModalOpen(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  Contact via WhatsApp
                </button>
              ) : (
                <p className="text-xs text-slate-500">
                  WhatsApp direct chat will appear once configured in Company Profile Settings. Use the enquiry form alongside to reach our team directly.
                </p>
              )}
            </div>
          </div>

          {/* Website Contact Us / Pre-Enquiry Form */}
          <form
            onSubmit={handleSubmitEnquiry}
            className="lg:col-span-7 bg-[#0A1024] border border-slate-800/80 rounded-2xl p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-white">Send a Direct Enquiry</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Every enquiry is logged directly in our Owner Support Desk with a trackable reference number.
              </p>
            </div>

            {enqError && (
              <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-xs text-red-300">
                {enqError}
              </div>
            )}

            {enqConfirmation && (
              <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-800 text-xs text-emerald-200">
                <div className="font-semibold">Enquiry Submitted · {enqConfirmation.enquiryCode}</div>
                <div className="mt-0.5">{enqConfirmation.message}</div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Your Name *
                </label>
                <input
                  required
                  value={enqName}
                  onChange={(e) => setEnqName(e.target.value)}
                  placeholder="Full name"
                  className="w-full px-3 py-2 text-sm bg-[#040814] border border-slate-700 text-white rounded-xl focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  What would you like to contact us about? *
                </label>
                <select
                  value={enqReason}
                  onChange={(e) => setEnqReason(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#040814] border border-slate-700 text-white rounded-xl focus:outline-none focus:border-cyan-400"
                >
                  {CONTACT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={enqEmail}
                  onChange={(e) => setEnqEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-3 py-2 text-sm bg-[#040814] border border-slate-700 text-white rounded-xl focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Mobile Number (Optional)
                </label>
                <input
                  value={enqMobile}
                  onChange={(e) => setEnqMobile(e.target.value)}
                  placeholder="+91 9876543210"
                  className="w-full px-3 py-2 text-sm font-mono bg-[#040814] border border-slate-700 text-white rounded-xl focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Message *
              </label>
              <textarea
                required
                rows={4}
                value={enqMessage}
                onChange={(e) => setEnqMessage(e.target.value)}
                placeholder="Share your use case, target platform, expected monthly verifications, or question..."
                className="w-full px-3 py-2 text-sm bg-[#040814] border border-slate-700 text-white rounded-xl focus:outline-none focus:border-cyan-400"
              />
            </div>

            <button
              type="submit"
              disabled={enqSubmitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 disabled:opacity-50 text-white rounded-xl transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              {enqSubmitting ? 'Submitting Enquiry...' : 'Submit Enquiry'}
            </button>
          </form>
        </div>
      </section>

      {/* WhatsApp Direct Contact Reason Modal */}
      {waModalOpen && companyProfile?.whatsappConfigured && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-[#0A1024] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden text-slate-100">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Contact via WhatsApp</h3>
              <button
                type="button"
                onClick={() => setWaModalOpen(false)}
                className="text-slate-400 hover:text-white"
                aria-label="Close WhatsApp dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-200 mb-1.5">
                  What would you like to contact us about?
                </label>
                <select
                  value={waReason}
                  onChange={(e) => setWaReason(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#040814] border border-slate-700 text-white rounded-xl"
                >
                  {CONTACT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-400 mb-1">
                  Optional Custom Note
                </label>
                <textarea
                  rows={3}
                  value={waCustomMsg}
                  onChange={(e) => setWaCustomMsg(e.target.value)}
                  placeholder="Add company name, platform, or question details..."
                  className="w-full px-3 py-2 text-sm bg-[#040814] border border-slate-700 text-white rounded-xl"
                />
              </div>

              <div className="p-3 rounded-xl bg-[#040814] border border-slate-800 text-slate-400">
                WhatsApp will open with your selected topic pre-filled. Please click Send inside WhatsApp to deliver your message to{' '}
                <strong className="text-white">{companyProfile.companyName}</strong>.
              </div>

              <div className="flex items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setWaModalOpen(false)}
                  className="px-4 py-2 font-medium border border-slate-700 text-slate-300 rounded-xl"
                >
                  Cancel
                </button>
                <a
                  href={buildWhatsappHref()}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setWaModalOpen(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Continue to WhatsApp
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      <footer className="relative z-10 border-t border-slate-800/80 py-8 px-6 text-center text-xs text-slate-500">
        {companyProfile?.companyName || 'INCORRUPT PRIVATE LIMITED'} · INCORRUPT FaceAuth SDK · Commercial Biometric Authentication Platform
      </footer>
    </div>
  );
}
