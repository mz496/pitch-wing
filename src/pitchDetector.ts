import { ensurePlayAndRecordAudioSession } from './sound';
import { freqToMidi, midiToFreq, MicBlockReason, MicStatus, OctaveRange, PitchReading } from './types';

/**
 * Real-time YIN autocorrelation pitch detector using Web Audio AnalyserNode.
 * Tuned specifically for human singing voice within a selectable 1-octave range
 * with half-pitch (semitone) accuracy and low latency.
 */
export class PitchDetector {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private buffer: Float32Array<ArrayBuffer> = new Float32Array(2048);
  private status: MicStatus = 'idle';
  private lastError = '';
  private blockReason: MicBlockReason = 'none';
  private lastRms = 0;
  private pendingRequest: Promise<MicStatus> | null = null;
  private recentMidis: number[] = [];
  private lastReading: PitchReading | null = null;
  private lastValidTime = 0;

  public getStatus(): MicStatus {
    return this.status;
  }

  public getError(): string {
    return this.lastError;
  }

  public getBlockReason(): MicBlockReason {
    return this.blockReason;
  }

  public getLevel(): number {
    if (this.status !== 'active') return 0;
    return Math.max(0, Math.min(1, this.lastRms * 12));
  }

  public isActive(): boolean {
    return this.status === 'active' && this.analyser !== null;
  }

  private detectEnvironmentBlock(): { reason: MicBlockReason; error: string } {
    const isOpaqueOrigin =
      typeof window !== 'undefined' &&
      (window.origin === 'null' || window.location?.origin === 'null');
    if (isOpaqueOrigin) {
      return { reason: 'opaque_origin', error: 'Invalid security origin (sandboxed frame)' };
    }

    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      return { reason: 'insecure_context', error: 'HTTPS required for mic' };
    }

    const policyBlocked =
      typeof document !== 'undefined' &&
      (document as unknown as { permissionsPolicy?: { allowsFeature?: (f: string) => boolean } })
        .permissionsPolicy?.allowsFeature?.('microphone') === false;
    if (policyBlocked) {
      return { reason: 'permissions_policy', error: 'Blocked by frame policy' };
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      return { reason: 'unsupported', error: 'Microphone not supported' };
    }

    return { reason: 'none', error: '' };
  }

  private classifyError(err: unknown): {
    status: MicStatus;
    reason: MicBlockReason;
    error: string;
    name: string;
    message: string;
  } {
    const name = err instanceof Error ? err.name : '';
    const message = err instanceof Error ? err.message : String(err ?? '');
    const lowerMsg = message.toLowerCase();
    const env = this.detectEnvironmentBlock();

    const isAudioSessionErr = /audio\s*session|category.*capture/i.test(message);
    if (isAudioSessionErr) {
      return {
        status: 'unavailable',
        reason: 'audio_session',
        error: 'Blocked by mobile audio session',
        name,
        message,
      };
    }

    const isSecurityOriginErr =
      name === 'SecurityError' ||
      lowerMsg.includes('invalid security origin') ||
      lowerMsg.includes('secure origin');

    if (isSecurityOriginErr) {
      if (env.reason === 'insecure_context') {
        return {
          status: 'unavailable',
          reason: 'insecure_context',
          error: 'HTTPS required for mic',
          name,
          message,
        };
      }
      if (env.reason === 'permissions_policy' || lowerMsg.includes('policy')) {
        return {
          status: 'denied',
          reason: 'permissions_policy',
          error: 'Blocked by frame policy',
          name,
          message,
        };
      }
      return {
        status: 'unavailable',
        reason: 'opaque_origin',
        error: 'Invalid security origin (sandboxed frame)',
        name,
        message,
      };
    }

    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      if (env.reason === 'permissions_policy' || lowerMsg.includes('policy')) {
        return {
          status: 'denied',
          reason: 'permissions_policy',
          error: 'Blocked by frame policy',
          name,
          message,
        };
      }
      if (env.reason === 'opaque_origin') {
        return {
          status: 'unavailable',
          reason: 'opaque_origin',
          error: 'Invalid security origin (sandboxed frame)',
          name,
          message,
        };
      }
      return {
        status: 'denied',
        reason: 'permission_denied',
        error: 'Permission blocked',
        name,
        message,
      };
    }

    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        status: 'unavailable',
        reason: 'not_found',
        error: 'No microphone found',
        name,
        message,
      };
    }

    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return {
        status: 'denied',
        reason: 'busy',
        error: 'Mic busy in another app',
        name,
        message,
      };
    }

    return {
      status: 'unavailable',
      reason: env.reason !== 'none' ? env.reason : 'other',
      error: message || env.error || 'Microphone unavailable',
      name,
      message,
    };
  }

  public checkAvailability(): MicStatus {
    const env = this.detectEnvironmentBlock();
    if (env.reason !== 'none') {
      this.status = env.reason === 'permissions_policy' ? 'denied' : 'unavailable';
      this.blockReason = env.reason;
      this.lastError = env.error;
    } else if (this.status === 'unavailable') {
      this.status = 'idle';
      this.blockReason = 'none';
      this.lastError = '';
    }
    return this.status;
  }

  public resumeContext(): void {
    ensurePlayAndRecordAudioSession();
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
  }

  public requestMic(
    getOrCreateContext?: () => AudioContext | null,
    onStatusChange?: () => void,
    prepareForCapture?: () => void,
    resetOutputContext?: () => Promise<void>,
  ): Promise<MicStatus> {
    // Reuse live stream if already active
    const hasLiveTrack =
      this.stream?.getAudioTracks().some((t) => t.readyState === 'live') ?? false;
    if (this.status === 'active' && hasLiveTrack && this.analyser) {
      ensurePlayAndRecordAudioSession();
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      return Promise.resolve('active');
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      const env = this.detectEnvironmentBlock();
      this.status = 'unavailable';
      this.blockReason = env.reason !== 'none' ? env.reason : 'unsupported';
      this.lastError = env.error || 'Microphone not supported';
      console.warn('[PitchWing] Microphone API unavailable:', this.lastError);
      onStatusChange?.();
      return Promise.resolve(this.status);
    }

    // On iOS Safari/WebKit, switch AudioSession to play-and-record BEFORE getUserMedia
    // and suspend any existing output AudioContext synchronously without breaking gesture activation.
    prepareForCapture?.();
    ensurePlayAndRecordAudioSession();

    // Invoke getUserMedia({ audio: true }) directly and synchronously inside the user gesture handler
    let gumPromise: Promise<MediaStream>;
    try {
      gumPromise = navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (syncErr) {
      const classified = this.classifyError(syncErr);
      this.status = classified.status;
      this.blockReason = classified.reason;
      this.lastError = classified.error;
      this.lastRms = 0;
      console.warn('[PitchWing] getUserMedia failed:', classified.name || 'Error', classified.message);
      onStatusChange?.();
      return Promise.resolve(this.status);
    }

    this.status = 'requesting';
    this.blockReason = 'none';
    this.lastError = '';
    onStatusChange?.();

    const requestPromise = (async (): Promise<MicStatus> => {
      try {
        let stream: MediaStream;
        try {
          stream = await gumPromise;
        } catch (firstErr) {
          const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr ?? '');
          const isAudioSessionErr = /audio\s*session|category/i.test(firstMsg);
          if (!isAudioSessionErr) {
            throw firstErr;
          }
          // Close any existing output AudioContext and let WebKit auto-negotiate AudioSession on retry
          if (this.audioCtx && this.audioCtx.state !== 'closed') {
            await this.audioCtx.close().catch(() => {});
            this.audioCtx = null;
          }
          await resetOutputContext?.();
          if (typeof navigator !== 'undefined' && 'audioSession' in navigator) {
            const nav = navigator as Navigator & { audioSession?: { type: string } };
            if (nav.audioSession) {
              try {
                nav.audioSession.type = 'auto';
              } catch {}
            }
          }
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }

        ensurePlayAndRecordAudioSession();
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        const activeCtx = getOrCreateContext?.() ?? this.audioCtx ?? (Ctx ? new Ctx() : null);
        if (!activeCtx) {
          throw new Error('AudioContext unavailable');
        }
        if (activeCtx.state === 'suspended') {
          await activeCtx.resume().catch(() => {});
        }

        // Clean up any previous stream before wiring the new one
        if (this.source) {
          try {
            this.source.disconnect();
          } catch {}
        }
        if (this.stream) {
          for (const track of this.stream.getTracks()) {
            track.stop();
          }
        }

        const analyser = activeCtx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0;

        const source = activeCtx.createMediaStreamSource(stream);
        source.connect(analyser);

        for (const track of stream.getAudioTracks()) {
          track.addEventListener('ended', () => {
            if (this.stream === stream) {
              this.status = 'idle';
              this.blockReason = 'none';
              this.lastError = 'Microphone disconnected';
              this.lastRms = 0;
              onStatusChange?.();
            }
          });
        }

        this.audioCtx = activeCtx;
        this.analyser = analyser;
        this.stream = stream;
        this.source = source;
        this.buffer = new Float32Array(analyser.fftSize);
        this.recentMidis = [];
        this.lastRms = 0;
        this.lastError = '';
        this.blockReason = 'none';
        this.status = 'active';
        onStatusChange?.();
        return this.status;
      } catch (err) {
        const classified = this.classifyError(err);
        let inIframe = false;
        try {
          inIframe = typeof window !== 'undefined' && window.self !== window.top;
        } catch {
          inIframe = true;
        }
        console.warn('[PitchWing] getUserMedia failed:', classified.name || 'Error', classified.message, {
          origin: typeof window !== 'undefined' ? window.origin : 'unknown',
          isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
          inIframe,
          blockReason: classified.reason,
        });

        this.status = classified.status;
        this.blockReason = classified.reason;
        this.lastError = classified.error;
        this.lastRms = 0;
        onStatusChange?.();
        return this.status;
      } finally {
        this.pendingRequest = null;
      }
    })();

    this.pendingRequest = requestPromise;
    return requestPromise;
  }

  public detect(octave: OctaveRange, nowSec: number): PitchReading | null {
    if (this.status !== 'active' || !this.analyser || !this.audioCtx) {
      this.lastRms = 0;
      return null;
    }

    if (this.audioCtx.state === 'suspended') {
      this.lastRms = 0;
      return null;
    }

    this.analyser.getFloatTimeDomainData(this.buffer);

    // 1. Compute RMS energy gate
    let sumSq = 0;
    const len = this.buffer.length;
    for (let i = 0; i < len; i++) {
      const s = this.buffer[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / len);
    this.lastRms = rms;

    if (rms < 0.008) {
      if (nowSec - this.lastValidTime > 0.18) {
        this.recentMidis.length = 0;
        this.lastReading = null;
      }
      return null;
    }

    // 2. Focus lag search to [rootMidi - 3, topMidi + 3] to prevent octave flips
    const sampleRate = this.audioCtx.sampleRate;
    const minFreq = midiToFreq(octave.rootMidi - 3);
    const maxFreq = midiToFreq(octave.topMidi + 3);
    const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
    const maxTau = Math.min(Math.floor(len / 2) - 1, Math.ceil(sampleRate / minFreq));

    if (maxTau <= minTau + 2) {
      return null;
    }

    // 3. YIN difference function + cumulative mean normalized difference (CMNDF)
    const yinLen = maxTau + 2;
    const diff = new Float32Array(yinLen);
    const halfLen = Math.floor(len / 2);

    for (let tau = 1; tau < yinLen; tau++) {
      let acc = 0;
      for (let i = 0; i < halfLen; i++) {
        const d = this.buffer[i] - this.buffer[i + tau];
        acc += d * d;
      }
      diff[tau] = acc;
    }

    const cmndf = new Float32Array(yinLen);
    cmndf[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau < yinLen; tau++) {
      runningSum += diff[tau];
      cmndf[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
    }

    // 4. Absolute threshold search within vocal octave window
    const threshold = 0.16;
    let bestTau = -1;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (cmndf[tau] < threshold) {
        while (tau + 1 <= maxTau && cmndf[tau + 1] < cmndf[tau]) {
          tau++;
        }
        bestTau = tau;
        break;
      }
    }

    // Fallback to global minimum in range if clarity is still decent
    if (bestTau === -1) {
      let minVal = 0.28;
      for (let tau = minTau; tau <= maxTau; tau++) {
        if (cmndf[tau] < minVal) {
          minVal = cmndf[tau];
          bestTau = tau;
        }
      }
    }

    if (bestTau === -1) {
      return null;
    }

    // 5. Parabolic interpolation around bestTau for sub-sample frequency precision
    let refinedTau = bestTau;
    if (bestTau > 1 && bestTau < yinLen - 1) {
      const s0 = cmndf[bestTau - 1];
      const s1 = cmndf[bestTau];
      const s2 = cmndf[bestTau + 1];
      const denom = 2 * (2 * s1 - s2 - s0);
      if (Math.abs(denom) > 1e-6) {
        refinedTau = bestTau + (s2 - s0) / denom;
      }
    }

    const frequency = sampleRate / refinedTau;
    const clarity = Math.max(0, Math.min(1, 1 - cmndf[bestTau]));
    if (!Number.isFinite(frequency) || frequency < minFreq * 0.9 || frequency > maxFreq * 1.1) {
      return null;
    }

    const rawMidi = freqToMidi(frequency);

    // 6. 3-sample median filter to reject single-frame vocal crackles
    this.recentMidis.push(rawMidi);
    if (this.recentMidis.length > 3) {
      this.recentMidis.shift();
    }
    const sorted = [...this.recentMidis].sort((a, b) => a - b);
    const smoothedMidi = sorted[Math.floor(sorted.length / 2)];

    const semitone = smoothedMidi - octave.rootMidi;
    const nearestSemitone = Math.round(semitone);
    const centsOff = Math.round((semitone - nearestSemitone) * 100);

    this.lastValidTime = nowSec;
    this.lastReading = {
      frequency,
      midi: smoothedMidi,
      semitone,
      centsOff,
      clarity,
      rms,
    };
    return this.lastReading;
  }

  public dispose(): void {
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {}
      this.source = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.analyser = null;
    this.audioCtx = null;
    this.status = 'idle';
  }
}
