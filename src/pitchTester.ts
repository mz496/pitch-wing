import { PitchDetector } from './pitchDetector';
import { midiToFreq, midiToNoteName, OctaveRange } from './types';

// Wide range (C2–C6) so the tester isn't biased by the octave picked for the game.
const TEST_RANGE: OctaveRange = {
  id: 'test',
  label: 'C2–C6',
  rootMidi: 36,
  topMidi: 84,
  voiceHint: 'Test',
};

const TRACE_SECONDS = 6;
const TRACE_LOW = 48; // C3
const TRACE_HIGH = 81; // A5

interface TraceSample {
  t: number;
  midi: number | null;
}

export interface PitchTesterElements {
  noteEl: HTMLElement;
  detailEl: HTMLElement;
  levelFill: HTMLElement;
  clarityFill: HTMLElement;
  tuneNeedle: HTMLElement;
  canvas: HTMLCanvasElement;
}

/** Live readout of what the pitch detector hears: note, Hz, cents, clarity, level and a trace. */
export class PitchTester {
  private raf = 0;
  private samples: TraceSample[] = [];

  constructor(
    private readonly detector: PitchDetector,
    private readonly els: PitchTesterElements,
  ) {}

  public isRunning(): boolean {
    return this.raf !== 0;
  }

  public start(): void {
    if (this.raf) return;
    this.samples = [];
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
    this.showIdle('Not listening');
    this.drawTrace(0);
  }

  public showIdle(message: string): void {
    this.els.noteEl.textContent = '–';
    this.els.detailEl.textContent = message;
    this.els.levelFill.style.width = '0%';
    this.els.clarityFill.style.width = '0%';
    this.els.tuneNeedle.style.left = '50%';
  }

  private frame(now: number): void {
    const reading = this.detector.detect(TEST_RANGE, now);
    const level = this.detector.getLevel();
    this.els.levelFill.style.width = `${Math.round(level * 100)}%`;

    this.samples.push({ t: now, midi: reading ? reading.midi : null });
    while (this.samples.length && now - this.samples[0].t > TRACE_SECONDS) this.samples.shift();

    if (reading) {
      const rounded = Math.round(reading.midi);
      const cents = Math.round((reading.midi - rounded) * 100);
      this.els.noteEl.textContent = midiToNoteName(reading.midi);
      this.els.detailEl.textContent =
        `${reading.frequency.toFixed(1)} Hz · ${cents > 0 ? '+' : ''}${cents} cents · ` +
        `target ${midiToFreq(rounded).toFixed(1)} Hz`;
      this.els.clarityFill.style.width = `${Math.round(reading.clarity * 100)}%`;
      this.els.tuneNeedle.style.left = `${50 + Math.max(-50, Math.min(50, cents))}%`;
    } else {
      this.els.noteEl.textContent = '–';
      this.els.detailEl.textContent = level > 0.05 ? 'Sound heard, no clear pitch' : 'Listening… sing or hum a note';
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

    ctx.strokeStyle = '#0284C7';
    ctx.lineWidth = 2.5 * dpr;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    let penDown = false;
    ctx.beginPath();
    for (const s of this.samples) {
      if (s.midi === null) {
        penDown = false;
        continue;
      }
      const x = w - ((now - s.t) / TRACE_SECONDS) * w;
      const yy = Math.max(0, Math.min(h, y(s.midi)));
      if (penDown) ctx.lineTo(x, yy);
      else ctx.moveTo(x, yy);
      penDown = true;
    }
    ctx.stroke();
  }
}
