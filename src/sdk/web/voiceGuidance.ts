export type VoiceLanguage = 'en' | 'hi' | 'hinglish';

export type VoicePromptKey =
  | 'welcome'
  | 'permission_camera'
  | 'permission_gps'
  | 'gps_required_denied'
  | 'gps_optional_denied'
  | 'no_face'
  | 'multi_face'
  | 'too_far'
  | 'too_close'
  | 'too_high'
  | 'too_low'
  | 'too_left'
  | 'too_right'
  | 'centered'
  | 'low_light'
  | 'blurry'
  | 'look_straight'
  | 'turn_left'
  | 'turn_right'
  | 'look_up'
  | 'look_down'
  | 'blink'
  | 'smile'
  | 'return_center'
  | 'liveness_complete'
  | 'challenge_passed'
  | 'challenge_failed'
  | 'verifying'
  | 'verified_success'
  | 'enroll_success'
  | 'duplicate_same_client'
  | 'duplicate_cross_client'
  | 'fail_face_mismatch'
  | 'fail_liveness'
  | 'fail_gps'
  | 'fail_license_expired'
  | 'fail_generic'
  | 'demo_welcome'
  | 'demo_position'
  | 'demo_checking_liveness'
  | 'demo_already_verified';

const PHRASES: Record<VoiceLanguage, Record<VoicePromptKey, string>> = {
  en: {
    welcome: 'Face verification is starting. Please look at the camera.',
    permission_camera: 'Please allow camera permission to begin face verification.',
    permission_gps: 'Capturing device location for security verification.',
    gps_required_denied: 'Location permission is required by this application. Please enable GPS to continue.',
    gps_optional_denied: 'Location access is unavailable. Continuing verification without GPS.',
    no_face: 'No face detected. Please look directly at the camera.',
    multi_face: 'Multiple faces detected. Only one person is allowed in front of the camera.',
    too_far: 'Move closer to the camera.',
    too_close: 'Move slightly back from the camera.',
    too_high: 'Move slightly down so your face stays centered.',
    too_low: 'Move slightly up so your face stays centered.',
    too_left: 'Keep your face centered inside the guide.',
    too_right: 'Keep your face centered inside the guide.',
    centered: 'Keep your face inside the frame. Hold steady.',
    low_light: 'Lighting is too dim. Please move to a brighter area.',
    blurry: 'Camera image is blurry. Please hold steady and clean the lens.',
    look_straight: 'Please look straight at the camera.',
    turn_left: 'Slowly turn your head to the left.',
    turn_right: 'Slowly turn your head to the right.',
    look_up: 'Please look slightly upward.',
    look_down: 'Please look slightly downward.',
    blink: 'Please blink your eyes twice.',
    smile: 'Please smile naturally at the camera.',
    return_center: 'Good. Now return your head to the center and look straight.',
    liveness_complete: 'Liveness check completed. Please hold still.',
    challenge_passed: 'Challenge completed.',
    challenge_failed: 'Liveness check did not complete. Let us retry the challenge.',
    verifying: 'Face captured. Verifying identity with the authentication engine.',
    verified_success: 'Congratulations! Your face has been successfully verified.',
    enroll_success: 'Face enrollment successful. Your biometric template is stored securely.',
    duplicate_same_client: 'Warning. This face is already registered with another User ID. Duplicate enrollment is not allowed.',
    duplicate_cross_client: 'Duplicate face alert detected. Enrollment is restricted for security review.',
    fail_face_mismatch: 'Face verification failed. Face did not match.',
    fail_liveness: 'Face verification failed. Liveness or anti-spoofing check failed.',
    fail_gps: 'Face verification failed. Location verification failed.',
    fail_license_expired: 'Face verification failed. Your license has expired.',
    fail_generic: 'Face verification failed. Please try again.',
    demo_welcome: 'Live face verification demo is starting. Please accept consent and look at the camera.',
    demo_position: 'Center your face clearly inside the biometric frame.',
    demo_checking_liveness: 'Checking liveness and verifying uniqueness. Please hold steady.',
    demo_already_verified: 'Your face is already verified. You cannot verify again.',
  },
  hi: {
    welcome: 'फेस वेरिफिकेशन शुरू होने वाला है। कृपया कैमरे की तरफ देखें।',
    permission_camera: 'कृपया फेस वेरिफिकेशन के लिए कैमरा अनुमति दें।',
    permission_gps: 'सुरक्षा जांच के लिए लोकेशन प्राप्त की जा रही है।',
    gps_required_denied: 'इस ऐप के लिए लोकेशन अनुमति अनिवार्य है। कृपया जीपीएस चालू करें।',
    gps_optional_denied: 'लोकेशन उपलब्ध नहीं है। बिना जीपीएस के वेरिफिकेशन जारी है।',
    no_face: 'चेहरा दिखाई नहीं दे रहा है। कृपया सीधे कैमरे की ओर देखें।',
    multi_face: 'एक से अधिक चेहरे दिखाई दे रहे हैं। केवल एक व्यक्ति कैमरे के सामने रहें।',
    too_far: 'कैमरे के थोड़ा करीब आएं।',
    too_close: 'कैमरे से थोड़ा दूर हटें।',
    too_high: 'अपना चेहरा थोड़ा नीचे करें।',
    too_low: 'अपना चेहरा थोड़ा ऊपर करें।',
    too_left: 'अपना चेहरा फ्रेम के बीच में रखें।',
    too_right: 'अपना चेहरा फ्रेम के बीच में रखें।',
    centered: 'अपना चेहरा फ्रेम के अंदर स्थिर रखें।',
    low_light: 'रोशनी बहुत कम है। कृपया उजाले वाली जगह पर जाएं।',
    blurry: 'तस्वीर धुंधली है। कृपया फोन को स्थिर रखें।',
    look_straight: 'कृपया सीधे कैमरे की तरफ देखें।',
    turn_left: 'कृपया धीरे से अपना सिर बाईं ओर घुमाएं।',
    turn_right: 'कृपया धीरे से अपना सिर दाईं ओर घुमाएं।',
    look_up: 'कृपया थोड़ा ऊपर की ओर देखें।',
    look_down: 'कृपया थोड़ा नीचे की ओर देखें।',
    blink: 'कृपया अपनी आंखें दो बार झपकाएं।',
    smile: 'कृपया कैमरे की ओर देखकर हल्का मुस्कुराएं।',
    return_center: 'बहुत बढ़िया। अब अपना सिर वापस बीच में सीधा करें।',
    liveness_complete: 'लाइवनेस जांच पूरी हो गई है। कृपया स्थिर रहें।',
    challenge_passed: 'चैलेंज पूरा हुआ।',
    challenge_failed: 'लाइवनेस जांच पूरी नहीं हो सकी। कृपया फिर से प्रयास करें।',
    verifying: 'चेहरा कैप्चर हो गया है। पहचान सत्यापित की जा रही है।',
    verified_success: 'बधाई हो! आपका फेस सफलतापूर्वक वेरिफाई हो गया है।',
    enroll_success: 'फेस एनरोलमेंट सफल रहा। डेटा सुरक्षित रूप से सेव हो गया है।',
    duplicate_same_client: 'चेतावनी। यह चेहरा पहले से पंजीकृत है। कृपया डुप्लीकेट खाता न बनाएं।',
    duplicate_cross_client: 'डुप्लीकेट चेहरा पहचाना गया है। कृपया सहायता टीम से संपर्क करें।',
    fail_face_mismatch: 'फेस वेरिफिकेशन असफल रहा। चेहरा मेल नहीं खाया।',
    fail_liveness: 'फेस वेरिफिकेशन असफल रहा। लाइवनेस जांच असफल रही।',
    fail_gps: 'फेस वेरिफिकेशन असफल रहा। लोकेशन सत्यापन असफल रहा।',
    fail_license_expired: 'फेस वेरिफिकेशन असफल रहा। आपका लाइसेंस समाप्त हो चुका है।',
    fail_generic: 'फेस वेरिफिकेशन असफल रहा। कृपया दोबारा कोशिश करें।',
    demo_welcome: 'लाइव फेस वेरिफिकेशन डेमो शुरू हो रहा है। कृपया कैमरे की ओर देखें।',
    demo_position: 'कृपया अपना चेहरा बायोमेट्रिक फ्रेम के बीच में रखें।',
    demo_checking_liveness: 'लाइवनेस और पहचान की जांच की जा रही है। कृपया स्थिर रहें।',
    demo_already_verified: 'आपका चेहरा पहले से सत्यापित है। आप दोबारा सत्यापन नहीं कर सकते।',
  },
  hinglish: {
    welcome: 'Face verification shuru hone wala hai. Kripya camera ki taraf dekhein.',
    permission_camera: 'Face verification ke liye kripya camera permission allow karein.',
    permission_gps: 'Security policy ke liye GPS location check ho rahi hai.',
    gps_required_denied: 'Is app ke liye GPS permission zaroori hai. Kripya location ON karein.',
    gps_optional_denied: 'Location available nahi hai. Bina GPS ke verification aage badh raha hai.',
    no_face: 'Chehra detect nahi hua. Kripya seedhe camera mein dekhein.',
    multi_face: 'Ek se zyada chehre dikh rahe hain. Camera ke samne sirf ek person rahe.',
    too_far: 'Camera ke thoda paas aayein.',
    too_close: 'Camera se thoda peeche hatein.',
    too_high: 'Apna chehra thoda neeche karein.',
    too_low: 'Apna chehra thoda upar karein.',
    too_left: 'Apna face frame ke bilkul center mein rakhein.',
    too_right: 'Apna face frame ke bilkul center mein rakhein.',
    centered: 'Apna face frame ke andar rakhein. Kripya steady rahein.',
    low_light: 'Roshni kam hai. Kripya thodi bright light mein aayein.',
    blurry: 'Camera blurry dikh raha hai. Phone ko steady rakhein.',
    look_straight: 'Seedha camera ki taraf dekhein.',
    turn_left: 'Dheere se apna sir left side ghumayein.',
    turn_right: 'Dheere se apna sir right side ghumayein.',
    look_up: 'Thoda upar ki taraf dekhein.',
    look_down: 'Thoda neeche ki taraf dekhein.',
    blink: 'Apni aankhein do baar blink karein.',
    smile: 'Camera mein dekh kar halka sa smile karein.',
    return_center: 'Bahut badhiya. Ab apna chehra wapas center mein seedha karein.',
    liveness_complete: 'Liveness check complete ho gaya hai. Kripya thoda rukiye.',
    challenge_passed: 'Step complete ho gaya.',
    challenge_failed: 'Liveness challenge poora nahi hua. Chaliye dobara try karte hain.',
    verifying: 'Face capture ho gaya hai. Identity verify ho rahi hai.',
    verified_success: 'Congratulations! Aapka face successfully verified ho gaya hai.',
    enroll_success: 'Face enrollment successful ho gaya hai. Biometric template safely save ho gaya hai.',
    duplicate_same_client: 'Yeh face pehle se dusri User ID ke saath registered hai. Kripya duplicate account na banayein.',
    duplicate_cross_client: 'Duplicate face alert detect hua hai. Is identity ke liye enrollment allowed nahi hai.',
    fail_face_mismatch: 'Face verification failed. Chehra match nahi hua.',
    fail_liveness: 'Face verification failed. Liveness check pass nahi hua.',
    fail_gps: 'Face verification failed. GPS location verify nahi hui.',
    fail_license_expired: 'Face verification failed. Aapka license expire ho chuka hai.',
    fail_generic: 'Face verification failed. Kripya dobara koshish karein.',
    demo_welcome: 'Live face verification demo shuru ho raha hai. Kripya camera ki taraf dekhein.',
    demo_position: 'Apna chehra biometric frame ke bilkul center mein rakhein.',
    demo_checking_liveness: 'Liveness aur uniqueness check ho rahi hai. Kripya steady rahein.',
    demo_already_verified: 'Aapka face pehle se verified hai. Aap dobara verify nahi kar sakte.',
  },
};

export interface QueuedSpeechItem {
  id: number;
  key: VoicePromptKey | 'custom';
  text: string;
  critical?: boolean;
}

export interface VoiceQueueState {
  isSpeaking: boolean;
  currentText: string;
  queueLength: number;
}

export interface VoiceConfig {
  language: VoiceLanguage;
  enabled: boolean;
  volume: number; // 0.0 - 1.0
  rate: number; // 0.7 - 1.4
  onSubtitle?: (text: string, key: VoicePromptKey | 'custom') => void;
  onQueueChange?: (state: VoiceQueueState) => void;
}

function splitIntoSentenceChunks(text: string): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const matches = cleaned.match(/[^.!?।]+[.!?।]*/g);
  if (!matches) return [cleaned];
  return matches.map((s) => s.trim()).filter(Boolean);
}

export class VoiceGuidanceEngine {
  private config: VoiceConfig;
  private queue: QueuedSpeechItem[] = [];
  private isSpeaking = false;
  private currentText = '';
  private nextId = 1;
  private lastKey: VoicePromptKey | 'custom' | null = null;
  private lastSpokenText = '';
  private lastQueuedAt = 0;
  private safetyTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private visibilityListener: (() => void) | null = null;

  constructor(initial?: Partial<VoiceConfig>) {
    this.config = {
      language: initial?.language || 'en',
      enabled: initial?.enabled ?? true,
      volume: initial?.volume ?? 0.95,
      rate: initial?.rate ?? 1.0,
      onSubtitle: initial?.onSubtitle,
      onQueueChange: initial?.onQueueChange,
    };

    if (typeof document !== 'undefined') {
      this.visibilityListener = () => {
        if (document.hidden) {
          // Pause/stop queue safely when tab goes background so stale speech never piles up
          this.stopSpeechOnly();
        }
      };
      document.addEventListener('visibilitychange', this.visibilityListener);
    }
  }

  private emitQueueState() {
    this.config.onQueueChange?.({
      isSpeaking: this.isSpeaking,
      currentText: this.currentText,
      queueLength: this.queue.length,
    });
  }

  updateConfig(partial: Partial<VoiceConfig>) {
    const langChanged = partial.language !== undefined && partial.language !== this.config.language;
    this.config = { ...this.config, ...partial };
    if (!this.config.enabled || langChanged) {
      this.stopSpeechOnly();
    }
  }

  getPhrase(key: VoicePromptKey): string {
    return PHRASES[this.config.language][key] || PHRASES.en[key];
  }

  formatDuplicatePrompt(scope: 'same_client' | 'cross_client', existingExternalUserId?: string): string {
    if (scope === 'same_client' && existingExternalUserId) {
      if (this.config.language === 'hi') {
        return `चेतावनी। यह चेहरा पहले से यूज़र आईडी ${existingExternalUserId} के साथ पंजीकृत है। कृपया डुप्लीकेट खाता न बनाएं।`;
      }
      if (this.config.language === 'hinglish') {
        return `Yeh face pehle se User ID ${existingExternalUserId} ke saath registered hai. Kripya duplicate account na banayein.`;
      }
      return `Warning. This face is already registered with User ID ${existingExternalUserId}. Duplicate account creation is not allowed.`;
    }
    return this.getPhrase('duplicate_cross_client');
  }

  getQueueState(): VoiceQueueState {
    return {
      isSpeaking: this.isSpeaking,
      currentText: this.currentText,
      queueLength: this.queue.length,
    };
  }

  speak(
    key: VoicePromptKey,
    options?: { force?: boolean; minIntervalMs?: number; clearPending?: boolean }
  ) {
    const text = this.getPhrase(key);
    this.enqueue(key, text, options);
  }

  speakCustom(
    text: string,
    options?: { force?: boolean; minIntervalMs?: number; clearPending?: boolean }
  ) {
    this.enqueue('custom', text, options);
  }

  private enqueue(
    key: VoicePromptKey | 'custom',
    text: string,
    options?: { force?: boolean; minIntervalMs?: number; clearPending?: boolean }
  ) {
    if (this.disposed) return;
    const clean = (text || '').trim();
    if (!clean) return;

    const now = Date.now();
    const minInterval = options?.minIntervalMs ?? 2800;

    // Prevent rapid duplicate flooding from 30fps face-detection loops
    if (
      !options?.force &&
      this.lastSpokenText === clean &&
      now - this.lastQueuedAt < minInterval
    ) {
      return;
    }

    // Avoid queuing identical back-to-back sentences while the same sentence is already pending
    if (
      this.queue.some((q) => q.text === clean) ||
      (!options?.force && this.isSpeaking && this.currentText === clean)
    ) {
      return;
    }

    // Only clear un-started pending items for critical terminal outcomes (never mid-utterance unless user cancelled)
    if (options?.clearPending) {
      this.queue = [];
    }

    this.lastKey = key;
    this.lastSpokenText = clean;
    this.lastQueuedAt = now;

    this.queue.push({ id: this.nextId++, key, text: clean, critical: options?.force });
    this.emitQueueState();

    if (!this.isSpeaking) {
      this.drainQueue();
    }
  }

  private clearSafetyTimer() {
    if (this.safetyTimer) {
      clearTimeout(this.safetyTimer);
      this.safetyTimer = null;
    }
  }

  private async drainQueue() {
    if (this.disposed || this.isSpeaking) return;

    while (this.queue.length > 0 && !this.disposed) {
      const next = this.queue.shift()!;
      this.isSpeaking = true;
      this.currentText = next.text;
      this.config.onSubtitle?.(next.text, next.key);
      this.emitQueueState();

      if (!this.config.enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        // Keep subtitle visible cleanly before moving to next queued item
        await new Promise((r) => setTimeout(r, 900));
        this.isSpeaking = false;
        this.currentText = '';
        this.emitQueueState();
        continue;
      }

      const chunks = splitIntoSentenceChunks(next.text);
      for (const chunk of chunks) {
        if (this.disposed || !this.config.enabled) break;
        await this.speakSingleChunk(chunk);
      }

      this.isSpeaking = false;
      this.currentText = '';
      this.emitQueueState();
    }
  }

  private speakSingleChunk(chunk: string): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        this.clearSafetyTimer();
        resolve();
      };

      try {
        const utter = new SpeechSynthesisUtterance(chunk);
        utter.volume = Math.max(0, Math.min(1, this.config.volume));
        utter.rate = Math.max(0.6, Math.min(1.5, this.config.rate));

        const voices = window.speechSynthesis.getVoices();
        const targetLang =
          this.config.language === 'hi'
            ? 'hi-IN'
            : this.config.language === 'hinglish'
              ? 'en-IN'
              : 'en-US';
        utter.lang = targetLang;
        const matched =
          voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(targetLang.split('-')[0]));
        if (matched) utter.voice = matched;

        utter.onend = finish;
        utter.onerror = finish;

        // Safety fallback in case browser speech engine stalls without firing onend
        const estMs = Math.max(3500, Math.min(12000, Math.round((chunk.length * 95) / utter.rate) + 2000));
        this.safetyTimer = setTimeout(finish, estMs);

        window.speechSynthesis.speak(utter);
      } catch {
        finish();
      }
    });
  }

  playTestSequence() {
    this.stopSpeechOnly();
    this.speak('welcome', { force: true });
    this.speak('look_straight', { force: true });
    this.speak('blink', { force: true });
    this.speak('liveness_complete', { force: true });
    this.speak('verified_success', { force: true });
  }

  repeatLast() {
    if (this.lastSpokenText) {
      this.enqueue(this.lastKey || 'custom', this.lastSpokenText, { force: true });
    }
  }

  stopSpeechOnly() {
    this.clearSafetyTimer();
    this.queue = [];
    this.isSpeaking = false;
    this.currentText = '';
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this.emitQueueState();
  }

  dispose() {
    this.disposed = true;
    this.stopSpeechOnly();
    if (this.visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
  }
}
