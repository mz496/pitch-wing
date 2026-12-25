import { midiToFreq } from './types';

interface NavigatorWithAudioSession extends Navigator {
  audioSession?: { type: string };
}

export function ensurePlayAndRecordAudioSession(): void {
  if (typeof navigator === 'undefined' || !('audioSession' in navigator)) return;
  const nav = navigator as NavigatorWithAudioSession;
  if (!nav.audioSession) return;
  try {
    if (nav.audioSession.type !== 'play-and-record') {
      nav.audioSession.type = 'play-and-record';
    }
  } catch {
    // Ignore browsers where audioSession.type is read-only or unsupported
  }
}

/**
 * Lightweight Web Audio synthesizer for Pitch Wing.
 * - Avoids global pointerdown AudioContext creation so iOS Safari does not lock
 *   AudioSession into a playback-only category before getUserMedia().
 * - Synthesizes pure, warm Web Audio reference pitches on the exact frequency of the selected octave root.
 * - Synthesizes crisp UI tap and Game Over sound effects.
 * - Per spec: no audio flourish on pipe clear and no background music.
 */
export class SoundManager {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;

  constructor() {
    ensurePlayAndRecordAudioSession();
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx && this.ctx.state !== 'closed') {
      return this.ctx;
    }
    ensurePlayAndRecordAudioSession();
    const AudioCtx =
      globalThis.AudioContext ??
      (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      const ctx = new AudioCtx();
      const gain = ctx.createGain();
      gain.gain.value = 0.72;
      gain.connect(ctx.destination);
      this.ctx = ctx;
      this.sfxGain = gain;
      return ctx;
    } catch {
      this.ctx = null;
      this.sfxGain = null;
      return null;
    }
  }

  public unlock(): AudioContext | null {
    ensurePlayAndRecordAudioSession();
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  }

  public getContext(): AudioContext | null {
    return this.ctx && this.ctx.state !== 'closed' ? this.ctx : null;
  }

  public suspend(): void {
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  public async resetContext(): Promise<void> {
    const oldCtx = this.ctx;
    this.ctx = null;
    this.sfxGain = null;
    if (oldCtx && oldCtx.state !== 'closed') {
      await oldCtx.close().catch(() => {});
    }
    ensurePlayAndRecordAudioSession();
  }

  /**
   * Plays a clear, warm reference pitch tone at the exact MIDI note frequency.
   * Used on each beat of the 3-2-1 countdown and when previewing an octave.
   */
  public playReferencePitch(midi: number, durationSec = 0.48, volume = 0.42): void {
    const ctx = this.getContext();
    const dest = this.sfxGain;
    if (!ctx || !dest) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const freq = midiToFreq(midi);

    // Master envelope gain
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.02);
    env.gain.exponentialRampToValueAtTime(volume * 0.65, now + durationSec * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    env.connect(dest);

    // Pure fundamental sine (main vocal pitch reference)
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    const g1 = ctx.createGain();
    g1.gain.value = 0.78;
    osc1.connect(g1).connect(env);

    // Gentle warm triangle overtone for phone speaker audibility (especially on C3)
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq, now);
    const g2 = ctx.createGain();
    g2.gain.value = 0.16;
    osc2.connect(g2).connect(env);

    // Soft 2nd harmonic shimmer that fades quickly
    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 2, now);
    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.12, now);
    g3.gain.exponentialRampToValueAtTime(0.001, now + durationSec * 0.45);
    osc3.connect(g3).connect(env);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc1.stop(now + durationSec + 0.03);
    osc2.stop(now + durationSec + 0.03);
    osc3.stop(now + durationSec + 0.03);
  }

  /**
   * Soft tap click for UI interactions.
   */
  public playUiTap(): void {
    const ctx = this.getContext();
    const dest = this.sfxGain;
    if (!ctx || !dest) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.055);

    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

    osc.connect(gain).connect(dest);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /**
   * Distinct but gentle game over bonk + descending tone.
   */
  public playGameOver(): void {
    const ctx = this.getContext();
    const dest = this.sfxGain;
    if (!ctx || !dest) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    // Soft impact thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(170, now);
    thud.frequency.exponentialRampToValueAtTime(68, now + 0.14);
    thudGain.gain.setValueAtTime(0.32, now);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    thud.connect(thudGain).connect(dest);
    thud.start(now);
    thud.stop(now + 0.18);

    // Gentle descending two-note sigh
    const notes = [330, 247];
    notes.forEach((freq, idx) => {
      const start = now + 0.06 + idx * 0.14;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.94, start + 0.22);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.22, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
      osc.connect(gain).connect(dest);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  }

  public dispose(): void {
    const oldCtx = this.ctx;
    this.ctx = null;
    this.sfxGain = null;
    if (oldCtx && oldCtx.state !== 'closed') {
      void oldCtx.close().catch(() => {});
    }
  }
}
