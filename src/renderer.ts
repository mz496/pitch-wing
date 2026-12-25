import {
  BirdState,
  Cloud,
  GameScreen,
  isNaturalNote,
  midiToNoteName,
  midiToPitchClass,
  OctaveRange,
  Pipe,
} from './types';
import { LEVELS, NOTE_COUNT } from './levels';

const UI_FONT = 'system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';
const PIPE_COLOR = '#00BAC8';
const PIPE_CLEARED_COLOR = '#4DE678';
const SKY_WIPE_SECONDS = 0.6;
const LEVEL_BANNER_SECONDS = 1.7;

export interface LayoutMetrics {
  width: number;
  height: number;
  playTop: number;
  playBottom: number;
  playHeight: number;
  semitoneStep: number;
  birdX: number;
  birdHitRadius: number;
  birdVisualScale: number;
  pipeWidth: number;
  rulerWidth: number;
  compact: boolean;
}

export interface RenderContextState {
  screen: GameScreen;
  layout: LayoutMetrics;
  octave: OctaveRange;
  bird: BirdState;
  pipes: Pipe[];
  clouds: Cloud[];
  score: number;
  countdownValue: number;
  countdownFrac: number; // 0..1 progress within current countdown beat
  currentNote: string;
  targetPipe: Pipe | null;
  showNoteRail: boolean;
  time: number;
  levelIndex: number;
  prevLevelIndex: number;
  levelAge: number; // seconds since the last level change
  scoreAge: number; // seconds since the last point
  micLevel: number | null; // 0..1, null when no live mic (hidden)
}

export function computeLayout(width: number, height: number): LayoutMetrics {
  const compact = height < 500 || width < 500;

  // Proportions measured from the reference: 12 notes (C..B) spaced 4.49% of the height apart,
  // with C sitting at 76.25% of the height. Everything else is sized in semitone-steps.
  const semitoneStep = height * 0.0449;
  const playBottom = height * 0.7625;
  const playTop = playBottom - (NOTE_COUNT - 1) * semitoneStep;
  const playHeight = playBottom - playTop;

  const rulerWidth = width < 480 ? 48 : 58;
  const birdX = width * 0.256;

  const birdHitRadius = semitoneStep * 0.3;
  const birdVisualScale = Math.max(0.6, Math.min(1.5, semitoneStep / 43.1));
  const pipeWidth = semitoneStep * 0.766;

  return {
    width,
    height,
    playTop,
    playBottom,
    playHeight,
    semitoneStep,
    birdX,
    birdHitRadius,
    birdVisualScale,
    pipeWidth,
    rulerWidth,
    compact,
  };
}

export function semitoneToY(semitone: number, layout: LayoutMetrics): number {
  const clamped = Math.max(-0.35, Math.min(NOTE_COUNT - 1 + 0.35, semitone));
  return layout.playBottom - clamped * layout.semitoneStep;
}

export function yToSemitone(y: number, layout: LayoutMetrics): number {
  const raw = (layout.playBottom - y) / layout.semitoneStep;
  return Math.max(0, Math.min(NOTE_COUNT - 1, raw));
}

export class GameRenderer {
  private ctx: CanvasRenderingContext2D;

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  public render(state: RenderContextState): void {
    const { ctx } = this;
    const { layout, screen } = state;

    ctx.save();
    this.drawSky(state);
    this.drawClouds(state.clouds, layout);

    if (state.showNoteRail && (screen === 'countdown' || screen === 'playing' || screen === 'gameover')) {
      this.drawPitchRuler(state);
    }

    if (screen === 'playing' || screen === 'gameover') {
      this.drawPipes(state);
    }

    this.drawCardinal(state);

    if (state.showNoteRail && (screen === 'countdown' || screen === 'playing')) {
      this.drawBirdNoteBadge(state);
    }

    if (screen === 'countdown') {
      this.drawCountdown(state);
    }

    if (screen === 'countdown' || screen === 'playing') {
      this.drawScoreCounter(state);
    }

    if (screen === 'playing') {
      this.drawLevelBanner(state);
    }

    ctx.restore();
  }

  private skyGradient(top: string, bottom: string, height: number): CanvasGradient {
    const grad = this.ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, top);
    grad.addColorStop(1, bottom);
    return grad;
  }

  /** Level sky gradient; on a level change the new sky wipes in from the right with a soft bright edge. */
  private drawSky(state: RenderContextState): void {
    const { ctx } = this;
    const { layout, levelIndex, prevLevelIndex, levelAge } = state;
    const cur = LEVELS[levelIndex];
    const prev = LEVELS[prevLevelIndex];

    const p = Math.max(0, Math.min(1, levelAge / SKY_WIPE_SECONDS));
    if (p >= 1 || levelIndex === prevLevelIndex) {
      ctx.fillStyle = this.skyGradient(cur.skyTop, cur.skyBottom, layout.height);
      ctx.fillRect(0, 0, layout.width, layout.height);
      return;
    }

    ctx.fillStyle = this.skyGradient(prev.skyTop, prev.skyBottom, layout.height);
    ctx.fillRect(0, 0, layout.width, layout.height);

    const edgeX = layout.width * (1 - p);
    ctx.fillStyle = this.skyGradient(cur.skyTop, cur.skyBottom, layout.height);
    ctx.fillRect(edgeX, 0, layout.width - edgeX, layout.height);

    const band = ctx.createLinearGradient(edgeX - 50, 0, edgeX + 14, 0);
    band.addColorStop(0, 'rgba(255, 255, 255, 0)');
    band.addColorStop(0.7, 'rgba(255, 255, 255, 0.5)');
    band.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = band;
    ctx.fillRect(edgeX - 50, 0, 64, layout.height);
  }

  private drawClouds(clouds: Cloud[], layout: LayoutMetrics): void {
    const { ctx } = this;
    for (const cloud of clouds) {
      ctx.save();
      ctx.translate(cloud.x, cloud.yFrac * layout.height);
      ctx.scale(cloud.scale, cloud.scale);
      ctx.globalAlpha = cloud.opacity;
      ctx.fillStyle = '#FFFFFF';
      this.traceCloudPath(ctx, cloud.variant, 0, 0);
      ctx.fill();
      ctx.restore();
    }
  }

  private traceCloudPath(
    ctx: CanvasRenderingContext2D,
    variant: number,
    ox: number,
    oy: number,
  ): void {
    ctx.beginPath();
    if (variant % 2 === 0) {
      ctx.arc(-34 + ox, 8 + oy, 22, 0, Math.PI * 2);
      ctx.arc(-10 + ox, -6 + oy, 28, 0, Math.PI * 2);
      ctx.arc(20 + ox, -2 + oy, 24, 0, Math.PI * 2);
      ctx.arc(42 + ox, 10 + oy, 18, 0, Math.PI * 2);
      ctx.rect(-36 + ox, 4 + oy, 78, 24);
    } else {
      ctx.arc(-28 + ox, 10 + oy, 19, 0, Math.PI * 2);
      ctx.arc(-2 + ox, -4 + oy, 25, 0, Math.PI * 2);
      ctx.arc(24 + ox, 6 + oy, 20, 0, Math.PI * 2);
      ctx.rect(-28 + ox, 6 + oy, 54, 21);
    }
    ctx.closePath();
  }

  private drawPitchRuler(state: RenderContextState): void {
    const { ctx } = this;
    const { layout, octave, targetPipe, bird } = state;
    const activeTargetSemi = targetPipe ? targetPipe.targetSemitone : 0;
    const birdNearestSemi = Math.round(bird.semitone);

    // Subtle translucent left rail
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.fillRect(0, layout.playTop - 10, layout.rulerWidth, layout.playHeight + 20);

    // Highlight horizontal target guide line across playfield
    if (targetPipe && state.screen === 'playing') {
      const targetY = semitoneToY(activeTargetSemi, layout);
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 149, 182, 0.22)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      ctx.moveTo(layout.rulerWidth, targetY);
      ctx.lineTo(targetPipe.x, targetY);
      ctx.stroke();
      ctx.restore();
    }

    const fontSize = layout.compact ? 10 : 11;
    ctx.font = `700 ${fontSize}px "Varela Round", sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let s = 0; s < NOTE_COUNT; s++) {
      const y = semitoneToY(s, layout);
      const midi = octave.rootMidi + s;
      const natural = isNaturalNote(midi);
      const isTarget = targetPipe !== null && s === activeTargetSemi && state.screen === 'playing';
      const isCountdownRef = state.screen === 'countdown' && s === 0;
      const isCurrent = s === birdNearestSemi && bird.singing;

      // Subtle faint guide line for natural notes
      if (natural || isTarget || isCountdownRef) {
        ctx.strokeStyle =
          isTarget || isCountdownRef
            ? 'rgba(0, 149, 182, 0.35)'
            : 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = isTarget || isCountdownRef ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(layout.rulerWidth - 6, y);
        ctx.lineTo(layout.rulerWidth, y);
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(15, 76, 117, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(layout.rulerWidth - 4, y);
        ctx.lineTo(layout.rulerWidth, y);
        ctx.stroke();
      }

      // Show label for natural notes, or whenever it's the target/current sharp note
      const showLabel = natural || isTarget || isCurrent || isCountdownRef;
      if (showLabel) {
        const label = midiToNoteName(midi);
        if (isTarget || isCountdownRef) {
          ctx.fillStyle = '#007799';
          this.roundRect(ctx, 4, y - 9, layout.rulerWidth - 10, 18, 6);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(label, layout.rulerWidth - 9, y + 0.5);
        } else if (isCurrent) {
          ctx.fillStyle = 'rgba(239, 35, 60, 0.9)';
          ctx.fillText(label, layout.rulerWidth - 9, y + 0.5);
        } else {
          ctx.fillStyle = 'rgba(12, 74, 110, 0.72)';
          ctx.fillText(label, layout.rulerWidth - 9, y + 0.5);
        }
      }
    }

    ctx.restore();
  }

  private drawPipes(state: RenderContextState): void {
    const { ctx } = this;
    const { pipes, layout, octave, time } = state;
    const radius = Math.min(9, layout.pipeWidth / 2);
    const overshoot = 40;

    for (const pipe of pipes) {
      const gapCenterY = semitoneToY(pipe.targetSemitone, layout);
      const gapTop = gapCenterY - pipe.gapHalf;
      const gapBottom = gapCenterY + pipe.gapHalf;

      ctx.save();
      if (pipe.cleared) {
        // Bright green with a soft glow once the pipe is behind the bird
        ctx.fillStyle = PIPE_CLEARED_COLOR;
        ctx.shadowColor = 'rgba(74, 222, 128, 0.95)';
        ctx.shadowBlur = 16;
      } else {
        ctx.fillStyle = PIPE_COLOR;
      }
      this.roundRect(ctx, pipe.x, -overshoot, pipe.width, gapTop + overshoot, radius);
      ctx.fill();
      this.roundRect(ctx, pipe.x, gapBottom, pipe.width, layout.height - gapBottom + overshoot, radius);
      ctx.fill();
      ctx.restore();

      // Target note letter centered in the opening
      const noteName = midiToPitchClass(octave.rootMidi + pipe.targetSemitone);
      ctx.save();
      ctx.font = `700 ${Math.round(layout.semitoneStep * 0.52)}px ${UI_FONT}`;
      ctx.fillStyle = '#111111';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(noteName, pipe.x + pipe.width / 2, gapCenterY + 1);
      ctx.restore();
    }
    void time;
  }

  private drawCardinal(state: RenderContextState): void {
    const { ctx } = this;
    const { bird, layout } = state;
    const scale = layout.birdVisualScale;

    ctx.save();
    ctx.translate(bird.x, bird.y);
    ctx.rotate(bird.tilt);
    ctx.scale(scale, scale);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const BODY = '#FF4650';
    const OUTLINE = '#111111';

    // Fish-style tail on the left
    ctx.fillStyle = BODY;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-18, -5);
    ctx.lineTo(-31, -11);
    ctx.quadraticCurveTo(-35, -9, -32, -5);
    ctx.lineTo(-28, 0);
    ctx.lineTo(-32, 5);
    ctx.quadraticCurveTo(-35, 9, -31, 11);
    ctx.lineTo(-18, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Rounded-square body
    ctx.beginPath();
    ctx.moveTo(-12, -21);
    ctx.lineTo(12, -21);
    ctx.quadraticCurveTo(22, -21, 22, -11);
    ctx.lineTo(22, 11);
    ctx.quadraticCurveTo(22, 21, 12, 21);
    ctx.lineTo(-12, 21);
    ctx.quadraticCurveTo(-22, 21, -22, 11);
    ctx.lineTo(-22, -11);
    ctx.quadraticCurveTo(-22, -21, -12, -21);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Beak
    ctx.fillStyle = '#F2C200';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(22, -8);
    ctx.lineTo(30, -4);
    ctx.lineTo(22, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Eye
    ctx.fillStyle = OUTLINE;
    ctx.beginPath();
    ctx.arc(12.5, -7.5, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Wing (slow gentle flap)
    const flap = Math.sin(bird.wingPhase) * 0.12;
    ctx.save();
    ctx.translate(-8, -6);
    ctx.rotate(0.9 + flap);
    ctx.fillStyle = '#C8323A';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  private drawBirdNoteBadge(state: RenderContextState): void {
    const { ctx } = this;
    const { bird, currentNote, targetPipe, layout } = state;
    if (!currentNote) return;

    const isMatched =
      targetPipe !== null && Math.abs(bird.semitone - targetPipe.targetSemitone) <= 0.48;

    const badgeX = bird.x;
    const badgeY = Math.max(layout.playTop - 4, bird.y - 30 * layout.birdVisualScale - 10);

    ctx.save();
    const fontSize = layout.compact ? 12 : 13;
    ctx.font = `700 ${fontSize}px "Varela Round", sans-serif`;
    const textW = ctx.measureText(currentNote).width;
    const pillW = Math.max(36, textW + 14);
    const pillH = 21;

    ctx.fillStyle = isMatched ? '#16A34A' : 'rgba(255, 255, 255, 0.92)';
    this.roundRect(ctx, badgeX - pillW / 2, badgeY - pillH / 2, pillW, pillH, 10.5);
    ctx.fill();

    ctx.strokeStyle = isMatched ? '#14532D' : '#0369A1';
    ctx.lineWidth = 1.8;
    this.roundRect(ctx, badgeX - pillW / 2, badgeY - pillH / 2, pillW, pillH, 10.5);
    ctx.stroke();

    ctx.fillStyle = isMatched ? '#FFFFFF' : '#0C4A6E';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(currentNote, badgeX, badgeY + 0.5);
    ctx.restore();
  }

  private drawCountdown(state: RenderContextState): void {
    const { ctx } = this;
    const { layout, countdownValue, octave } = state;
    if (countdownValue <= 0) return;

    const cx = layout.width / 2;
    const cy = layout.height * 0.305;

    ctx.save();
    ctx.font = `900 ${Math.round(layout.height * 0.125)}px ${UI_FONT}`;
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(countdownValue), cx, cy);

    // "Reference note: C" with a small speaker icon
    const label = `Reference note: ${midiToPitchClass(octave.rootMidi)}`;
    const fs = Math.round(layout.height * 0.0156);
    ctx.font = `600 ${fs}px ${UI_FONT}`;
    ctx.fillStyle = '#6B7280';
    const ly = layout.height * 0.406;
    const textW = ctx.measureText(label).width;
    const iconW = fs * 1.2;
    const startX = cx - (textW + iconW + 6) / 2;
    ctx.textAlign = 'left';
    ctx.fillText(label, startX, ly);

    const ix = startX + textW + 6;
    ctx.beginPath();
    ctx.moveTo(ix, ly - fs * 0.22);
    ctx.lineTo(ix + fs * 0.3, ly - fs * 0.22);
    ctx.lineTo(ix + fs * 0.62, ly - fs * 0.5);
    ctx.lineTo(ix + fs * 0.62, ly + fs * 0.5);
    ctx.lineTo(ix + fs * 0.3, ly + fs * 0.22);
    ctx.lineTo(ix, ly + fs * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#6B7280';
    ctx.lineWidth = Math.max(1.2, fs * 0.1);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(ix + fs * 0.62, ly, fs * 0.36, -0.9, 0.9);
    ctx.stroke();
    ctx.restore();
  }

  private drawScoreCounter(state: RenderContextState): void {
    const { ctx } = this;
    const { layout, score, scoreAge } = state;

    const size = layout.compact ? 56 : 64;
    const pauseSize = layout.compact ? 42 : 48;
    const rightMargin = (layout.compact ? 14 : 20) + pauseSize + 10;
    const x = layout.width - rightMargin - size;
    const y = layout.compact ? 12 : 16;

    // Teal tint that fades out right after a point
    const flash = Math.max(0, 1 - scoreAge / 0.7);

    ctx.save();
    ctx.fillStyle = 'rgba(205, 220, 235, 0.55)';
    this.roundRect(ctx, x, y, size, size, 14);
    ctx.fill();
    if (flash > 0) {
      ctx.fillStyle = `rgba(90, 190, 200, ${(0.55 * flash).toFixed(3)})`;
      this.roundRect(ctx, x, y, size, size, 14);
      ctx.fill();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(90, 110, 130, 0.9)';
    ctx.font = `500 ${layout.compact ? 11 : 12}px ${UI_FONT}`;
    ctx.fillText('Score', x + size / 2, y + size * 0.27);
    ctx.fillStyle = '#111111';
    ctx.font = `800 ${layout.compact ? 24 : 28}px ${UI_FONT}`;
    ctx.fillText(String(score), x + size / 2, y + size * 0.65);
    ctx.restore();

    if (state.micLevel !== null) {
      this.drawMicLevelBar(x - 10, y, size, state.micLevel);
    }
  }

  /** "Level N" pill shown briefly after each level change. */
  private drawLevelBanner(state: RenderContextState): void {
    const { ctx } = this;
    const { layout, levelAge, levelIndex } = state;
    if (levelIndex === 0 || levelAge < 0 || levelAge > LEVEL_BANNER_SECONDS) return;

    const fade = Math.min(1, levelAge / 0.15, (LEVEL_BANNER_SECONDS - levelAge) / 0.25);
    const label = `Level ${levelIndex + 1}`;
    const fs = Math.round(layout.height * 0.0312);

    ctx.save();
    ctx.globalAlpha = Math.max(0, fade);
    ctx.font = `800 ${fs}px ${UI_FONT}`;
    const w = ctx.measureText(label).width + fs * 1.6;
    const h = fs * 1.9;
    const x = layout.width / 2 - w / 2;
    const y = layout.height * 0.104 - h / 2;
    ctx.fillStyle = 'rgba(205, 228, 232, 0.72)';
    this.roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = '#111111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, layout.width / 2, y + h / 2 + 1);
    ctx.restore();
  }

  private drawMicLevelBar(rightX: number, y: number, h: number, level: number): void {
    const { ctx } = this;
    const w = 8;
    const x = rightX - w;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    this.roundRect(ctx, x, y, w, h, 4);
    ctx.fill();
    ctx.strokeStyle = '#0369A1';
    ctx.lineWidth = 2;
    this.roundRect(ctx, x, y, w, h, 4);
    ctx.stroke();

    const fillH = Math.max(0, Math.min(1, level)) * (h - 4);
    if (fillH > 0.5) {
      ctx.fillStyle = level > 0.9 ? '#F59E0B' : '#22C55E';
      this.roundRect(ctx, x + 2, y + h - 2 - fillH, w - 4, fillH, 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}
