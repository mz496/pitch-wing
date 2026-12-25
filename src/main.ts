import { PitchWingGame } from './game';
import { PitchTester } from './pitchTester';
import { ensurePlayAndRecordAudioSession } from './sound';
import { GamePublicState, MicBlockReason, MicStatus, OCTAVE_RANGES } from './types';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required DOM element #${id}`);
  }
  return el as T;
}

function formatMicStatus(
  status: MicStatus,
  micError: string,
  reason: MicBlockReason,
): { hudText: string; titleText: string; helpText: string; tone: string } {
  switch (status) {
    case 'active':
      return {
        hudText: 'Mic: Listening',
        titleText: 'Mic: Active — ready to sing!',
        helpText: '',
        tone: 'active',
      };
    case 'requesting':
      return {
        hudText: 'Mic: Waiting for permission...',
        titleText: 'Mic: Waiting for permission...',
        helpText: '',
        tone: 'pending',
      };
    case 'denied':
    case 'unavailable': {
      switch (reason) {
        case 'opaque_origin':
          return {
            hudText: 'Mic: Blocked by frame',
            titleText: 'Mic: Blocked by sandboxed frame',
            helpText:
              'Chrome blocks microphone access inside a sandboxed/opaque frame even when mic is allowed in browser settings. Open on a standalone HTTPS or localhost page to sing, or use Debug → Click to Drag in Settings.',
            tone: 'warn',
          };
        case 'insecure_context':
          return {
            hudText: 'Mic: HTTPS required',
            titleText: 'Mic: HTTPS required',
            helpText:
              'Your browser requires a secure HTTPS (or localhost) page for microphone access. Open over HTTPS to sing, or use Debug → Click to Drag in Settings.',
            tone: 'warn',
          };
        case 'permissions_policy':
          return {
            hudText: 'Mic: Blocked by frame',
            titleText: 'Mic: Blocked by host frame policy',
            helpText:
              'The embedding page does not allow microphone access in this frame. Open the game standalone to sing, or use Debug → Click to Drag in Settings.',
            tone: 'warn',
          };
        case 'audio_session':
          return {
            hudText: 'Mic: Audio session blocked',
            titleText: 'Mic: Blocked by mobile audio session',
            helpText:
              'This mobile browser or app audio session blocks microphone capture inside this view. Open directly in Safari/Chrome to sing, or use Debug → Click to Drag in Settings.',
            tone: 'warn',
          };
        case 'permission_denied':
          return {
            hudText: 'Mic: Permission blocked',
            titleText: 'Mic: Permission blocked — tap to retry',
            helpText:
              'Allow microphone access in your browser site settings and tap above to retry, or use Debug → Click to Drag in Settings.',
            tone: 'warn',
          };
        case 'not_found':
          return {
            hudText: 'Mic: Not found',
            titleText: 'Mic: No microphone found — tap to retry',
            helpText:
              'Connect a microphone and tap above to retry, or use Debug → Click to Drag in Settings.',
            tone: 'warn',
          };
        case 'busy':
          return {
            hudText: 'Mic: Busy',
            titleText: 'Mic: Busy in another app — tap to retry',
            helpText:
              'Close other apps using your microphone and tap above to retry, or use Debug → Click to Drag in Settings.',
            tone: 'warn',
          };
        default: {
          const detail = micError ? ` (${micError})` : '';
          return {
            hudText: `Mic: Unavailable${detail}`,
            titleText: `Mic: Unavailable${detail} — tap to retry`,
            helpText:
              'Microphone capture is unavailable in this browser context. You can still play using Debug → Click to Drag in Settings.',
            tone: 'warn',
          };
        }
      }
    }
    default: {
      const detail = micError ? ` (${micError})` : '';
      return {
        hudText: 'Mic: Off',
        titleText: detail ? `Mic: Off${detail} — tap to enable` : 'Tap to Enable Microphone',
        helpText: '',
        tone: detail ? 'warn' : 'idle',
      };
    }
  }
}

async function bootstrap(): Promise<void> {
  ensurePlayAndRecordAudioSession();
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const canvas = byId<HTMLCanvasElement>('game-canvas');
  const titleOverlay = byId<HTMLDivElement>('title-overlay');
  const gameoverOverlay = byId<HTMLDivElement>('gameover-overlay');
  const settingsOverlay = byId<HTMLDivElement>('settings-overlay');
  const hudBar = byId<HTMLDivElement>('hud-bar');
  const octaveGrid = byId<HTMLDivElement>('octave-grid');
  const titleMicBtn = byId<HTMLButtonElement>('title-mic-btn');
  const titleMicText = byId<HTMLSpanElement>('title-mic-text');
  const micHelpBox = byId<HTMLDivElement>('mic-help-box');
  const micHelpText = byId<HTMLParagraphElement>('mic-help-text');
  const micHelpDragBtn = byId<HTMLButtonElement>('mic-help-drag-btn');
  const micHelpSettingsBtn = byId<HTMLButtonElement>('mic-help-settings-btn');
  const titleSettingsBtn = byId<HTMLButtonElement>('title-settings-btn');
  const pauseBtn = byId<HTMLButtonElement>('pause-btn');
  const toggleNoteRailBtn = byId<HTMLButtonElement>('toggle-note-rail-btn');
  const toggleClickDragBtn = byId<HTMLButtonElement>('toggle-click-drag-btn');
  const settingsCloseBtn = byId<HTMLButtonElement>('settings-close-btn');
  const startBtn = byId<HTMLButtonElement>('start-btn');
  const restartBtn = byId<HTMLButtonElement>('restart-btn');
  const homeBtn = byId<HTMLButtonElement>('home-btn');
  const micBadge = byId<HTMLButtonElement>('mic-badge');
  const micBadgeText = byId<HTMLSpanElement>('mic-badge-text');
  const titleBest = byId<HTMLDivElement>('title-best');
  const finalScoreEl = byId<HTMLSpanElement>('final-score');
  const bestScoreEl = byId<HTMLSpanElement>('best-score');
  const gameoverOctaveEl = byId<HTMLSpanElement>('gameover-octave');

  const ptToggleBtn = byId<HTMLButtonElement>('pt-toggle-btn');
  const ptBackBtn = byId<HTMLButtonElement>('pt-back-btn');
  const openPitchTestBtn = byId<HTMLButtonElement>('open-pitch-test-btn');
  const pitchTestOverlay = byId<HTMLDivElement>('pitchtest-overlay');

  const octaveButtons = new Map<string, HTMLButtonElement>();
  let settingsOpen = false;
  let pitchTestOpen = false;
  let userPaused = false;
  let pausedForSettings = false;

  // Build quick-tap octave selector pills
  for (const oct of OCTAVE_RANGES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'octave-pill';
    btn.dataset.octaveId = oct.id;
    btn.innerHTML = `<span class="octave-notes">${oct.label}</span><span class="octave-hint">${oct.voiceHint}</span>`;
    octaveGrid.appendChild(btn);
    octaveButtons.set(oct.id, btn);
  }

  const updateUi = (state: GamePublicState) => {

    titleOverlay.classList.toggle('hidden', state.screen !== 'title' || settingsOpen);
    gameoverOverlay.classList.toggle('hidden', state.screen !== 'gameover' || settingsOpen);
    settingsOverlay.classList.toggle('hidden', !settingsOpen || pitchTestOpen);
    pitchTestOverlay.classList.toggle('hidden', !settingsOpen || !pitchTestOpen);
    hudBar.classList.toggle('hidden', state.screen === 'title');

    const inRun = state.screen === 'countdown' || state.screen === 'playing';
    pauseBtn.classList.toggle('hidden', !inRun || settingsOpen);
    if (!inRun && userPaused) {
      userPaused = false;
      pauseBtn.innerHTML = PAUSE_ICON;
      pauseBtn.setAttribute('aria-label', 'Pause');
    }

    // Sync active octave pill
    for (const [id, btn] of octaveButtons) {
      const active = id === state.octaveId;
      btn.classList.toggle('selected', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    // Best score badge on title
    if (state.highScore > 0) {
      titleBest.textContent = `Best Score: ${state.highScore}`;
      titleBest.classList.remove('hidden');
    } else {
      titleBest.classList.add('hidden');
    }

    // Game over stats
    finalScoreEl.textContent = String(state.score);
    bestScoreEl.textContent = String(state.highScore);
    gameoverOctaveEl.textContent = state.octaveId.replace('-', '–');

    // Settings toggles
    toggleNoteRailBtn.textContent = state.showNoteRail ? 'ON' : 'OFF';
    toggleNoteRailBtn.setAttribute('aria-pressed', state.showNoteRail ? 'true' : 'false');

    toggleClickDragBtn.textContent = state.clickToDrag ? 'ON' : 'OFF';
    toggleClickDragBtn.setAttribute('aria-pressed', state.clickToDrag ? 'true' : 'false');

    // Mic status button (title) and HUD badge
    const micReady = state.micStatus === 'active';
    const canStart = state.clickToDrag || micReady;

    if (state.clickToDrag) {
      titleMicText.textContent = 'Debug: Click to Drag (Mic Overridden)';
      titleMicBtn.dataset.tone = 'active';
      micBadgeText.textContent = 'Debug: Click to Drag';
      micBadge.dataset.tone = 'active';
      micHelpBox.classList.add('hidden');
    } else {
      const info = formatMicStatus(state.micStatus, state.micError, state.micBlockReason);
      titleMicText.textContent = info.titleText;
      titleMicBtn.dataset.tone = info.tone;
      micBadgeText.textContent = info.hudText;
      micBadge.dataset.tone = info.tone;
      if (info.helpText) {
        micHelpText.textContent = info.helpText;
        micHelpBox.classList.remove('hidden');
      } else {
        micHelpBox.classList.add('hidden');
      }
    }

    // The level meter on the canvas replaces the "Mic: Listening" pill; keep the pill for errors/retry.
    micBadge.classList.toggle('hidden', micReady && !state.clickToDrag);

    // Gate Start & Restart on active mic unless Click to Drag debug mode overrides it
    startBtn.disabled = !canStart;
    startBtn.textContent = 'START';
    restartBtn.disabled = !canStart;
  };

  const game = new PitchWingGame(canvas, { onStateChange: updateUi });

  const pitchTester = new PitchTester(game.getPitchDetector(), {
    noteEl: byId<HTMLElement>('pt-note'),
    hzEl: byId<HTMLElement>('pt-hz'),
    levelFill: byId<HTMLElement>('pt-level'),
    clarityFill: byId<HTMLElement>('pt-clarity'),
    tuneNeedle: byId<HTMLElement>('pt-needle'),
    canvas: byId<HTMLCanvasElement>('pt-canvas'),
  });

  const setTestButton = (running: boolean, label?: string) => {
    ptToggleBtn.textContent = label ?? (running ? 'STOP TEST' : 'START TEST');
    ptToggleBtn.setAttribute('aria-pressed', running ? 'true' : 'false');
  };

  const stopPitchTest = () => {
    pitchTester.stop();
    setTestButton(false);
  };

  openPitchTestBtn.addEventListener('click', () => {
    pitchTestOpen = true;
    updateUi(game.getPublicState());
  });

  ptBackBtn.addEventListener('click', () => {
    pitchTestOpen = false;
    stopPitchTest();
    updateUi(game.getPublicState());
  });

  ptToggleBtn.addEventListener('click', () => {
    if (pitchTester.isRunning()) {
      stopPitchTest();
      return;
    }
    pitchTester.showIdle();
    setTestButton(false, 'REQUESTING MIC…');
    void game.enableMic().then((status) => {
      if (status === 'active') {
        pitchTester.start();
        setTestButton(true);
      } else {
        const st = game.getPublicState();
        setTestButton(false, `MIC UNAVAILABLE (${st.micError || status}) – RETRY`);
      }
    });
  });

  const openSettings = () => {
    settingsOpen = true;
    const st = game.getPublicState();
    if (st.screen === 'countdown' || st.screen === 'playing') {
      game.pause();
      pausedForSettings = true;
    }
    updateUi(st);
  };

  const closeSettings = () => {
    if (!settingsOpen) return;
    settingsOpen = false;
    pitchTestOpen = false;
    stopPitchTest();
    if (pausedForSettings) {
      pausedForSettings = false;
      game.resume();
    }
    updateUi(game.getPublicState());
  };

  for (const [id, btn] of octaveButtons) {
    btn.addEventListener('click', () => game.selectOctave(id));
  }

  titleMicBtn.addEventListener('click', () => {
    if (game.getPublicState().clickToDrag) return;
    void game.enableMic();
  });

  micHelpDragBtn.addEventListener('click', () => {
    game.setClickToDrag(true, true);
  });

  micHelpSettingsBtn.addEventListener('click', openSettings);
  titleSettingsBtn.addEventListener('click', openSettings);
  settingsCloseBtn.addEventListener('click', closeSettings);

  toggleNoteRailBtn.addEventListener('click', () => {
    game.toggleShowNoteRail();
  });

  toggleClickDragBtn.addEventListener('click', () => {
    game.toggleClickToDrag();
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && settingsOpen) {
      e.preventDefault();
      if (pitchTestOpen) {
        ptBackBtn.click();
        return;
      }
      closeSettings();
    }
  });

  startBtn.addEventListener('click', () => {
    if (startBtn.disabled) return;
    settingsOpen = false;
    pausedForSettings = false;
    void game.startRun();
  });

  restartBtn.addEventListener('click', () => {
    if (restartBtn.disabled) return;
    settingsOpen = false;
    pausedForSettings = false;
    void game.startRun();
  });

  const goHome = () => {
    settingsOpen = false;
    pausedForSettings = false;
    game.goToTitle();
  };
  homeBtn.addEventListener('click', goHome);

  const PAUSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="5" height="16" rx="1.5"/><rect x="14" y="4" width="5" height="16" rx="1.5"/></svg>';
  const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"/></svg>';
  const setPaused = (paused: boolean) => {
    userPaused = paused;
    if (paused) game.pause();
    else game.resume();
    pauseBtn.innerHTML = paused ? PLAY_ICON : PAUSE_ICON;
    pauseBtn.setAttribute('aria-label', paused ? 'Resume' : 'Pause');
  };
  pauseBtn.innerHTML = PAUSE_ICON;
  pauseBtn.addEventListener('click', () => setPaused(!userPaused));

  micBadge.addEventListener('click', () => {
    if (game.getPublicState().clickToDrag) return;
    void game.retryMic();
  });

  await game.init();
}

void bootstrap();
