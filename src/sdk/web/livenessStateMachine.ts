import type { FrameAnalysis } from './faceAuthWeb';

export type ChallengeType =
  | 'look_straight'
  | 'turn_left'
  | 'turn_right'
  | 'look_up'
  | 'look_down'
  | 'blink'
  | 'smile'
  | 'return_center';

export interface ChallengeStatus {
  id: ChallengeType;
  label: string;
  status: 'pending' | 'active' | 'passed' | 'failed';
}

export interface LivenessMachineState {
  status: 'idle' | 'running' | 'paused' | 'completed' | 'failed';
  challenges: ChallengeStatus[];
  currentIndex: number;
  currentChallenge: ChallengeType | null;
  retriesUsed: number;
  maxRetries: number;
  failureReason: string;
  frameCount: number;
  landmarkVariance: number;
  completedIds: ChallengeType[];
}

const CHALLENGE_LABELS: Record<ChallengeType, string> = {
  look_straight: 'Look Straight',
  turn_left: 'Turn Head Left',
  turn_right: 'Turn Head Right',
  look_up: 'Look Up',
  look_down: 'Look Down',
  blink: 'Blink Eyes',
  smile: 'Smile Naturally',
  return_center: 'Return Center',
};

export function buildRandomizedChallenges(pool?: string[]): ChallengeType[] {
  const validPool: ChallengeType[] = (pool || []).filter((c): c is ChallengeType =>
    c in CHALLENGE_LABELS
  );
  if (validPool.length > 0 && pool && pool.length >= 2) {
    // Keep look_straight at start and return_center at end, shuffle middle actions for anti-replay
    const hasStraight = validPool.includes('look_straight');
    const hasReturn = validPool.includes('return_center');
    const middle = validPool.filter((c) => c !== 'look_straight' && c !== 'return_center');
    for (let i = middle.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [middle[i], middle[j]] = [middle[j], middle[i]];
    }
    const seq: ChallengeType[] = [];
    if (hasStraight) seq.push('look_straight');
    seq.push(...middle);
    if (hasReturn) seq.push('return_center');
    return seq.length > 0 ? seq : ['look_straight', 'turn_left', 'blink', 'return_center'];
  }

  const optionalPool: ChallengeType[] = ['turn_left', 'turn_right', 'look_up', 'look_down', 'blink', 'smile'];
  for (let i = optionalPool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [optionalPool[i], optionalPool[j]] = [optionalPool[j], optionalPool[i]];
  }
  return ['look_straight', optionalPool[0], optionalPool[1], optionalPool[2], 'return_center'];
}

export class LivenessChallengeStateMachine {
  private sequence: ChallengeType[];
  private currentIndex = 0;
  private status: LivenessMachineState['status'] = 'idle';
  private retriesUsed = 0;
  private maxRetries: number;
  private timeoutMs: number;
  private stepStartedAt = 0;
  private failureReason = '';

  // Temporal confirmation buffers
  private holdCounter = 0;
  private blinkPhase: 'none' | 'closed' = 'none';
  private prevNose: { x: number; y: number } | null = null;
  private varianceAcc = 0;
  private frameCount = 0;
  private completedSet = new Set<ChallengeType>();

  constructor(options?: {
    challenges?: ChallengeType[];
    maxRetries?: number;
    timeoutMs?: number;
  }) {
    this.sequence = options?.challenges && options.challenges.length > 0
      ? options.challenges
      : buildRandomizedChallenges();
    this.maxRetries = options?.maxRetries ?? 2;
    this.timeoutMs = options?.timeoutMs ?? 12000;
  }

  start(newChallenges?: ChallengeType[]) {
    if (newChallenges && newChallenges.length > 0) {
      this.sequence = newChallenges;
    }
    this.currentIndex = 0;
    this.status = 'running';
    this.retriesUsed = 0;
    this.stepStartedAt = Date.now();
    this.failureReason = '';
    this.holdCounter = 0;
    this.blinkPhase = 'none';
    this.prevNose = null;
    this.varianceAcc = 0;
    this.frameCount = 0;
    this.completedSet.clear();
  }

  pause() {
    if (this.status === 'running') {
      this.status = 'paused';
    }
  }

  resume() {
    if (this.status === 'paused') {
      this.status = 'running';
      this.stepStartedAt = Date.now();
    }
  }

  reset(randomizeFromPool?: string[]) {
    this.sequence = randomizeFromPool ? buildRandomizedChallenges(randomizeFromPool) : buildRandomizedChallenges();
    this.start(this.sequence);
  }

  getState(): LivenessMachineState {
    return {
      status: this.status,
      challenges: this.sequence.map((id, idx) => ({
        id,
        label: CHALLENGE_LABELS[id],
        status:
          this.completedSet.has(id)
            ? 'passed'
            : this.status === 'failed' && idx === this.currentIndex
              ? 'failed'
              : idx === this.currentIndex && this.status === 'running'
                ? 'active'
                : 'pending',
      })),
      currentIndex: this.currentIndex,
      currentChallenge: this.sequence[this.currentIndex] ?? null,
      retriesUsed: this.retriesUsed,
      maxRetries: this.maxRetries,
      failureReason: this.failureReason,
      frameCount: this.frameCount,
      landmarkVariance: Number(
        (this.varianceAcc / Math.max(1, this.frameCount)).toFixed(5)
      ),
      completedIds: Array.from(this.completedSet),
    };
  }

  /**
   * Processes one real-time frame analysis. Returns event info when a challenge advances, fails, or completes.
   */
  processFrame(analysis: FrameAnalysis): {
    advancedTo?: ChallengeType;
    completedAll?: boolean;
    retriedChallenge?: ChallengeType;
    failedAll?: boolean;
  } {
    if (this.status !== 'running') return {};

    if (analysis.faceCount !== 1 || !analysis.landmarks) {
      // Reset hold buffer if face disappears temporarily
      this.holdCounter = 0;
      return {};
    }

    this.frameCount += 1;
    const nose = analysis.landmarks[1];
    if (this.prevNose) {
      const dx = nose.x - this.prevNose.x;
      const dy = nose.y - this.prevNose.y;
      this.varianceAcc += Math.sqrt(dx * dx + dy * dy);
    }
    this.prevNose = { x: nose.x, y: nose.y };

    const activeChallenge = this.sequence[this.currentIndex];
    if (!activeChallenge) {
      this.status = 'completed';
      return { completedAll: true };
    }

    // Check timeout on current active challenge
    if (Date.now() - this.stepStartedAt > this.timeoutMs) {
      if (this.retriesUsed < this.maxRetries) {
        this.retriesUsed += 1;
        this.stepStartedAt = Date.now();
        this.holdCounter = 0;
        this.blinkPhase = 'none';
        return { retriedChallenge: activeChallenge };
      } else {
        this.status = 'failed';
        this.failureReason = `Timed out completing "${CHALLENGE_LABELS[activeChallenge]}" after ${this.retriesUsed + 1} attempts.`;
        return { failedAll: true };
      }
    }

    let matchedThisFrame = false;
    const yaw = analysis.headYawDeg;
    const pitch = analysis.headPitchDeg;

    switch (activeChallenge) {
      case 'look_straight':
      case 'return_center':
        matchedThisFrame = Math.abs(yaw) <= 8.5 && Math.abs(pitch) <= 10;
        if (matchedThisFrame) this.holdCounter += 1;
        else this.holdCounter = Math.max(0, this.holdCounter - 1);
        if (this.holdCounter >= 4) {
          return this.advance(activeChallenge);
        }
        break;

      case 'turn_left':
        // Note: on mirrored front camera preview, either direction >= 10 deg away toward left or mirrored yaw
        // MediaPipe x increases left->right in image coordinates; turning user's head left moves nose toward right or left depending on mirror
        // We check |yaw| >= 10.5 with negative yaw OR explicit directional shift; use signed yaw <= -10 (or >= 10 when mirrored cleanly)
        matchedThisFrame = yaw <= -10 || yaw >= 10.5;
        if (yaw <= -9.5) this.holdCounter += 1;
        else if (yaw >= 10.5) this.holdCounter += 1;
        else this.holdCounter = 0;
        if (this.holdCounter >= 3) {
          return this.advance(activeChallenge);
        }
        break;

      case 'turn_right':
        matchedThisFrame = yaw >= 9.5 || yaw <= -10.5;
        if (matchedThisFrame) this.holdCounter += 1;
        else this.holdCounter = 0;
        if (this.holdCounter >= 3) {
          return this.advance(activeChallenge);
        }
        break;

      case 'look_up':
        matchedThisFrame = pitch <= -6.5;
        if (matchedThisFrame) this.holdCounter += 1;
        else this.holdCounter = 0;
        if (this.holdCounter >= 3) {
          return this.advance(activeChallenge);
        }
        break;

      case 'look_down':
        matchedThisFrame = pitch >= 7.5;
        if (matchedThisFrame) this.holdCounter += 1;
        else this.holdCounter = 0;
        if (this.holdCounter >= 3) {
          return this.advance(activeChallenge);
        }
        break;

      case 'blink': {
        const minEye = Math.min(analysis.eyeOpenLeft, analysis.eyeOpenRight);
        const avgEye = (analysis.eyeOpenLeft + analysis.eyeOpenRight) / 2;
        if (this.blinkPhase === 'none' && (minEye < 0.52 || avgEye < 0.56)) {
          this.blinkPhase = 'closed';
        } else if (this.blinkPhase === 'closed' && avgEye > 0.65) {
          this.blinkPhase = 'none';
          return this.advance(activeChallenge);
        }
        break;
      }

      case 'smile':
        matchedThisFrame = analysis.smileScore >= 0.4;
        if (matchedThisFrame) this.holdCounter += 1;
        else this.holdCounter = 0;
        if (this.holdCounter >= 3) {
          return this.advance(activeChallenge);
        }
        break;
    }

    return {};
  }

  private advance(passedChallenge: ChallengeType) {
    this.completedSet.add(passedChallenge);
    this.holdCounter = 0;
    this.blinkPhase = 'none';
    this.currentIndex += 1;
    this.stepStartedAt = Date.now();

    if (this.currentIndex >= this.sequence.length) {
      this.status = 'completed';
      return { completedAll: true };
    }
    return { advancedTo: this.sequence[this.currentIndex] };
  }
}
