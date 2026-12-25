import { loadState, registerAutoSave, saveState } from '@pillowfort/web-kit/platform';
import { PitchDetector } from './pitchDetector';
import { BIRD_SMOOTHING_RATE, snapTarget } from './birdControl';
import { LEVELS, levelIndexForScore, NATURAL_SEMITONES, NOTE_COUNT, PIPE_INTERVAL_SEC } from './levels';
import { computeLayout, GameRenderer, LayoutMetrics, semitoneToY, yToSemitone } from './renderer';
import { SoundManager } from './sound';
import {
  BirdState,
  Cloud,
  DEFAULT_SAVED_DATA,
  GamePublicState,
  GameScreen,
  getOctaveById,
  MicStatus,
  midiToNoteName,
  OctaveRange,
  Pipe,
  SavedData,
} from './types';

export interface GameUiCallbacks {
  onStateChange(state: GamePublicState): void;
}

/** A pipe counts as cleared when its right edge is this many semitone-steps left of the bird. */
const CLEAR_DISTANCE_STEPS = 0.95;

export class PitchWingGame {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private renderer: GameRenderer;
  private sound: SoundManager;
  private pitchDetector: PitchDetector;
  private callbacks: GameUiCallbacks;

  private layout: LayoutMetrics;
  private screen: GameScreen = 'title';
  private octave: OctaveRange = getOctaveById(DEFAULT_SAVED_DATA.selectedOctaveId);
  private score = 0;
  private highScore = 0;
  private showNoteRail = DEFAULT_SAVED_DATA.showNoteRail;
  private clickToDrag = DEFAULT_SAVED_DATA.clickToDrag;
  private paused = false;
  private time = 0;

  private countdownTimer = 0;
  private lastCountdownBeat = 0;

  private bird: BirdState;
  private pipes: Pipe[] = [];
  private clouds: Cloud[] = [];
  private nextPipeId = 1;
  private lastPipeSemitone = -1;
  private spawnTimer = 0;
  private levelIndex = 0;
  private prevLevelIndex = 0;
  private levelChangeAt = -99;
  private lastScoreAt = -99;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private unsubscribeAutoSave: (() => void) | null = null;

  private lastMicVoiceTime = -10;
  private currentNoteLabel = '';
  private pointerDragging = false;
  private activePointerId: number | null = null;

  constructor(canvas: HTMLCanvasElement, callbacks: GameUiCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = ctx;
    this.renderer = new GameRenderer(ctx);
    this.sound = new SoundManager();
    this.pitchDetector = new PitchDetector();
    this.callbacks = callbacks;

    this.layout = computeLayout(window.innerWidth || 800, window.innerHeight || 600);
    this.bird = this.createInitialBird();
    this.initClouds();
    this.resize();
    this.bindInputs();
    this.registerWindowHandle();
  }

  public async init(): Promise<void> {
    // Hydrate persisted state cleanly via @pillowfort/web-kit/platform
    const saved = await loadState<Partial<SavedData>>('pitch_wing_save', DEFAULT_SAVED_DATA);
    const merged: SavedData = {
      ...DEFAULT_SAVED_DATA,
      ...(saved && typeof saved === 'object' ? saved : {}),
    };
    this.highScore = Number.isFinite(merged.highScore) && merged.highScore >= 0 ? merged.highScore : 0;
    this.octave = getOctaveById(merged.selectedOctaveId);
    this.showNoteRail = typeof merged.showNoteRail === 'boolean' ? merged.showNoteRail : false;
    this.clickToDrag = typeof merged.clickToDrag === 'boolean' ? merged.clickToDrag : false;

    this.unsubscribeAutoSave = registerAutoSave(
      () => ({
        pitch_wing_save: {
          schemaVersion: 1,
          highScore: this.highScore,
          selectedOctaveId: this.octave.id,
          showNoteRail: this.showNoteRail,
          clickToDrag: this.clickToDrag,
        } satisfies SavedData,
      }),
      { intervalMs: 10000 },
    );

    this.pitchDetector.checkAvailability();
    this.currentNoteLabel = midiToNoteName(this.octave.rootMidi);
    this.emitState();
    this.startLoop();
  }

  private canStartRun(): boolean {
    return this.clickToDrag || this.pitchDetector.isActive();
  }

  private handleMicStatusChange(): void {
    if (
      !this.clickToDrag &&
      !this.pitchDetector.isActive() &&
      (this.screen === 'countdown' || this.screen === 'playing')
    ) {
      this.screen = 'title';
      this.pipes = [];
      this.bird.targetSemitone = 4;
    }
    this.emitState();
  }

  private createInitialBird(): BirdState {
    const startSemi = 4; // Pleasant mid-lower starting height on title
    return {
      x: this.layout.birdX,
      y: semitoneToY(startSemi, this.layout),
      semitone: startSemi,
      targetSemitone: startSemi,
      velocityY: 0,
      wingPhase: 0,
      tilt: 0,
      singing: false,
    };
  }

  private initClouds(): void {
    // Static clouds, placed to match the reference layout.
    const w = this.layout.width;
    this.clouds = [
      { x: w * 0.18, yFrac: 0.2, scale: 1.0, speed: 0, opacity: 0.55, variant: 0 },
      { x: w * 0.86, yFrac: 0.31, scale: 1.35, speed: 0, opacity: 0.55, variant: 1 },
      { x: w * 0.34, yFrac: 0.558, scale: 0.85, speed: 0, opacity: 0.55, variant: 0 },
      { x: w * 0.86, yFrac: 0.677, scale: 0.95, speed: 0, opacity: 0.55, variant: 1 },
      { x: w * 0.14, yFrac: 0.833, scale: 1.3, speed: 0, opacity: 0.55, variant: 0 },
    ];
  }

  public resize(): void {
    const width = Math.max(320, window.innerWidth);
    const height = Math.max(240, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.layout = computeLayout(width, height);
    this.bird.x = this.layout.birdX;
    this.bird.y = semitoneToY(this.bird.semitone, this.layout);
  }

  public selectOctave(octaveId: string): void {
    this.sound.unlock();
    this.octave = getOctaveById(octaveId);
    this.currentNoteLabel = midiToNoteName(this.octave.rootMidi);
    this.sound.playReferencePitch(this.octave.rootMidi, 0.32, 0.3);
    this.persistState();
    this.emitState();
  }

  public toggleShowNoteRail(): void {
    this.sound.unlock();
    this.showNoteRail = !this.showNoteRail;
    this.sound.playUiTap();
    this.persistState();
    this.emitState();
    this.render();
  }

  public toggleClickToDrag(): void {
    this.setClickToDrag(!this.clickToDrag, true);
  }

  public setClickToDrag(enabled: boolean, playSound = false): void {
    if (playSound) {
      this.sound.unlock();
      this.sound.playUiTap();
    }
    this.clickToDrag = Boolean(enabled);
    this.pointerDragging = false;
    this.activePointerId = null;
    if (
      !this.clickToDrag &&
      !this.pitchDetector.isActive() &&
      (this.screen === 'countdown' || this.screen === 'playing')
    ) {
      this.screen = 'title';
      this.pipes = [];
      this.bird.targetSemitone = 4;
    }
    this.persistState();
    this.emitState();
    this.render();
  }

  public enableMic(): Promise<MicStatus> {
    // Do NOT create/resume an output-only AudioContext before getUserMedia (breaks iOS AudioSession)
    return this.pitchDetector.requestMic(
      () => this.sound.unlock(),
      () => this.handleMicStatusChange(),
      () => this.sound.suspend(),
      () => this.sound.resetContext(),
    );
  }

  public getPitchDetector(): PitchDetector {
    return this.pitchDetector;
  }

  public async retryMic(): Promise<void> {
    await this.enableMic();
  }

  public async startRun(): Promise<void> {
    // Gate gameplay on an active microphone unless Click to Drag debug mode overrides it
    if (!this.canStartRun()) {
      this.emitState();
      return;
    }

    this.sound.unlock();
    if (!this.clickToDrag) {
      this.pitchDetector.resumeContext();
    }

    this.paused = false;

    // Reset run state immediately so Start CTA dismisses the title overlay cleanly on first tap
    this.score = 0;
    this.pipes = [];
    this.spawnTimer = 0;
    this.lastPipeSemitone = -1;
    this.levelIndex = 0;
    this.prevLevelIndex = 0;
    this.levelChangeAt = -99;
    this.lastScoreAt = -99;
    this.countdownTimer = 3.0;
    this.lastCountdownBeat = 3;
    this.screen = 'countdown';
    this.pointerDragging = false;
    this.activePointerId = null;
    this.bird.semitone = 0;
    this.bird.targetSemitone = 0;
    this.bird.y = semitoneToY(0, this.layout);
    this.bird.tilt = 0;
    this.bird.singing = false;
    this.currentNoteLabel = midiToNoteName(this.octave.rootMidi);

    // Play beat 3 reference pitch immediately on start
    this.sound.playReferencePitch(this.octave.rootMidi, 0.5, 0.44);
    this.emitState();
  }

  public goToTitle(): void {
    this.sound.unlock();
    this.sound.playUiTap();
    this.paused = false;
    this.screen = 'title';
    this.pipes = [];
    this.pointerDragging = false;
    this.activePointerId = null;
    this.bird.targetSemitone = 4;
    this.emitState();
  }

  public setPitchSemitone(semitone: number): void {
    this.bird.targetSemitone = Math.round(Math.max(0, Math.min(NOTE_COUNT - 1, semitone)));
    this.bird.singing = true;
    this.currentNoteLabel = midiToNoteName(this.octave.rootMidi + this.bird.targetSemitone);
  }

  public getPublicState(): GamePublicState {
    const targetPipe = this.getNextTargetPipe();
    const countdownValue = this.screen === 'countdown' ? Math.max(1, Math.ceil(this.countdownTimer)) : 0;
    return {
      screen: this.screen,
      score: this.score,
      highScore: this.highScore,
      level: this.levelIndex + 1,
      lives: this.screen === 'gameover' ? 0 : 1,
      octaveId: this.octave.id,
      countdownValue,
      currentNote: this.currentNoteLabel || midiToNoteName(this.octave.rootMidi + Math.round(this.bird.semitone)),
      targetNote: targetPipe
        ? midiToNoteName(this.octave.rootMidi + targetPipe.targetSemitone)
        : midiToNoteName(this.octave.rootMidi),
      micStatus: this.pitchDetector.getStatus(),
      micError: this.pitchDetector.getError(),
      micBlockReason: this.pitchDetector.getBlockReason(),
      micLevel: this.pitchDetector.getLevel(),
      showNoteRail: this.showNoteRail,
      clickToDrag: this.clickToDrag,
      player: {
        x: Math.round(this.bird.x),
        y: Math.round(this.bird.y),
        semitone: Math.round(this.bird.semitone * 100) / 100,
      },
    };
  }

  public sim(seconds: number): void {
    const steps = Math.max(1, Math.round(seconds * 60));
    const dt = seconds / steps;
    for (let i = 0; i < steps; i++) {
      this.update(dt);
    }
    this.render();
  }

  public pause(): void {
    this.paused = true;
  }

  public resume(): void {
    this.paused = false;
    this.lastFrameMs = performance.now();
  }

  private getNextTargetPipe(): Pipe | null {
    for (const pipe of this.pipes) {
      if (!pipe.cleared) return pipe;
    }
    return null;
  }

  /** The bird sits on whole semitones; only jump to a new note once the voice is clearly closer to it. */
  private snapBirdTarget(semitone: number): void {
    const s = Math.max(0, Math.min(NOTE_COUNT - 1, semitone));
    this.bird.targetSemitone = snapTarget(this.bird.targetSemitone, s);
  }

  private getLevel() {
    return LEVELS[this.levelIndex];
  }

  /** Pipe scroll speed in px/s for the current level. */
  private getPipeSpeed(): number {
    return this.getLevel().speedSteps * this.layout.semitoneStep;
  }

  private spawnPipe(xPos: number): void {
    const level = this.getLevel();
    const pool: number[] = [];
    for (let n = 0; n < NOTE_COUNT; n++) {
      if (n === this.lastPipeSemitone) continue;
      if (!level.chromatic && !NATURAL_SEMITONES.includes(n)) continue;
      pool.push(n);
    }
    const targetSemi = pool[Math.floor(Math.random() * pool.length)];

    this.lastPipeSemitone = targetSemi;
    this.pipes.push({
      id: this.nextPipeId++,
      x: xPos,
      width: this.layout.pipeWidth,
      targetSemitone: targetSemi,
      gapHalf: (level.gapSteps * this.layout.semitoneStep) / 2,
      cleared: false,
      clearedAt: -99,
    });
  }

  private update(dt: number): void {
    this.time += dt;

    // 1. Always drift clouds gently
    for (const cloud of this.clouds) {
      cloud.x -= cloud.speed * dt;
      if (cloud.x < -110) {
        cloud.x = this.layout.width + 110;
        cloud.yFrac = 0.1 + Math.random() * 0.72;
      }
    }

    // 2. Title idle animation
    if (this.screen === 'title') {
      this.bird.wingPhase += dt * 7.5;
      this.bird.semitone = 5.5 + Math.sin(this.time * 2.1) * 0.45;
      this.bird.y = semitoneToY(this.bird.semitone, this.layout);
      this.bird.tilt = Math.cos(this.time * 2.1) * 0.08;
      return;
    }

    if (this.screen === 'gameover') {
      return;
    }

    // 3. Process vocal pitch detection (skipped when Click to Drag debug override is active)
    if (!this.clickToDrag) {
      const reading = this.pitchDetector.detect(this.octave, this.time);
      if (reading) {
        this.snapBirdTarget(reading.semitone);
        this.bird.singing = true;
        this.lastMicVoiceTime = this.time;
        this.currentNoteLabel = midiToNoteName(this.octave.rootMidi + this.bird.targetSemitone);
      } else if (this.time - this.lastMicVoiceTime > 0.25) {
        this.bird.singing = false;
      }
    }

    // Smooth bird vertical glide toward target semitone
    const prevY = this.bird.y;
    const lerpRate = 1 - Math.exp(-BIRD_SMOOTHING_RATE * dt);
    this.bird.semitone += (this.bird.targetSemitone - this.bird.semitone) * lerpRate;
    const idleBob = this.bird.singing ? 0 : Math.sin(this.time * 4.2) * 2.5;
    this.bird.y = semitoneToY(this.bird.semitone, this.layout) + idleBob;
    this.bird.velocityY = (this.bird.y - prevY) / Math.max(dt, 0.001);
    this.bird.tilt = Math.max(-0.38, Math.min(0.38, this.bird.velocityY * 0.0014));
    this.bird.wingPhase += dt * (this.bird.singing ? 12.5 : 8.5);

    // 4. Countdown phase (3 -> 2 -> 1 -> playing)
    if (this.screen === 'countdown') {
      this.countdownTimer -= dt;
      const beat = Math.ceil(this.countdownTimer);
      if (beat < this.lastCountdownBeat && beat >= 1) {
        this.lastCountdownBeat = beat;
        this.sound.playReferencePitch(this.octave.rootMidi, 0.5, 0.44);
        this.emitState();
      }

      if (this.countdownTimer <= 0) {
        this.screen = 'playing';
        this.countdownTimer = 0;
        this.spawnPipe(this.layout.width);
        this.spawnTimer = PIPE_INTERVAL_SEC;
        this.emitState();
      }
      return;
    }

    // 5. Playing phase: scroll pipes, check collisions & clears
    const speed = this.getPipeSpeed();

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer += PIPE_INTERVAL_SEC;
      this.spawnPipe(this.layout.width);
    }

    let stateChanged = false;
    const birdR = this.layout.birdHitRadius;

    for (const pipe of this.pipes) {
      pipe.x -= speed * dt;

      const gapCenterY = semitoneToY(pipe.targetSemitone, this.layout);
      const gapTop = gapCenterY - pipe.gapHalf;
      const gapBottom = gapCenterY + pipe.gapHalf;

      // Circle vs top/bottom pipe AABB collision check
      const horizOverlap =
        this.bird.x + birdR > pipe.x && this.bird.x - birdR < pipe.x + pipe.width;

      if (horizOverlap) {
        if (this.bird.y - birdR < gapTop || this.bird.y + birdR > gapBottom) {
          this.triggerGameOver();
          return;
        }
      }

      // Pipe clear: counted once its right edge is well behind the bird (measured from the reference).
      if (!pipe.cleared && pipe.x + pipe.width < this.bird.x - CLEAR_DISTANCE_STEPS * this.layout.semitoneStep) {
        pipe.cleared = true;
        pipe.clearedAt = this.time;
        this.lastScoreAt = this.time;
        this.score += 1;
        const newLevel = levelIndexForScore(this.score);
        if (newLevel !== this.levelIndex) {
          this.prevLevelIndex = this.levelIndex;
          this.levelIndex = newLevel;
          this.levelChangeAt = this.time;
        }
        if (this.score > this.highScore) {
          this.highScore = this.score;
          this.persistState();
        }
        stateChanged = true;
      }
    }

    // Cull off-screen pipes
    if (this.pipes.length > 0 && this.pipes[0].x + this.pipes[0].width < -40) {
      this.pipes.shift();
    }

    if (stateChanged) {
      this.emitState();
    }
  }

  private triggerGameOver(): void {
    this.screen = 'gameover';
    this.pointerDragging = false;
    this.activePointerId = null;
    this.bird.singing = false;
    this.sound.playGameOver();
    if (this.score > this.highScore) {
      this.highScore = this.score;
    }
    this.persistState();
    this.emitState();
  }

  private persistState(): void {
    void saveState<SavedData>('pitch_wing_save', {
      schemaVersion: 1,
      highScore: this.highScore,
      selectedOctaveId: this.octave.id,
      showNoteRail: this.showNoteRail,
      clickToDrag: this.clickToDrag,
    });
  }

  private render(): void {
    const countdownValue = this.screen === 'countdown' ? Math.max(1, Math.ceil(this.countdownTimer)) : 0;
    const countdownFrac =
      this.screen === 'countdown' ? 1 - (this.countdownTimer - Math.floor(this.countdownTimer)) : 0;

    this.renderer.render({
      screen: this.screen,
      layout: this.layout,
      octave: this.octave,
      bird: this.bird,
      pipes: this.pipes,
      clouds: this.clouds,
      score: this.score,
      countdownValue,
      countdownFrac,
      currentNote: this.currentNoteLabel,
      targetPipe: this.getNextTargetPipe(),
      showNoteRail: this.showNoteRail,
      time: this.time,
      levelIndex: this.levelIndex,
      prevLevelIndex: this.prevLevelIndex,
      levelAge: this.time - this.levelChangeAt,
      scoreAge: this.time - this.lastScoreAt,
      micLevel: this.clickToDrag ? null : this.pitchDetector.isActive() ? this.pitchDetector.getLevel() : null,
    });
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      this.rafId = requestAnimationFrame(tick);
      if (this.paused) return;
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      this.update(dt);
      this.render();
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private applyPointerDragY(clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const localY = clientY - rect.top;
    const semi = yToSemitone(localY, this.layout);
    this.bird.targetSemitone = Math.round(semi);
    this.bird.singing = true;
    this.currentNoteLabel = midiToNoteName(this.octave.rootMidi + this.bird.targetSemitone);
  }

  private bindInputs(): void {
    // Allow Space/Enter to start or restart when mic is active or Click to Drag override is ON
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        if ((this.screen === 'title' || this.screen === 'gameover') && this.canStartRun()) {
          e.preventDefault();
          void this.startRun();
        }
      }
    });

    // Click/touch and drag vertically on canvas when Click to Drag debug mode is ON
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.clickToDrag || this.paused) return;
      if (this.screen !== 'countdown' && this.screen !== 'playing') return;
      e.preventDefault();
      this.pointerDragging = true;
      this.activePointerId = e.pointerId;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {}
      this.applyPointerDragY(e.clientY);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.clickToDrag || !this.pointerDragging || this.paused) return;
      if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
      if (this.screen !== 'countdown' && this.screen !== 'playing') return;
      e.preventDefault();
      this.applyPointerDragY(e.clientY);
    });

    const endDrag = (e: PointerEvent) => {
      if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
      this.pointerDragging = false;
      this.activePointerId = null;
      if (this.clickToDrag) {
        this.bird.singing = false;
      }
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    window.addEventListener('resize', () => this.resize());
  }

  private emitState(): void {
    this.callbacks.onStateChange(this.getPublicState());
  }

  private registerWindowHandle(): void {
    const self = this;
    window.game = {
      get state() {
        return self.getPublicState();
      },
      sim(seconds: number) {
        self.sim(seconds);
      },
      setPitchSemitone(semitone: number) {
        self.setPitchSemitone(semitone);
      },
      setClickToDrag(enabled: boolean) {
        self.setClickToDrag(enabled);
      },
      startGame() {
        void self.startRun();
      },
      pause() {
        self.pause();
      },
      resume() {
        self.resume();
      },
    };
  }

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unsubscribeAutoSave?.();
    this.pitchDetector.dispose();
    this.sound.dispose();
  }
}
