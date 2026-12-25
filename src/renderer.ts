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
  gapHalfHeight: number;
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
  micLevel: number | null; // 0..1, null when no live mic (hidden)
}

export function computeLayout(width: number, height: number): LayoutMetrics {
  const compact = height < 500 || width < 500;
  const playTop = height < 460 ? 56 : 78;
  const playBottom = height - (height < 460 ? 64 : 84);
  const playHeight = Math.max(160, playBottom - playTop);
  const semitoneStep = playHeight / 12;

  const rulerWidth = width < 480 ? 48 : 58;
  const birdX = Math.max(rulerWidth + 54, Math.min(width * 0.28, 280));

  const birdHitRadius = Math.max(7.5, Math.min(18, semitoneStep * 0.28));
  const birdVisualScale = Math.max(0.68, Math.min(1.22, semitoneStep / 34));
  const pipeWidth = Math.max(48, Math.min(72, width * 0.085));
  const gapHalfHeight = semitoneStep * 0.85;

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
    gapHalfHeight,
    rulerWidth,
    compact,
  };
}

export function semitoneToY(semitone: number, layout: LayoutMetrics): number {
  const clamped = Math.max(-0.35, Math.min(12.35, semitone));
  return layout.playBottom - clamped * layout.semitoneStep;
}

export function yToSemitone(y: number, layout: LayoutMetrics): number {
  const raw = (layout.playBottom - y) / layout.semitoneStep;
  return Math.max(0, Math.min(12, raw));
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
    this.drawSky(layout);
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

    ctx.restore();
  }

  private drawSky(layout: LayoutMetrics): void {
    const { ctx } = this;
    const grad = ctx.createLinearGradient(0, 0, 0, layout.height);
    grad.addColorStop(0, '#6BC5F8');
    grad.addColorStop(0.52, '#A7DEFC');
    grad.addColorStop(1, '#DFF4FF');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, layout.width, layout.height);

    // Subtle soft lower horizon cloud mist
    const mistGrad = ctx.createLinearGradient(0, layout.height - 70, 0, layout.height);
    mistGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    mistGrad.addColorStop(1, 'rgba(255, 255, 255, 0.45)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, layout.height - 70, layout.width, 70);
  }

  private drawClouds(clouds: Cloud[], layout: LayoutMetrics): void {
    const { ctx } = this;
    for (const cloud of clouds) {
      const cx = cloud.x;
      const cy = cloud.yFrac * layout.height;
      const s = cloud.scale;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      ctx.globalAlpha = cloud.opacity;

      // Soft sky-tinted underside shadow
      ctx.fillStyle = '#D7EEFA';
      this.traceCloudPath(ctx, cloud.variant, 0, 5);
      ctx.fill();

      // Fluffy bright white cloud body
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

    for (let s = 0; s <= 12; s++) {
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
    const { pipes, layout, octave, targetPipe } = state;

    for (const pipe of pipes) {
      const gapCenterY = semitoneToY(pipe.targetSemitone, layout);
      const gapTop = gapCenterY - layout.gapHalfHeight;
      const gapBottom = gapCenterY + layout.gapHalfHeight;

      const palette = pipe.cleared
        ? {
            body: '#22C55E',
            highlight: '#7CE8A5',
            shadow: '#16A34A',
            stroke: '#14532D',
          }
        : {
            body: '#00C8E8',
            highlight: '#6BF0FF',
            shadow: '#0096B8',
            stroke: '#005F75',
          };

      const capHeight = Math.max(18, Math.min(26, layout.pipeWidth * 0.4));
      const capOverhang = 5;

      // Top pipe
      if (gapTop > 0) {
        this.drawPipeSegment(
          pipe.x,
          -4,
          pipe.width,
          gapTop + 4,
          capHeight,
          capOverhang,
          'top',
          palette,
        );
      }

      // Bottom pipe
      if (gapBottom < layout.height) {
        this.drawPipeSegment(
          pipe.x,
          gapBottom,
          pipe.width,
          layout.height - gapBottom + 4,
          capHeight,
          capOverhang,
          'bottom',
          palette,
        );
      }

      // Target note badge on uncleared pipes (pitch class only, no octave number)
      if (!pipe.cleared) {
        const noteName = midiToPitchClass(octave.rootMidi + pipe.targetSemitone);
        const isPrimary = targetPipe?.id === pipe.id;
        this.drawPipeGoalBadge(
          pipe.x + pipe.width / 2,
          gapCenterY,
          noteName,
          isPrimary,
          layout.compact,
        );
      }
    }
  }

  private drawPipeSegment(
    x: number,
    y: number,
    w: number,
    h: number,
    capH: number,
    overhang: number,
    side: 'top' | 'bottom',
    palette: { body: string; highlight: string; shadow: string; stroke: string },
  ): void {
    const { ctx } = this;
    if (h <= 0) return;

    const actualCapH = Math.min(capH, h);
    const bodyX = x;
    const bodyW = w;

    // Main shaft
    ctx.fillStyle = palette.body;
    ctx.fillRect(bodyX, y, bodyW, h);

    // Clean vector specular stripe (left) and shade stripe (right)
    ctx.fillStyle = palette.highlight;
    ctx.fillRect(bodyX + bodyW * 0.14, y, bodyW * 0.18, h);
    ctx.fillStyle = palette.shadow;
    ctx.fillRect(bodyX + bodyW * 0.74, y, bodyW * 0.22, h);

    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(bodyX, y, bodyW, h);

    // Flanged lip cap
    const capX = x - overhang;
    const capW = w + overhang * 2;
    const capY = side === 'top' ? y + h - actualCapH : y;

    ctx.fillStyle = palette.body;
    this.roundRect(ctx, capX, capY, capW, actualCapH, 5);
    ctx.fill();

    ctx.save();
    this.roundRect(ctx, capX, capY, capW, actualCapH, 5);
    ctx.clip();
    ctx.fillStyle = palette.highlight;
    ctx.fillRect(capX + capW * 0.12, capY, capW * 0.18, actualCapH);
    ctx.fillStyle = palette.shadow;
    ctx.fillRect(capX + capW * 0.76, capY, capW * 0.2, actualCapH);
    ctx.restore();

    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 2.5;
    this.roundRect(ctx, capX, capY, capW, actualCapH, 5);
    ctx.stroke();
  }

  private drawPipeGoalBadge(
    cx: number,
    cy: number,
    noteName: string,
    isPrimary: boolean,
    compact: boolean,
  ): void {
    const { ctx } = this;
    ctx.save();

    const fontSize = compact ? 13 : 15;
    ctx.font = `700 ${fontSize}px "Varela Round", sans-serif`;
    const textW = ctx.measureText(noteName).width;
    const pillW = Math.max(compact ? 36 : 42, textW + 14);
    const pillH = compact ? 22 : 25;

    ctx.globalAlpha = isPrimary ? 0.96 : 0.72;
    ctx.fillStyle = isPrimary ? '#0C4A6E' : 'rgba(12, 74, 110, 0.75)';
    this.roundRect(ctx, cx - pillW / 2, cy - pillH / 2, pillW, pillH, pillH / 2);
    ctx.fill();

    ctx.strokeStyle = isPrimary ? '#FFFFFF' : 'rgba(255, 255, 255, 0.6)';
    ctx.lineWidth = isPrimary ? 2 : 1.5;
    this.roundRect(ctx, cx - pillW / 2, cy - pillH / 2, pillW, pillH, pillH / 2);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(noteName, cx, cy + 0.5);

    ctx.restore();
  }

  /**
   * Cute red cardinal bird vector art with a crisp cross symbol on its wing.
   */
  private drawCardinal(state: RenderContextState): void {
    const { ctx } = this;
    const { bird, layout } = state;
    const scale = layout.birdVisualScale;

    ctx.save();
    ctx.translate(bird.x, bird.y);
    ctx.rotate(bird.tilt);
    ctx.scale(scale, scale);

    // Tail feathers (left)
    ctx.fillStyle = '#B91C1C';
    ctx.strokeStyle = '#7F1D1D';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-18, -2);
    ctx.lineTo(-34, -9);
    ctx.lineTo(-30, 0);
    ctx.lineTo(-35, 8);
    ctx.lineTo(-17, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Plump cardinal body
    ctx.fillStyle = '#EF233C';
    ctx.strokeStyle = '#7F1D1D';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 1, 21, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Soft bright belly highlight
    ctx.fillStyle = '#FF6B7A';
    ctx.beginPath();
    ctx.ellipse(2, 6, 12, 8, -0.1, 0, Math.PI * 2);
    ctx.fill();

    // Iconic pointed cardinal crest
    ctx.fillStyle = '#EF233C';
    ctx.strokeStyle = '#7F1D1D';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-8, -14);
    ctx.quadraticCurveTo(-5, -28, 3, -27);
    ctx.quadraticCurveTo(2, -19, 8, -15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Iconic black cardinal face mask
    ctx.fillStyle = '#1E1B18';
    ctx.beginPath();
    ctx.moveTo(6, -10);
    ctx.quadraticCurveTo(18, -9, 20, 0);
    ctx.quadraticCurveTo(18, 9, 8, 8);
    ctx.quadraticCurveTo(4, 2, 6, -10);
    ctx.closePath();
    ctx.fill();

    // Warm orange cardinal beak
    ctx.fillStyle = '#FF9F1C';
    ctx.strokeStyle = '#9A3412';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(18, -5);
    ctx.lineTo(31, 0);
    ctx.lineTo(18, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Lower beak accent
    ctx.fillStyle = '#E07A00';
    ctx.beginPath();
    ctx.moveTo(18, 1);
    ctx.lineTo(27, 1);
    ctx.lineTo(18, 5);
    ctx.closePath();
    ctx.fill();

    // Expressive eye with crisp white catchlight
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(11, -4, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(12.2, -4, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(13.1, -5.1, 1.0, 0, Math.PI * 2);
    ctx.fill();

    // Animated wing with crisp cross symbol (+)
    const flapAngle = Math.sin(bird.wingPhase) * 0.32;
    ctx.save();
    ctx.translate(-3, 2);
    ctx.rotate(flapAngle);

    ctx.fillStyle = '#C81E32';
    ctx.strokeStyle = '#7F1D1D';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(-3, 2, 13, 9.5, -0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Crisp white cross symbol on the wing
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#7F1D1D';
    ctx.lineWidth = 0.8;
    const crossCx = -3.5;
    const crossCy = 2.2;
    const armLen = 5.6;
    const armThick = 2.6;

    // Draw unified cross silhouette
    ctx.beginPath();
    ctx.moveTo(crossCx - armThick / 2, crossCy - armLen);
    ctx.lineTo(crossCx + armThick / 2, crossCy - armLen);
    ctx.lineTo(crossCx + armThick / 2, crossCy - armThick / 2);
    ctx.lineTo(crossCx + armLen, crossCy - armThick / 2);
    ctx.lineTo(crossCx + armLen, crossCy + armThick / 2);
    ctx.lineTo(crossCx + armThick / 2, crossCy + armThick / 2);
    ctx.lineTo(crossCx + armThick / 2, crossCy + armLen);
    ctx.lineTo(crossCx - armThick / 2, crossCy + armLen);
    ctx.lineTo(crossCx - armThick / 2, crossCy + armThick / 2);
    ctx.lineTo(crossCx - armLen, crossCy + armThick / 2);
    ctx.lineTo(crossCx - armLen, crossCy - armThick / 2);
    ctx.lineTo(crossCx - armThick / 2, crossCy - armThick / 2);
    ctx.closePath();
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
    const { layout, countdownValue, countdownFrac, octave } = state;
    if (countdownValue <= 0) return;

    const cx = layout.width / 2;
    const cy = layout.height * 0.44;
    const pulse = 1 + (1 - Math.min(1, countdownFrac * 2.5)) * 0.22;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(pulse, pulse);

    const numSize = layout.compact ? 84 : 112;
    ctx.font = `400 ${numSize}px "Lilita One", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.lineWidth = 10;
    ctx.strokeStyle = '#0C4A6E';
    ctx.lineJoin = 'round';
    ctx.strokeText(String(countdownValue), 0, 0);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(String(countdownValue), 0, 0);
    ctx.restore();

    // Reference pitch caption underneath
    const refNote = midiToNoteName(octave.rootMidi);
    const label = `Reference Pitch: ${refNote}`;
    ctx.save();
    ctx.font = `700 ${layout.compact ? 14 : 16}px "Varela Round", sans-serif`;
    const w = ctx.measureText(label).width + 28;
    const h = 34;
    const py = cy + (layout.compact ? 64 : 84);

    ctx.fillStyle = 'rgba(12, 74, 110, 0.85)';
    this.roundRect(ctx, cx - w / 2, py - h / 2, w, h, 17);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 2;
    this.roundRect(ctx, cx - w / 2, py - h / 2, w, h, 17);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, py + 0.5);
    ctx.restore();
  }

  private drawScoreCounter(state: RenderContextState): void {
    const { ctx } = this;
    const { layout, score } = state;

    const text = String(score);
    ctx.save();
    const fontSize = layout.compact ? 28 : 34;
    ctx.font = `400 ${fontSize}px "Lilita One", sans-serif`;
    const textW = ctx.measureText(text).width;

    const pillW = Math.max(layout.compact ? 58 : 70, textW + 30);
    const pillH = layout.compact ? 42 : 48;
    // Leave room for the pause button (same size as this pill) in the top-right corner.
    const rightMargin = (layout.compact ? 14 : 20) + pillH + 10;
    const topMargin = layout.compact ? 12 : 16;
    const x = layout.width - rightMargin - pillW;
    const y = topMargin;

    // Clean frosted white backing for crisp readability over sky and clouds
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    this.roundRect(ctx, x, y, pillW, pillH, 14);
    ctx.fill();

    ctx.strokeStyle = '#0369A1';
    ctx.lineWidth = 2.5;
    this.roundRect(ctx, x, y, pillW, pillH, 14);
    ctx.stroke();

    ctx.fillStyle = '#0C4A6E';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + pillW / 2, y + pillH / 2 + 1);
    ctx.restore();

    if (state.micLevel !== null) {
      this.drawMicLevelBar(x - 10, y, pillH, state.micLevel);
    }
  }

  /** Tiny vertical mic level meter; its right edge sits at `rightX`, aligned with the score pill. */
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
