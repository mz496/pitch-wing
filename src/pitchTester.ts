import { PitchDetector } from './pitchDetector';
import { BIRD_SMOOTHING_RATE, snapTarget } from './birdControl';
import { midiToNoteName, OctaveRange, PitchReading } from './types';

// Wide detection range (C2–C6). The game is a narrower special case of this.
const TEST_RANGE: OctaveRange = {
  id: 'test',
  label: 'C2–C6',
  rootMidi: 36,
  topMidi: 84,
  voiceHint: 'Test',
};

const TRACE_SECONDS = 6;
// Trace opacity reaches 1 once clarity has stayed >= CLARITY_HIGH for SUSTAIN_SEC.
const CLARITY_HIGH = 0.9;
const SUSTAIN_SEC = 0.05;
const MIN_OPACITY = 0.2;
const MARGIN_PX = 34; // right margin reserved for the bird dot

// Mirrors PitchWingGame.update() (semitone snap, glide, hold, singing state) on absolute pitch, with no octave clamp.
const BIRD_SINGING_HOLD_SEC = 0.25;
const BIRD_MIN_DT = 0.001;
const BIRD_MAX_DT = 0.05;
const TRACE_LOW = 48; // C3
const TRACE_HIGH = 81; // A5

interface TraceSample {
  t: number;
  midi: number | null;
  opacity: number;
}

export interface PitchTesterElements {
  noteEl: HTMLElement;
  hzEl: HTMLElement;
  levelFill: HTMLElement;
  clarityFill: HTMLElement;
  tuneNeedle: HTMLElement;
  canvas: HTMLCanvasElement;
}

/** Live readout of what the pitch detector hears: note, Hz, cents, clarity, level and a trace. */
export class PitchTester {
  private raf = 0;
  private samples: TraceSample[] = [];
  private highSince: number | null = null;
  private lastFrameT = 0;
  private bird: { midi: number | null; target: number; singing: boolean; lastVoiceT: number } = {
    midi: null,
    target: 0,
    singing: false,
    lastVoiceT: -10,
  };

  // Note name is split into fixed-width slots (letter, accidental, octave) so the layout never shifts.
  private readonly letterEl = document.createElement('span');
  private readonly accidentalEl = document.createElement('span');
  private readonly octaveEl = document.createElement('span');

  constructor(
    private readonly detector: PitchDetector,
    private readonly els: PitchTesterElements,
  ) {
    for (const [el, cls] of [
      [this.letterEl, 'pt-slot pt-slot-letter'],
      [this.accidentalEl, 'pt-slot pt-slot-acc'],
      [this.octaveEl, 'pt-slot pt-slot-oct'],
    ] as const) {
      el.className = cls;
      els.noteEl.appendChild(el);
    }
  }

  private setNote(midi: number | null): void {
    const m = midi === null ? null : /^([A-G])(#?)(-?\d+)$/.exec(midiToNoteName(midi));
    this.letterEl.textContent = m ? m[1] : '–';
    this.accidentalEl.textContent = m ? m[2] : '';
    this.octaveEl.textContent = m ? m[3] : '';
  }

  // Fixed-width "1046.5 Hz" (right-aligned in a monospace font) so digits don't jump around.
  private setHz(hz: number | null): void {
    this.els.hzEl.textContent = `${(hz === null ? '–' : hz.toFixed(1)).padStart(6)} Hz`;
  }

  public isRunning(): boolean {
    return this.raf !== 0;
  }

  public start(): void {
    if (this.raf) return;
    this.samples = [];
    this.highSince = null;
    this.lastFrameT = performance.now() / 1000;
    this.bird = { midi: null, target: 0, singing: false, lastVoiceT: -10 };
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      this.frame(performance.now() / 1000);
    };
    this.raf = requestAnimationFrame(tick);
  }

  public stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.samples = [];
    this.highSince = null;
    this.showIdle();
    this.drawTrace(0);
  }

  public showIdle(): void {
    this.setNote(null);
    this.setHz(null);
    this.els.levelFill.style.width = '0%';
    this.els.clarityFill.style.width = '0%';
    this.els.tuneNeedle.style.left = '50%';
  }

  private stepBird(reading: PitchReading | null, now: number): void {
    const dt = Math.min(BIRD_MAX_DT, Math.max(BIRD_MIN_DT, now - this.lastFrameT));
    this.lastFrameT = now;
    const b = this.bird;
    if (reading) {
      if (b.midi === null) {
        b.target = Math.round(reading.midi);
        b.midi = b.target;
      } else {
        b.target = snapTarget(b.target, reading.midi);
      }
      b.singing = true;
      b.lastVoiceT = now;
    } else if (now - b.lastVoiceT > BIRD_SINGING_HOLD_SEC) {
      b.singing = false;
    }
    if (b.midi !== null) b.midi += (b.target - b.midi) * (1 - Math.exp(-BIRD_SMOOTHING_RATE * dt));
  }

  private frame(now: number): void {
    const reading = this.detector.detect(TEST_RANGE, now);
    this.stepBird(reading, now);
    const level = this.detector.getLevel();
    this.els.levelFill.style.width = `${Math.round(level * 100)}%`;

    if (reading && reading.clarity >= CLARITY_HIGH) {
      if (this.highSince === null) this.highSince = now;
    } else {
      this.highSince = null;
    }
    const held = this.highSince === null ? 0 : now - this.highSince;
    const opacity = MIN_OPACITY + (1 - MIN_OPACITY) * Math.min(1, held / SUSTAIN_SEC);

    this.samples.push({ t: now, midi: reading ? reading.midi : null, opacity });
    while (this.samples.length && now - this.samples[0].t > TRACE_SECONDS) this.samples.shift();

    if (reading) {
      const rounded = Math.round(reading.midi);
      const cents = Math.round((reading.midi - rounded) * 100);
      this.setNote(reading.midi);
      this.setHz(reading.frequency);
      this.els.clarityFill.style.width = `${Math.round(reading.clarity * 100)}%`;
      this.els.tuneNeedle.style.left = `${50 + Math.max(-50, Math.min(50, cents))}%`;
    } else {
      this.setNote(null);
      this.setHz(null);
      this.els.clarityFill.style.width = '0%';
      this.els.tuneNeedle.style.left = '50%';
    }
    this.drawTrace(now);
  }

  private drawTrace(now: number): void {
    const canvas = this.els.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    // Fixed scale: semitone lines, thicker line + label at each C (where the octave number changes).
    const y = (midi: number) => h - ((midi - (TRACE_LOW - 0.5)) / (TRACE_HIGH - TRACE_LOW + 1)) * h;
    ctx.font = `bold ${Math.round(12 * dpr)}px system-ui, sans-serif`;
    ctx.textBaseline = 'bottom';
    for (let m = TRACE_LOW; m <= TRACE_HIGH; m++) {
      const isC = m % 12 === 0;
      ctx.strokeStyle = isC ? '#7DD3FC' : '#E0F2FE';
      ctx.lineWidth = (isC ? 2 : 1) * dpr;
      ctx.beginPath();
      ctx.moveTo(0, y(m));
      ctx.lineTo(w, y(m));
      ctx.stroke();
      if (isC) {
        ctx.fillStyle = '#0369A1';
        ctx.fillText(midiToNoteName(m), 6 * dpr, y(m) - 3 * dpr);
      }
    }

    const plotRight = w - MARGIN_PX * dpr;
    const xOf = (t: number) => plotRight - ((now - t) / TRACE_SECONDS) * plotRight;
    const clampY = (v: number) => Math.max(0, Math.min(h, v));

    // Trace: opacity ramps to 1 after clarity stays high for SUSTAIN_SEC, so shaky detections look faint.
    ctx.lineWidth = 2.5 * dpr;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let i = 1; i < this.samples.length; i++) {
      const prev = this.samples[i - 1];
      const cur = this.samples[i];
      if (prev.midi === null || cur.midi === null) continue;
      ctx.strokeStyle = `rgba(2, 132, 199, ${cur.opacity.toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(xOf(prev.t), clampY(y(prev.midi)));
      ctx.lineTo(xOf(cur.t), clampY(y(cur.midi)));
      ctx.stroke();
    }

    // Bird dot in the right margin: where the bird would be, filled while "singing", hollow when idle.
    if (this.raf !== 0 && this.bird.midi !== null) {
      const birdMidi = this.bird.midi;
      const cx = plotRight + (MARGIN_PX * dpr) / 2;
      const cy = clampY(y(birdMidi));
      ctx.beginPath();
      ctx.arc(cx, cy, 7 * dpr, 0, Math.PI * 2);
      if (this.bird.singing) {
        ctx.fillStyle = '#F97316';
        ctx.fill();
      } else {
        ctx.lineWidth = 2.5 * dpr;
        ctx.strokeStyle = '#F97316';
        ctx.stroke();
      }
    }

  }
}
