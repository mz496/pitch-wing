(() => {
  // src/platform.js
  var HOST_STORAGE_TIMEOUT_MS = 2e3;
  var timedOutStorages = /* @__PURE__ */ new WeakSet();
  function getPillowfort() {
    return globalThis.pillowfort;
  }
  function callHostStorage(storage, fn) {
    if (timedOutStorages.has(storage)) {
      return Promise.reject(new Error("Host storage timed out"));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        timedOutStorages.add(storage);
        console.warn(
          "[web-kit] host storage timed out; falling back to localStorage for this session."
        );
        reject(new Error("Host storage timed out"));
      }, HOST_STORAGE_TIMEOUT_MS);
      Promise.resolve().then(fn).then(
        (value) => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            resolve(value);
          }
        },
        (err) => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      );
    });
  }
  function readLocalStorage(key, defaultValue) {
    try {
      const raw = globalThis.localStorage?.getItem(key);
      if (raw === null || raw === void 0) return defaultValue;
      return JSON.parse(raw);
    } catch {
      return defaultValue;
    }
  }
  function writeLocalStorage(key, value) {
    try {
      if (value === void 0) {
        globalThis.localStorage?.removeItem(key);
        return;
      }
      const serialized = JSON.stringify(value);
      if (serialized !== void 0) {
        globalThis.localStorage?.setItem(key, serialized);
      }
    } catch {
    }
  }
  async function loadState(key, defaultValue) {
    const storage = getPillowfort()?.storage;
    if (storage?.get) {
      try {
        const value = await callHostStorage(
          storage,
          () => storage.get(key, defaultValue)
        );
        return value === null || value === void 0 ? defaultValue : value;
      } catch {
      }
    }
    return readLocalStorage(key, defaultValue);
  }
  async function saveState(key, value) {
    const storage = getPillowfort()?.storage;
    if (storage?.set) {
      try {
        return await callHostStorage(storage, () => storage.set(key, value));
      } catch {
      }
    }
    writeLocalStorage(key, value);
    return value;
  }
  function mirrorAutoSaveToLocalStorage(data, options) {
    if (data === void 0 || data === null) return;
    if (options.key) {
      writeLocalStorage(options.key, data);
    } else if (typeof data === "object" && !Array.isArray(data)) {
      for (const [k, v] of Object.entries(data)) {
        if (v !== void 0) writeLocalStorage(k, v);
      }
    }
  }
  async function persistAutoSaveResult(data, options) {
    if (data === void 0 || data === null) return;
    if (options.key) {
      await saveState(options.key, data);
    } else if (typeof data === "object" && !Array.isArray(data)) {
      await Promise.all(
        Object.entries(data).filter(([, v]) => v !== void 0).map(([k, v]) => saveState(k, v))
      );
    }
  }
  function registerAutoSave(callback, options = {}) {
    const storage = getPillowfort()?.storage;
    if (storage?.onAutoSave && !timedOutStorages.has(storage)) {
      return storage.onAutoSave(async (reason) => {
        const data = await callback(reason);
        if (timedOutStorages.has(storage)) {
          await persistAutoSaveResult(data, options);
          return void 0;
        }
        mirrorAutoSaveToLocalStorage(data, options);
        return data;
      }, options);
    }
    let disposed = false;
    const run = async (reason) => {
      if (disposed) return;
      try {
        const data = await callback(reason);
        await persistAutoSaveResult(data, options);
      } catch (error) {
        console.error("[web-kit] auto-save:", error);
      }
    };
    const abort = new AbortController();
    const listenerOpts = { signal: abort.signal };
    const doc = globalThis.document;
    const win = globalThis.window;
    doc?.addEventListener(
      "visibilitychange",
      () => {
        if (doc?.visibilityState === "hidden") void run("visibilitychange");
      },
      listenerOpts
    );
    win?.addEventListener("pagehide", () => void run("pagehide"), listenerOpts);
    const rawInterval = options.intervalMs ?? 1e4;
    let timer = null;
    if (Number.isFinite(rawInterval) && rawInterval > 0) {
      const clampedMs = Math.max(1e3, rawInterval);
      timer = setInterval(() => void run("interval"), clampedMs);
    }
    return () => {
      disposed = true;
      abort.abort();
      if (timer !== null) clearInterval(timer);
    };
  }

  // src/types.ts
  var OCTAVE_RANGES = [
    { id: "C3-C4", label: "C3\u2013C4", rootMidi: 48, topMidi: 60, voiceHint: "Low" },
    { id: "F3-F4", label: "F3\u2013F4", rootMidi: 53, topMidi: 65, voiceHint: "Baritone" },
    { id: "A3-A4", label: "A3\u2013A4", rootMidi: 57, topMidi: 69, voiceHint: "Alto" },
    { id: "C4-C5", label: "C4\u2013C5", rootMidi: 60, topMidi: 72, voiceHint: "Middle" },
    { id: "F4-F5", label: "F4\u2013F5", rootMidi: 65, topMidi: 77, voiceHint: "Mezzo" },
    { id: "A4-A5", label: "A4\u2013A5", rootMidi: 69, topMidi: 81, voiceHint: "High" }
  ];
  var DEFAULT_OCTAVE_ID = "C4-C5";
  var NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }
  function freqToMidi(freq) {
    return 69 + 12 * Math.log2(freq / 440);
  }
  function midiToNoteName(midi) {
    const rounded = Math.round(midi);
    const noteIdx = (rounded % 12 + 12) % 12;
    const octave = Math.floor(rounded / 12) - 1;
    return `${NOTE_NAMES[noteIdx]}${octave}`;
  }
  function midiToPitchClass(midi) {
    const rounded = Math.round(midi);
    const noteIdx = (rounded % 12 + 12) % 12;
    return NOTE_NAMES[noteIdx];
  }
  function isNaturalNote(midi) {
    const noteIdx = (Math.round(midi) % 12 + 12) % 12;
    return noteIdx === 0 || noteIdx === 2 || noteIdx === 4 || noteIdx === 5 || noteIdx === 7 || noteIdx === 9 || noteIdx === 11;
  }
  function getOctaveById(id) {
    return OCTAVE_RANGES.find((o) => o.id === id) ?? OCTAVE_RANGES[3];
  }
  var DEFAULT_SAVED_DATA = {
    schemaVersion: 1,
    highScore: 0,
    selectedOctaveId: DEFAULT_OCTAVE_ID,
    showNoteRail: false,
    clickToDrag: false
  };

  // src/sound.ts
  function ensurePlayAndRecordAudioSession() {
    if (typeof navigator === "undefined" || !("audioSession" in navigator)) return;
    const nav = navigator;
    if (!nav.audioSession) return;
    try {
      if (nav.audioSession.type !== "play-and-record") {
        nav.audioSession.type = "play-and-record";
      }
    } catch {
    }
  }
  var SoundManager = class {
    ctx = null;
    sfxGain = null;
    constructor() {
      ensurePlayAndRecordAudioSession();
    }
    ensureContext() {
      if (this.ctx && this.ctx.state !== "closed") {
        return this.ctx;
      }
      ensurePlayAndRecordAudioSession();
      const AudioCtx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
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
    unlock() {
      ensurePlayAndRecordAudioSession();
      const ctx = this.ensureContext();
      if (ctx && ctx.state === "suspended") {
        void ctx.resume().catch(() => {
        });
      }
      return ctx;
    }
    getContext() {
      return this.ctx && this.ctx.state !== "closed" ? this.ctx : null;
    }
    suspend() {
      if (this.ctx && this.ctx.state === "running") {
        void this.ctx.suspend().catch(() => {
        });
      }
    }
    async resetContext() {
      const oldCtx = this.ctx;
      this.ctx = null;
      this.sfxGain = null;
      if (oldCtx && oldCtx.state !== "closed") {
        await oldCtx.close().catch(() => {
        });
      }
      ensurePlayAndRecordAudioSession();
    }
    /**
     * Plays a clear, warm reference pitch tone at the exact MIDI note frequency.
     * Used on each beat of the 3-2-1 countdown and when previewing an octave.
     */
    playReferencePitch(midi, durationSec = 0.48, volume = 0.42) {
      const ctx = this.getContext();
      const dest = this.sfxGain;
      if (!ctx || !dest) return;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {
        });
      }
      const now = ctx.currentTime;
      const freq = midiToFreq(midi);
      const env = ctx.createGain();
      env.gain.setValueAtTime(1e-4, now);
      env.gain.linearRampToValueAtTime(volume, now + 0.02);
      env.gain.exponentialRampToValueAtTime(volume * 0.65, now + durationSec * 0.65);
      env.gain.exponentialRampToValueAtTime(1e-4, now + durationSec);
      env.connect(dest);
      const osc1 = ctx.createOscillator();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(freq, now);
      const g1 = ctx.createGain();
      g1.gain.value = 0.78;
      osc1.connect(g1).connect(env);
      const osc2 = ctx.createOscillator();
      osc2.type = "triangle";
      osc2.frequency.setValueAtTime(freq, now);
      const g2 = ctx.createGain();
      g2.gain.value = 0.16;
      osc2.connect(g2).connect(env);
      const osc3 = ctx.createOscillator();
      osc3.type = "sine";
      osc3.frequency.setValueAtTime(freq * 2, now);
      const g3 = ctx.createGain();
      g3.gain.setValueAtTime(0.12, now);
      g3.gain.exponentialRampToValueAtTime(1e-3, now + durationSec * 0.45);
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
    playUiTap() {
      const ctx = this.getContext();
      const dest = this.sfxGain;
      if (!ctx || !dest) return;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {
        });
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.055);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(1e-4, now + 0.06);
      osc.connect(gain).connect(dest);
      osc.start(now);
      osc.stop(now + 0.07);
    }
    /**
     * Distinct but gentle game over bonk + descending tone.
     */
    playGameOver() {
      const ctx = this.getContext();
      const dest = this.sfxGain;
      if (!ctx || !dest) return;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {
        });
      }
      const now = ctx.currentTime;
      const thud = ctx.createOscillator();
      const thudGain = ctx.createGain();
      thud.type = "triangle";
      thud.frequency.setValueAtTime(170, now);
      thud.frequency.exponentialRampToValueAtTime(68, now + 0.14);
      thudGain.gain.setValueAtTime(0.32, now);
      thudGain.gain.exponentialRampToValueAtTime(1e-4, now + 0.16);
      thud.connect(thudGain).connect(dest);
      thud.start(now);
      thud.stop(now + 0.18);
      const notes = [330, 247];
      notes.forEach((freq, idx) => {
        const start = now + 0.06 + idx * 0.14;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.94, start + 0.22);
        gain.gain.setValueAtTime(1e-4, start);
        gain.gain.linearRampToValueAtTime(0.22, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(1e-4, start + 0.24);
        osc.connect(gain).connect(dest);
        osc.start(start);
        osc.stop(start + 0.26);
      });
    }
    dispose() {
      const oldCtx = this.ctx;
      this.ctx = null;
      this.sfxGain = null;
      if (oldCtx && oldCtx.state !== "closed") {
        void oldCtx.close().catch(() => {
        });
      }
    }
  };

  // src/pitchDetector.ts
  var PitchDetector = class {
    audioCtx = null;
    analyser = null;
    stream = null;
    source = null;
    buffer = new Float32Array(2048);
    status = "idle";
    lastError = "";
    blockReason = "none";
    lastRms = 0;
    pendingRequest = null;
    recentMidis = [];
    lastReading = null;
    lastValidTime = 0;
    getStatus() {
      return this.status;
    }
    getError() {
      return this.lastError;
    }
    getBlockReason() {
      return this.blockReason;
    }
    getLevel() {
      if (this.status !== "active") return 0;
      return Math.max(0, Math.min(1, this.lastRms * 12));
    }
    isActive() {
      return this.status === "active" && this.analyser !== null;
    }
    detectEnvironmentBlock() {
      const isOpaqueOrigin = typeof window !== "undefined" && (window.origin === "null" || window.location?.origin === "null");
      if (isOpaqueOrigin) {
        return { reason: "opaque_origin", error: "Invalid security origin (sandboxed frame)" };
      }
      if (typeof window !== "undefined" && window.isSecureContext === false) {
        return { reason: "insecure_context", error: "HTTPS required for mic" };
      }
      const policyBlocked = typeof document !== "undefined" && document.permissionsPolicy?.allowsFeature?.("microphone") === false;
      if (policyBlocked) {
        return { reason: "permissions_policy", error: "Blocked by frame policy" };
      }
      if (typeof navigator === "undefined" || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
        return { reason: "unsupported", error: "Microphone not supported" };
      }
      return { reason: "none", error: "" };
    }
    classifyError(err) {
      const name = err instanceof Error ? err.name : "";
      const message = err instanceof Error ? err.message : String(err ?? "");
      const lowerMsg = message.toLowerCase();
      const env = this.detectEnvironmentBlock();
      const isAudioSessionErr = /audio\s*session|category.*capture/i.test(message);
      if (isAudioSessionErr) {
        return {
          status: "unavailable",
          reason: "audio_session",
          error: "Blocked by mobile audio session",
          name,
          message
        };
      }
      const isSecurityOriginErr = name === "SecurityError" || lowerMsg.includes("invalid security origin") || lowerMsg.includes("secure origin");
      if (isSecurityOriginErr) {
        if (env.reason === "insecure_context") {
          return {
            status: "unavailable",
            reason: "insecure_context",
            error: "HTTPS required for mic",
            name,
            message
          };
        }
        if (env.reason === "permissions_policy" || lowerMsg.includes("policy")) {
          return {
            status: "denied",
            reason: "permissions_policy",
            error: "Blocked by frame policy",
            name,
            message
          };
        }
        return {
          status: "unavailable",
          reason: "opaque_origin",
          error: "Invalid security origin (sandboxed frame)",
          name,
          message
        };
      }
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        if (env.reason === "permissions_policy" || lowerMsg.includes("policy")) {
          return {
            status: "denied",
            reason: "permissions_policy",
            error: "Blocked by frame policy",
            name,
            message
          };
        }
        if (env.reason === "opaque_origin") {
          return {
            status: "unavailable",
            reason: "opaque_origin",
            error: "Invalid security origin (sandboxed frame)",
            name,
            message
          };
        }
        return {
          status: "denied",
          reason: "permission_denied",
          error: "Permission blocked",
          name,
          message
        };
      }
      if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        return {
          status: "unavailable",
          reason: "not_found",
          error: "No microphone found",
          name,
          message
        };
      }
      if (name === "NotReadableError" || name === "TrackStartError") {
        return {
          status: "denied",
          reason: "busy",
          error: "Mic busy in another app",
          name,
          message
        };
      }
      return {
        status: "unavailable",
        reason: env.reason !== "none" ? env.reason : "other",
        error: message || env.error || "Microphone unavailable",
        name,
        message
      };
    }
    checkAvailability() {
      const env = this.detectEnvironmentBlock();
      if (env.reason !== "none") {
        this.status = env.reason === "permissions_policy" ? "denied" : "unavailable";
        this.blockReason = env.reason;
        this.lastError = env.error;
      } else if (this.status === "unavailable") {
        this.status = "idle";
        this.blockReason = "none";
        this.lastError = "";
      }
      return this.status;
    }
    resumeContext() {
      ensurePlayAndRecordAudioSession();
      if (this.audioCtx && this.audioCtx.state === "suspended") {
        void this.audioCtx.resume().catch(() => {
        });
      }
    }
    requestMic(getOrCreateContext, onStatusChange, prepareForCapture, resetOutputContext) {
      const hasLiveTrack = this.stream?.getAudioTracks().some((t) => t.readyState === "live") ?? false;
      if (this.status === "active" && hasLiveTrack && this.analyser) {
        ensurePlayAndRecordAudioSession();
        if (this.audioCtx && this.audioCtx.state === "suspended") {
          void this.audioCtx.resume().catch(() => {
          });
        }
        return Promise.resolve("active");
      }
      if (typeof navigator === "undefined" || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
        const env = this.detectEnvironmentBlock();
        this.status = "unavailable";
        this.blockReason = env.reason !== "none" ? env.reason : "unsupported";
        this.lastError = env.error || "Microphone not supported";
        console.warn("[PitchWing] Microphone API unavailable:", this.lastError);
        onStatusChange?.();
        return Promise.resolve(this.status);
      }
      prepareForCapture?.();
      ensurePlayAndRecordAudioSession();
      let gumPromise;
      try {
        gumPromise = navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (syncErr) {
        const classified = this.classifyError(syncErr);
        this.status = classified.status;
        this.blockReason = classified.reason;
        this.lastError = classified.error;
        this.lastRms = 0;
        console.warn("[PitchWing] getUserMedia failed:", classified.name || "Error", classified.message);
        onStatusChange?.();
        return Promise.resolve(this.status);
      }
      this.status = "requesting";
      this.blockReason = "none";
      this.lastError = "";
      onStatusChange?.();
      const requestPromise = (async () => {
        try {
          let stream;
          try {
            stream = await gumPromise;
          } catch (firstErr) {
            const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr ?? "");
            const isAudioSessionErr = /audio\s*session|category/i.test(firstMsg);
            if (!isAudioSessionErr) {
              throw firstErr;
            }
            if (this.audioCtx && this.audioCtx.state !== "closed") {
              await this.audioCtx.close().catch(() => {
              });
              this.audioCtx = null;
            }
            await resetOutputContext?.();
            if (typeof navigator !== "undefined" && "audioSession" in navigator) {
              const nav = navigator;
              if (nav.audioSession) {
                try {
                  nav.audioSession.type = "auto";
                } catch {
                }
              }
            }
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          }
          ensurePlayAndRecordAudioSession();
          const Ctx = window.AudioContext || window.webkitAudioContext;
          const activeCtx = getOrCreateContext?.() ?? this.audioCtx ?? (Ctx ? new Ctx() : null);
          if (!activeCtx) {
            throw new Error("AudioContext unavailable");
          }
          if (activeCtx.state === "suspended") {
            await activeCtx.resume().catch(() => {
            });
          }
          if (this.source) {
            try {
              this.source.disconnect();
            } catch {
            }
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
            track.addEventListener("ended", () => {
              if (this.stream === stream) {
                this.status = "idle";
                this.blockReason = "none";
                this.lastError = "Microphone disconnected";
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
          this.lastError = "";
          this.blockReason = "none";
          this.status = "active";
          onStatusChange?.();
          return this.status;
        } catch (err) {
          const classified = this.classifyError(err);
          let inIframe = false;
          try {
            inIframe = typeof window !== "undefined" && window.self !== window.top;
          } catch {
            inIframe = true;
          }
          console.warn("[PitchWing] getUserMedia failed:", classified.name || "Error", classified.message, {
            origin: typeof window !== "undefined" ? window.origin : "unknown",
            isSecureContext: typeof window !== "undefined" ? window.isSecureContext : false,
            inIframe,
            blockReason: classified.reason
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
    detect(octave, nowSec) {
      if (this.status !== "active" || !this.analyser || !this.audioCtx) {
        this.lastRms = 0;
        return null;
      }
      if (this.audioCtx.state === "suspended") {
        this.lastRms = 0;
        return null;
      }
      this.analyser.getFloatTimeDomainData(this.buffer);
      let sumSq = 0;
      const len = this.buffer.length;
      for (let i = 0; i < len; i++) {
        const s = this.buffer[i];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / len);
      this.lastRms = rms;
      if (rms < 8e-3) {
        if (nowSec - this.lastValidTime > 0.18) {
          this.recentMidis.length = 0;
          this.lastReading = null;
        }
        return null;
      }
      const sampleRate = this.audioCtx.sampleRate;
      const minFreq = midiToFreq(octave.rootMidi - 3);
      const maxFreq = midiToFreq(octave.topMidi + 3);
      const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
      const maxTau = Math.min(Math.floor(len / 2) - 1, Math.ceil(sampleRate / minFreq));
      if (maxTau <= minTau + 2) {
        return null;
      }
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
        cmndf[tau] = runningSum > 0 ? diff[tau] * tau / runningSum : 1;
      }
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
        rms
      };
      return this.lastReading;
    }
    dispose() {
      if (this.source) {
        try {
          this.source.disconnect();
        } catch {
        }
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
      this.status = "idle";
    }
  };

  // src/renderer.ts
  function computeLayout(width, height) {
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
      compact
    };
  }
  function semitoneToY(semitone, layout) {
    const clamped = Math.max(-0.35, Math.min(12.35, semitone));
    return layout.playBottom - clamped * layout.semitoneStep;
  }
  function yToSemitone(y, layout) {
    const raw = (layout.playBottom - y) / layout.semitoneStep;
    return Math.max(0, Math.min(12, raw));
  }
  var GameRenderer = class {
    ctx;
    constructor(ctx) {
      this.ctx = ctx;
    }
    render(state) {
      const { ctx } = this;
      const { layout, screen } = state;
      ctx.save();
      this.drawSky(layout);
      this.drawClouds(state.clouds, layout);
      if (state.showNoteRail && (screen === "countdown" || screen === "playing" || screen === "gameover")) {
        this.drawPitchRuler(state);
      }
      if (screen === "playing" || screen === "gameover") {
        this.drawPipes(state);
      }
      this.drawCardinal(state);
      if (state.showNoteRail && (screen === "countdown" || screen === "playing")) {
        this.drawBirdNoteBadge(state);
      }
      if (screen === "countdown") {
        this.drawCountdown(state);
      }
      if (screen === "countdown" || screen === "playing") {
        this.drawScoreCounter(state);
      }
      ctx.restore();
    }
    drawSky(layout) {
      const { ctx } = this;
      const grad = ctx.createLinearGradient(0, 0, 0, layout.height);
      grad.addColorStop(0, "#6BC5F8");
      grad.addColorStop(0.52, "#A7DEFC");
      grad.addColorStop(1, "#DFF4FF");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, layout.width, layout.height);
      const mistGrad = ctx.createLinearGradient(0, layout.height - 70, 0, layout.height);
      mistGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
      mistGrad.addColorStop(1, "rgba(255, 255, 255, 0.45)");
      ctx.fillStyle = mistGrad;
      ctx.fillRect(0, layout.height - 70, layout.width, 70);
    }
    drawClouds(clouds, layout) {
      const { ctx } = this;
      for (const cloud of clouds) {
        const cx = cloud.x;
        const cy = cloud.yFrac * layout.height;
        const s = cloud.scale;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(s, s);
        ctx.globalAlpha = cloud.opacity;
        ctx.fillStyle = "#D7EEFA";
        this.traceCloudPath(ctx, cloud.variant, 0, 5);
        ctx.fill();
        ctx.fillStyle = "#FFFFFF";
        this.traceCloudPath(ctx, cloud.variant, 0, 0);
        ctx.fill();
        ctx.restore();
      }
    }
    traceCloudPath(ctx, variant, ox, oy) {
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
    drawPitchRuler(state) {
      const { ctx } = this;
      const { layout, octave, targetPipe, bird } = state;
      const activeTargetSemi = targetPipe ? targetPipe.targetSemitone : 0;
      const birdNearestSemi = Math.round(bird.semitone);
      ctx.save();
      ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
      ctx.fillRect(0, layout.playTop - 10, layout.rulerWidth, layout.playHeight + 20);
      if (targetPipe && state.screen === "playing") {
        const targetY = semitoneToY(activeTargetSemi, layout);
        ctx.save();
        ctx.strokeStyle = "rgba(0, 149, 182, 0.22)";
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
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      for (let s = 0; s <= 12; s++) {
        const y = semitoneToY(s, layout);
        const midi = octave.rootMidi + s;
        const natural = isNaturalNote(midi);
        const isTarget = targetPipe !== null && s === activeTargetSemi && state.screen === "playing";
        const isCountdownRef = state.screen === "countdown" && s === 0;
        const isCurrent = s === birdNearestSemi && bird.singing;
        if (natural || isTarget || isCountdownRef) {
          ctx.strokeStyle = isTarget || isCountdownRef ? "rgba(0, 149, 182, 0.35)" : "rgba(255, 255, 255, 0.35)";
          ctx.lineWidth = isTarget || isCountdownRef ? 1.5 : 1;
          ctx.beginPath();
          ctx.moveTo(layout.rulerWidth - 6, y);
          ctx.lineTo(layout.rulerWidth, y);
          ctx.stroke();
        } else {
          ctx.strokeStyle = "rgba(15, 76, 117, 0.22)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(layout.rulerWidth - 4, y);
          ctx.lineTo(layout.rulerWidth, y);
          ctx.stroke();
        }
        const showLabel = natural || isTarget || isCurrent || isCountdownRef;
        if (showLabel) {
          const label = midiToNoteName(midi);
          if (isTarget || isCountdownRef) {
            ctx.fillStyle = "#007799";
            this.roundRect(ctx, 4, y - 9, layout.rulerWidth - 10, 18, 6);
            ctx.fill();
            ctx.fillStyle = "#FFFFFF";
            ctx.fillText(label, layout.rulerWidth - 9, y + 0.5);
          } else if (isCurrent) {
            ctx.fillStyle = "rgba(239, 35, 60, 0.9)";
            ctx.fillText(label, layout.rulerWidth - 9, y + 0.5);
          } else {
            ctx.fillStyle = "rgba(12, 74, 110, 0.72)";
            ctx.fillText(label, layout.rulerWidth - 9, y + 0.5);
          }
        }
      }
      ctx.restore();
    }
    drawPipes(state) {
      const { ctx } = this;
      const { pipes, layout, octave, targetPipe } = state;
      for (const pipe of pipes) {
        const gapCenterY = semitoneToY(pipe.targetSemitone, layout);
        const gapTop = gapCenterY - layout.gapHalfHeight;
        const gapBottom = gapCenterY + layout.gapHalfHeight;
        const palette = pipe.cleared ? {
          body: "#22C55E",
          highlight: "#7CE8A5",
          shadow: "#16A34A",
          stroke: "#14532D"
        } : {
          body: "#00C8E8",
          highlight: "#6BF0FF",
          shadow: "#0096B8",
          stroke: "#005F75"
        };
        const capHeight = Math.max(18, Math.min(26, layout.pipeWidth * 0.4));
        const capOverhang = 5;
        if (gapTop > 0) {
          this.drawPipeSegment(
            pipe.x,
            -4,
            pipe.width,
            gapTop + 4,
            capHeight,
            capOverhang,
            "top",
            palette
          );
        }
        if (gapBottom < layout.height) {
          this.drawPipeSegment(
            pipe.x,
            gapBottom,
            pipe.width,
            layout.height - gapBottom + 4,
            capHeight,
            capOverhang,
            "bottom",
            palette
          );
        }
        if (!pipe.cleared) {
          const noteName = midiToPitchClass(octave.rootMidi + pipe.targetSemitone);
          const isPrimary = targetPipe?.id === pipe.id;
          this.drawPipeGoalBadge(
            pipe.x + pipe.width / 2,
            gapCenterY,
            noteName,
            isPrimary,
            layout.compact
          );
        }
      }
    }
    drawPipeSegment(x, y, w, h, capH, overhang, side, palette) {
      const { ctx } = this;
      if (h <= 0) return;
      const actualCapH = Math.min(capH, h);
      const bodyX = x;
      const bodyW = w;
      ctx.fillStyle = palette.body;
      ctx.fillRect(bodyX, y, bodyW, h);
      ctx.fillStyle = palette.highlight;
      ctx.fillRect(bodyX + bodyW * 0.14, y, bodyW * 0.18, h);
      ctx.fillStyle = palette.shadow;
      ctx.fillRect(bodyX + bodyW * 0.74, y, bodyW * 0.22, h);
      ctx.strokeStyle = palette.stroke;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(bodyX, y, bodyW, h);
      const capX = x - overhang;
      const capW = w + overhang * 2;
      const capY = side === "top" ? y + h - actualCapH : y;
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
    drawPipeGoalBadge(cx, cy, noteName, isPrimary, compact) {
      const { ctx } = this;
      ctx.save();
      const fontSize = compact ? 13 : 15;
      ctx.font = `700 ${fontSize}px "Varela Round", sans-serif`;
      const textW = ctx.measureText(noteName).width;
      const pillW = Math.max(compact ? 36 : 42, textW + 14);
      const pillH = compact ? 22 : 25;
      ctx.globalAlpha = isPrimary ? 0.96 : 0.72;
      ctx.fillStyle = isPrimary ? "#0C4A6E" : "rgba(12, 74, 110, 0.75)";
      this.roundRect(ctx, cx - pillW / 2, cy - pillH / 2, pillW, pillH, pillH / 2);
      ctx.fill();
      ctx.strokeStyle = isPrimary ? "#FFFFFF" : "rgba(255, 255, 255, 0.6)";
      ctx.lineWidth = isPrimary ? 2 : 1.5;
      this.roundRect(ctx, cx - pillW / 2, cy - pillH / 2, pillW, pillH, pillH / 2);
      ctx.stroke();
      ctx.fillStyle = "#FFFFFF";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(noteName, cx, cy + 0.5);
      ctx.restore();
    }
    /**
     * Cute red cardinal bird vector art with a crisp cross symbol on its wing.
     */
    drawCardinal(state) {
      const { ctx } = this;
      const { bird, layout } = state;
      const scale = layout.birdVisualScale;
      ctx.save();
      ctx.translate(bird.x, bird.y);
      ctx.rotate(bird.tilt);
      ctx.scale(scale, scale);
      ctx.fillStyle = "#B91C1C";
      ctx.strokeStyle = "#7F1D1D";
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
      ctx.fillStyle = "#EF233C";
      ctx.strokeStyle = "#7F1D1D";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 1, 21, 17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#FF6B7A";
      ctx.beginPath();
      ctx.ellipse(2, 6, 12, 8, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#EF233C";
      ctx.strokeStyle = "#7F1D1D";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-8, -14);
      ctx.quadraticCurveTo(-5, -28, 3, -27);
      ctx.quadraticCurveTo(2, -19, 8, -15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#1E1B18";
      ctx.beginPath();
      ctx.moveTo(6, -10);
      ctx.quadraticCurveTo(18, -9, 20, 0);
      ctx.quadraticCurveTo(18, 9, 8, 8);
      ctx.quadraticCurveTo(4, 2, 6, -10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#FF9F1C";
      ctx.strokeStyle = "#9A3412";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(18, -5);
      ctx.lineTo(31, 0);
      ctx.lineTo(18, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#E07A00";
      ctx.beginPath();
      ctx.moveTo(18, 1);
      ctx.lineTo(27, 1);
      ctx.lineTo(18, 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(11, -4, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#111827";
      ctx.beginPath();
      ctx.arc(12.2, -4, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(13.1, -5.1, 1, 0, Math.PI * 2);
      ctx.fill();
      const flapAngle = Math.sin(bird.wingPhase) * 0.32;
      ctx.save();
      ctx.translate(-3, 2);
      ctx.rotate(flapAngle);
      ctx.fillStyle = "#C81E32";
      ctx.strokeStyle = "#7F1D1D";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-3, 2, 13, 9.5, -0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#FFFFFF";
      ctx.strokeStyle = "#7F1D1D";
      ctx.lineWidth = 0.8;
      const crossCx = -3.5;
      const crossCy = 2.2;
      const armLen = 5.6;
      const armThick = 2.6;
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
    drawBirdNoteBadge(state) {
      const { ctx } = this;
      const { bird, currentNote, targetPipe, layout } = state;
      if (!currentNote) return;
      const isMatched = targetPipe !== null && Math.abs(bird.semitone - targetPipe.targetSemitone) <= 0.48;
      const badgeX = bird.x;
      const badgeY = Math.max(layout.playTop - 4, bird.y - 30 * layout.birdVisualScale - 10);
      ctx.save();
      const fontSize = layout.compact ? 12 : 13;
      ctx.font = `700 ${fontSize}px "Varela Round", sans-serif`;
      const textW = ctx.measureText(currentNote).width;
      const pillW = Math.max(36, textW + 14);
      const pillH = 21;
      ctx.fillStyle = isMatched ? "#16A34A" : "rgba(255, 255, 255, 0.92)";
      this.roundRect(ctx, badgeX - pillW / 2, badgeY - pillH / 2, pillW, pillH, 10.5);
      ctx.fill();
      ctx.strokeStyle = isMatched ? "#14532D" : "#0369A1";
      ctx.lineWidth = 1.8;
      this.roundRect(ctx, badgeX - pillW / 2, badgeY - pillH / 2, pillW, pillH, 10.5);
      ctx.stroke();
      ctx.fillStyle = isMatched ? "#FFFFFF" : "#0C4A6E";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(currentNote, badgeX, badgeY + 0.5);
      ctx.restore();
    }
    drawCountdown(state) {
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
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 10;
      ctx.strokeStyle = "#0C4A6E";
      ctx.lineJoin = "round";
      ctx.strokeText(String(countdownValue), 0, 0);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(String(countdownValue), 0, 0);
      ctx.restore();
      const refNote = midiToNoteName(octave.rootMidi);
      const label = `Reference Pitch: ${refNote}`;
      ctx.save();
      ctx.font = `700 ${layout.compact ? 14 : 16}px "Varela Round", sans-serif`;
      const w = ctx.measureText(label).width + 28;
      const h = 34;
      const py = cy + (layout.compact ? 64 : 84);
      ctx.fillStyle = "rgba(12, 74, 110, 0.85)";
      this.roundRect(ctx, cx - w / 2, py - h / 2, w, h, 17);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
      ctx.lineWidth = 2;
      this.roundRect(ctx, cx - w / 2, py - h / 2, w, h, 17);
      ctx.stroke();
      ctx.fillStyle = "#FFFFFF";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, cx, py + 0.5);
      ctx.restore();
    }
    drawScoreCounter(state) {
      const { ctx } = this;
      const { layout, score } = state;
      const text = String(score);
      ctx.save();
      const fontSize = layout.compact ? 28 : 34;
      ctx.font = `400 ${fontSize}px "Lilita One", sans-serif`;
      const textW = ctx.measureText(text).width;
      const pillW = Math.max(layout.compact ? 58 : 70, textW + 30);
      const pillH = layout.compact ? 42 : 48;
      const rightMargin = layout.compact ? 14 : 20;
      const topMargin = layout.compact ? 12 : 16;
      const x = layout.width - rightMargin - pillW;
      const y = topMargin;
      ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
      this.roundRect(ctx, x, y, pillW, pillH, 14);
      ctx.fill();
      ctx.strokeStyle = "#0369A1";
      ctx.lineWidth = 2.5;
      this.roundRect(ctx, x, y, pillW, pillH, 14);
      ctx.stroke();
      ctx.fillStyle = "#0C4A6E";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x + pillW / 2, y + pillH / 2 + 1);
      ctx.restore();
    }
    roundRect(ctx, x, y, w, h, r) {
      const radius = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
    }
  };

  // src/game.ts
  var PitchWingGame = class {
    canvas;
    ctx;
    renderer;
    sound;
    pitchDetector;
    callbacks;
    layout;
    screen = "title";
    octave = getOctaveById(DEFAULT_SAVED_DATA.selectedOctaveId);
    score = 0;
    highScore = 0;
    showNoteRail = DEFAULT_SAVED_DATA.showNoteRail;
    clickToDrag = DEFAULT_SAVED_DATA.clickToDrag;
    paused = false;
    time = 0;
    countdownTimer = 0;
    lastCountdownBeat = 0;
    bird;
    pipes = [];
    clouds = [];
    nextPipeId = 1;
    lastPipeSemitone = 0;
    pipeSpawnAccum = 0;
    rafId = null;
    lastFrameMs = 0;
    unsubscribeAutoSave = null;
    lastMicVoiceTime = -10;
    currentNoteLabel = "";
    pointerDragging = false;
    activePointerId = null;
    constructor(canvas, callbacks) {
      this.canvas = canvas;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Could not initialize 2D canvas context");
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
    async init() {
      const saved = await loadState("pitch_wing_save", DEFAULT_SAVED_DATA);
      const merged = {
        ...DEFAULT_SAVED_DATA,
        ...saved && typeof saved === "object" ? saved : {}
      };
      this.highScore = Number.isFinite(merged.highScore) && merged.highScore >= 0 ? merged.highScore : 0;
      this.octave = getOctaveById(merged.selectedOctaveId);
      this.showNoteRail = typeof merged.showNoteRail === "boolean" ? merged.showNoteRail : false;
      this.clickToDrag = typeof merged.clickToDrag === "boolean" ? merged.clickToDrag : false;
      this.unsubscribeAutoSave = registerAutoSave(
        () => ({
          pitch_wing_save: {
            schemaVersion: 1,
            highScore: this.highScore,
            selectedOctaveId: this.octave.id,
            showNoteRail: this.showNoteRail,
            clickToDrag: this.clickToDrag
          }
        }),
        { intervalMs: 1e4 }
      );
      this.pitchDetector.checkAvailability();
      this.currentNoteLabel = midiToNoteName(this.octave.rootMidi);
      this.emitState();
      this.startLoop();
    }
    canStartRun() {
      return this.clickToDrag || this.pitchDetector.isActive();
    }
    handleMicStatusChange() {
      if (!this.clickToDrag && !this.pitchDetector.isActive() && (this.screen === "countdown" || this.screen === "playing")) {
        this.screen = "title";
        this.pipes = [];
        this.bird.targetSemitone = 4;
      }
      this.emitState();
    }
    createInitialBird() {
      const startSemi = 4;
      return {
        x: this.layout.birdX,
        y: semitoneToY(startSemi, this.layout),
        semitone: startSemi,
        targetSemitone: startSemi,
        velocityY: 0,
        wingPhase: 0,
        tilt: 0,
        singing: false
      };
    }
    initClouds() {
      this.clouds = [
        { x: this.layout.width * 0.14, yFrac: 0.18, scale: 1.05, speed: 14, opacity: 0.88, variant: 0 },
        { x: this.layout.width * 0.48, yFrac: 0.28, scale: 0.82, speed: 10, opacity: 0.78, variant: 1 },
        { x: this.layout.width * 0.82, yFrac: 0.15, scale: 1.18, speed: 16, opacity: 0.9, variant: 0 },
        { x: this.layout.width * 0.28, yFrac: 0.62, scale: 0.72, speed: 8, opacity: 0.58, variant: 1 },
        { x: this.layout.width * 0.74, yFrac: 0.72, scale: 0.92, speed: 12, opacity: 0.65, variant: 0 }
      ];
    }
    resize() {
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
    selectOctave(octaveId) {
      this.sound.unlock();
      this.octave = getOctaveById(octaveId);
      this.currentNoteLabel = midiToNoteName(this.octave.rootMidi);
      this.sound.playReferencePitch(this.octave.rootMidi, 0.32, 0.3);
      this.persistState();
      this.emitState();
    }
    toggleShowNoteRail() {
      this.sound.unlock();
      this.showNoteRail = !this.showNoteRail;
      this.sound.playUiTap();
      this.persistState();
      this.emitState();
      this.render();
    }
    toggleClickToDrag() {
      this.setClickToDrag(!this.clickToDrag, true);
    }
    setClickToDrag(enabled, playSound = false) {
      if (playSound) {
        this.sound.unlock();
        this.sound.playUiTap();
      }
      this.clickToDrag = Boolean(enabled);
      this.pointerDragging = false;
      this.activePointerId = null;
      if (!this.clickToDrag && !this.pitchDetector.isActive() && (this.screen === "countdown" || this.screen === "playing")) {
        this.screen = "title";
        this.pipes = [];
        this.bird.targetSemitone = 4;
      }
      this.persistState();
      this.emitState();
      this.render();
    }
    enableMic() {
      return this.pitchDetector.requestMic(
        () => this.sound.unlock(),
        () => this.handleMicStatusChange(),
        () => this.sound.suspend(),
        () => this.sound.resetContext()
      );
    }
    getPitchDetector() {
      return this.pitchDetector;
    }
    async retryMic() {
      await this.enableMic();
    }
    async startRun() {
      if (!this.canStartRun()) {
        this.emitState();
        return;
      }
      this.sound.unlock();
      if (!this.clickToDrag) {
        this.pitchDetector.resumeContext();
      }
      this.score = 0;
      this.pipes = [];
      this.pipeSpawnAccum = 0;
      this.lastPipeSemitone = 0;
      this.countdownTimer = 3;
      this.lastCountdownBeat = 3;
      this.screen = "countdown";
      this.pointerDragging = false;
      this.activePointerId = null;
      this.bird.semitone = 0;
      this.bird.targetSemitone = 0;
      this.bird.y = semitoneToY(0, this.layout);
      this.bird.tilt = 0;
      this.bird.singing = false;
      this.currentNoteLabel = midiToNoteName(this.octave.rootMidi);
      this.sound.playReferencePitch(this.octave.rootMidi, 0.5, 0.44);
      this.emitState();
    }
    goToTitle() {
      this.sound.unlock();
      this.sound.playUiTap();
      this.screen = "title";
      this.pipes = [];
      this.pointerDragging = false;
      this.activePointerId = null;
      this.bird.targetSemitone = 4;
      this.emitState();
    }
    setPitchSemitone(semitone) {
      const clamped = Math.max(0, Math.min(12, semitone));
      this.bird.targetSemitone = clamped;
      this.bird.singing = true;
      this.currentNoteLabel = midiToNoteName(this.octave.rootMidi + Math.round(clamped));
    }
    getPublicState() {
      const targetPipe = this.getNextTargetPipe();
      const countdownValue = this.screen === "countdown" ? Math.max(1, Math.ceil(this.countdownTimer)) : 0;
      return {
        screen: this.screen,
        score: this.score,
        highScore: this.highScore,
        lives: this.screen === "gameover" ? 0 : 1,
        octaveId: this.octave.id,
        countdownValue,
        currentNote: this.currentNoteLabel || midiToNoteName(this.octave.rootMidi + Math.round(this.bird.semitone)),
        targetNote: targetPipe ? midiToNoteName(this.octave.rootMidi + targetPipe.targetSemitone) : midiToNoteName(this.octave.rootMidi),
        micStatus: this.pitchDetector.getStatus(),
        micError: this.pitchDetector.getError(),
        micBlockReason: this.pitchDetector.getBlockReason(),
        micLevel: this.pitchDetector.getLevel(),
        showNoteRail: this.showNoteRail,
        clickToDrag: this.clickToDrag,
        player: {
          x: Math.round(this.bird.x),
          y: Math.round(this.bird.y),
          semitone: Math.round(this.bird.semitone * 100) / 100
        }
      };
    }
    sim(seconds) {
      const steps = Math.max(1, Math.round(seconds * 60));
      const dt = seconds / steps;
      for (let i = 0; i < steps; i++) {
        this.update(dt);
      }
      this.render();
    }
    pause() {
      this.paused = true;
    }
    resume() {
      this.paused = false;
      this.lastFrameMs = performance.now();
    }
    getNextTargetPipe() {
      for (const pipe of this.pipes) {
        if (!pipe.cleared) return pipe;
      }
      return null;
    }
    getPipeSpeed() {
      return Math.max(115, Math.min(185, this.layout.width * 0.22));
    }
    getPipeSpacing() {
      return Math.max(290, Math.min(440, this.layout.width * 0.62));
    }
    spawnPipe(xPos) {
      let targetSemi;
      if (this.pipes.length === 0 && this.score === 0) {
        const openers = [0, 2, 4, 5];
        targetSemi = openers[Math.floor(Math.random() * openers.length)];
      } else {
        const maxJump = this.score < 3 ? 6 : 10;
        const candidates = [];
        for (let s = 0; s <= 12; s++) {
          const diff = Math.abs(s - this.lastPipeSemitone);
          if (diff >= 1 && diff <= maxJump) {
            candidates.push(s);
          }
        }
        targetSemi = candidates.length > 0 ? candidates[Math.floor(Math.random() * candidates.length)] : Math.floor(Math.random() * 13);
      }
      this.lastPipeSemitone = targetSemi;
      this.pipes.push({
        id: this.nextPipeId++,
        x: xPos,
        width: this.layout.pipeWidth,
        targetSemitone: targetSemi,
        cleared: false
      });
    }
    update(dt) {
      this.time += dt;
      for (const cloud of this.clouds) {
        cloud.x -= cloud.speed * dt;
        if (cloud.x < -110) {
          cloud.x = this.layout.width + 110;
          cloud.yFrac = 0.1 + Math.random() * 0.72;
        }
      }
      if (this.screen === "title") {
        this.bird.wingPhase += dt * 7.5;
        this.bird.semitone = 5.5 + Math.sin(this.time * 2.1) * 0.45;
        this.bird.y = semitoneToY(this.bird.semitone, this.layout);
        this.bird.tilt = Math.cos(this.time * 2.1) * 0.08;
        return;
      }
      if (this.screen === "gameover") {
        return;
      }
      if (!this.clickToDrag) {
        const reading = this.pitchDetector.detect(this.octave, this.time);
        if (reading) {
          const clampedSemi = Math.max(0, Math.min(12, reading.semitone));
          this.bird.targetSemitone = clampedSemi;
          this.bird.singing = true;
          this.lastMicVoiceTime = this.time;
          this.currentNoteLabel = midiToNoteName(this.octave.rootMidi + Math.round(clampedSemi));
        } else if (this.time - this.lastMicVoiceTime > 0.25) {
          this.bird.singing = false;
        }
      }
      const prevY = this.bird.y;
      const lerpRate = 1 - Math.exp(-12.5 * dt);
      this.bird.semitone += (this.bird.targetSemitone - this.bird.semitone) * lerpRate;
      const idleBob = this.bird.singing ? 0 : Math.sin(this.time * 4.2) * 2.5;
      this.bird.y = semitoneToY(this.bird.semitone, this.layout) + idleBob;
      this.bird.velocityY = (this.bird.y - prevY) / Math.max(dt, 1e-3);
      this.bird.tilt = Math.max(-0.38, Math.min(0.38, this.bird.velocityY * 14e-4));
      this.bird.wingPhase += dt * (this.bird.singing ? 12.5 : 8.5);
      if (this.screen === "countdown") {
        this.countdownTimer -= dt;
        const beat = Math.ceil(this.countdownTimer);
        if (beat < this.lastCountdownBeat && beat >= 1) {
          this.lastCountdownBeat = beat;
          this.sound.playReferencePitch(this.octave.rootMidi, 0.5, 0.44);
          this.emitState();
        }
        if (this.countdownTimer <= 0) {
          this.screen = "playing";
          this.countdownTimer = 0;
          this.spawnPipe(this.layout.width + 60);
          this.pipeSpawnAccum = 0;
          this.emitState();
        }
        return;
      }
      const speed = this.getPipeSpeed();
      const spacing = this.getPipeSpacing();
      this.pipeSpawnAccum += speed * dt;
      if (this.pipeSpawnAccum >= spacing) {
        this.pipeSpawnAccum -= spacing;
        this.spawnPipe(this.layout.width + 40);
      }
      let stateChanged = false;
      const birdR = this.layout.birdHitRadius;
      for (const pipe of this.pipes) {
        pipe.x -= speed * dt;
        const gapCenterY = semitoneToY(pipe.targetSemitone, this.layout);
        const gapTop = gapCenterY - this.layout.gapHalfHeight;
        const gapBottom = gapCenterY + this.layout.gapHalfHeight;
        const horizOverlap = this.bird.x + birdR > pipe.x && this.bird.x - birdR < pipe.x + pipe.width;
        if (horizOverlap) {
          if (this.bird.y - birdR < gapTop || this.bird.y + birdR > gapBottom) {
            this.triggerGameOver();
            return;
          }
        }
        if (!pipe.cleared && this.bird.x - birdR > pipe.x + pipe.width) {
          pipe.cleared = true;
          this.score += 1;
          if (this.score > this.highScore) {
            this.highScore = this.score;
            this.persistState();
          }
          stateChanged = true;
        }
      }
      if (this.pipes.length > 0 && this.pipes[0].x + this.pipes[0].width < -40) {
        this.pipes.shift();
      }
      if (stateChanged) {
        this.emitState();
      }
    }
    triggerGameOver() {
      this.screen = "gameover";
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
    persistState() {
      void saveState("pitch_wing_save", {
        schemaVersion: 1,
        highScore: this.highScore,
        selectedOctaveId: this.octave.id,
        showNoteRail: this.showNoteRail,
        clickToDrag: this.clickToDrag
      });
    }
    render() {
      const countdownValue = this.screen === "countdown" ? Math.max(1, Math.ceil(this.countdownTimer)) : 0;
      const countdownFrac = this.screen === "countdown" ? 1 - (this.countdownTimer - Math.floor(this.countdownTimer)) : 0;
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
        time: this.time
      });
    }
    startLoop() {
      this.lastFrameMs = performance.now();
      const tick = (nowMs) => {
        this.rafId = requestAnimationFrame(tick);
        if (this.paused) return;
        const dt = Math.min(0.05, Math.max(1e-3, (nowMs - this.lastFrameMs) / 1e3));
        this.lastFrameMs = nowMs;
        this.update(dt);
        this.render();
      };
      this.rafId = requestAnimationFrame(tick);
    }
    applyPointerDragY(clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const localY = clientY - rect.top;
      const semi = yToSemitone(localY, this.layout);
      this.bird.targetSemitone = semi;
      this.bird.singing = true;
      this.currentNoteLabel = midiToNoteName(this.octave.rootMidi + Math.round(semi));
    }
    bindInputs() {
      window.addEventListener("keydown", (e) => {
        if (e.code === "Space" || e.code === "Enter") {
          if ((this.screen === "title" || this.screen === "gameover") && this.canStartRun()) {
            e.preventDefault();
            void this.startRun();
          }
        }
      });
      this.canvas.addEventListener("pointerdown", (e) => {
        if (!this.clickToDrag || this.paused) return;
        if (this.screen !== "countdown" && this.screen !== "playing") return;
        e.preventDefault();
        this.pointerDragging = true;
        this.activePointerId = e.pointerId;
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch {
        }
        this.applyPointerDragY(e.clientY);
      });
      this.canvas.addEventListener("pointermove", (e) => {
        if (!this.clickToDrag || !this.pointerDragging || this.paused) return;
        if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
        if (this.screen !== "countdown" && this.screen !== "playing") return;
        e.preventDefault();
        this.applyPointerDragY(e.clientY);
      });
      const endDrag = (e) => {
        if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
        this.pointerDragging = false;
        this.activePointerId = null;
        if (this.clickToDrag) {
          this.bird.singing = false;
        }
      };
      this.canvas.addEventListener("pointerup", endDrag);
      this.canvas.addEventListener("pointercancel", endDrag);
      window.addEventListener("resize", () => this.resize());
    }
    emitState() {
      this.callbacks.onStateChange(this.getPublicState());
    }
    registerWindowHandle() {
      const self = this;
      window.game = {
        get state() {
          return self.getPublicState();
        },
        sim(seconds) {
          self.sim(seconds);
        },
        setPitchSemitone(semitone) {
          self.setPitchSemitone(semitone);
        },
        setClickToDrag(enabled) {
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
        }
      };
    }
    dispose() {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.unsubscribeAutoSave?.();
      this.pitchDetector.dispose();
      this.sound.dispose();
    }
  };

  // src/pitchTester.ts
  var TEST_RANGE = {
    id: "test",
    label: "C2\u2013C6",
    rootMidi: 36,
    topMidi: 84,
    voiceHint: "Test"
  };
  var TRACE_SECONDS = 6;
  var CLARITY_HIGH = 0.9;
  var SUSTAIN_SEC = 0.05;
  var MIN_OPACITY = 0.2;
  var MARGIN_PX = 34;
  var BIRD_LERP_RATE = 12.5;
  var BIRD_SINGING_HOLD_SEC = 0.25;
  var BIRD_MIN_DT = 1e-3;
  var BIRD_MAX_DT = 0.05;
  var TRACE_LOW = 48;
  var TRACE_HIGH = 81;
  var PitchTester = class {
    constructor(detector, els) {
      this.detector = detector;
      this.els = els;
      for (const [el, cls] of [
        [this.letterEl, "pt-slot pt-slot-letter"],
        [this.accidentalEl, "pt-slot pt-slot-acc"],
        [this.octaveEl, "pt-slot pt-slot-oct"]
      ]) {
        el.className = cls;
        els.noteEl.appendChild(el);
      }
    }
    raf = 0;
    samples = [];
    highSince = null;
    lastFrameT = 0;
    bird = {
      midi: null,
      target: 0,
      singing: false,
      lastVoiceT: -10
    };
    // Note name is split into fixed-width slots (letter, accidental, octave) so the layout never shifts.
    letterEl = document.createElement("span");
    accidentalEl = document.createElement("span");
    octaveEl = document.createElement("span");
    setNote(midi) {
      const m = midi === null ? null : /^([A-G])(#?)(-?\d+)$/.exec(midiToNoteName(midi));
      this.letterEl.textContent = m ? m[1] : "\u2013";
      this.accidentalEl.textContent = m ? m[2] : "";
      this.octaveEl.textContent = m ? m[3] : "";
    }
    // Fixed-width "1046.5 Hz" (right-aligned in a monospace font) so digits don't jump around.
    setHz(hz) {
      this.els.hzEl.textContent = `${(hz === null ? "\u2013" : hz.toFixed(1)).padStart(6)} Hz`;
    }
    isRunning() {
      return this.raf !== 0;
    }
    start() {
      if (this.raf) return;
      this.samples = [];
      this.highSince = null;
      this.lastFrameT = performance.now() / 1e3;
      this.bird = { midi: null, target: 0, singing: false, lastVoiceT: -10 };
      const tick = () => {
        this.raf = requestAnimationFrame(tick);
        this.frame(performance.now() / 1e3);
      };
      this.raf = requestAnimationFrame(tick);
    }
    stop() {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.samples = [];
      this.highSince = null;
      this.showIdle();
      this.drawTrace(0);
    }
    showIdle() {
      this.setNote(null);
      this.setHz(null);
      this.els.levelFill.style.width = "0%";
      this.els.clarityFill.style.width = "0%";
      this.els.tuneNeedle.style.left = "50%";
    }
    stepBird(reading, now) {
      const dt = Math.min(BIRD_MAX_DT, Math.max(BIRD_MIN_DT, now - this.lastFrameT));
      this.lastFrameT = now;
      const b = this.bird;
      if (reading) {
        b.target = reading.midi;
        if (b.midi === null) b.midi = reading.midi;
        b.singing = true;
        b.lastVoiceT = now;
      } else if (now - b.lastVoiceT > BIRD_SINGING_HOLD_SEC) {
        b.singing = false;
      }
      if (b.midi !== null) b.midi += (b.target - b.midi) * (1 - Math.exp(-BIRD_LERP_RATE * dt));
    }
    frame(now) {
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
        this.els.clarityFill.style.width = "0%";
        this.els.tuneNeedle.style.left = "50%";
      }
      this.drawTrace(now);
    }
    drawTrace(now) {
      const canvas = this.els.canvas;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      const y = (midi) => h - (midi - (TRACE_LOW - 0.5)) / (TRACE_HIGH - TRACE_LOW + 1) * h;
      ctx.font = `bold ${Math.round(12 * dpr)}px system-ui, sans-serif`;
      ctx.textBaseline = "bottom";
      for (let m = TRACE_LOW; m <= TRACE_HIGH; m++) {
        const isC = m % 12 === 0;
        ctx.strokeStyle = isC ? "#7DD3FC" : "#E0F2FE";
        ctx.lineWidth = (isC ? 2 : 1) * dpr;
        ctx.beginPath();
        ctx.moveTo(0, y(m));
        ctx.lineTo(w, y(m));
        ctx.stroke();
        if (isC) {
          ctx.fillStyle = "#0369A1";
          ctx.fillText(midiToNoteName(m), 6 * dpr, y(m) - 3 * dpr);
        }
      }
      const plotRight = w - MARGIN_PX * dpr;
      const xOf = (t) => plotRight - (now - t) / TRACE_SECONDS * plotRight;
      const clampY = (v) => Math.max(0, Math.min(h, v));
      ctx.lineWidth = 2.5 * dpr;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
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
      if (this.raf !== 0 && this.bird.midi !== null) {
        const birdMidi = this.bird.midi;
        const cx = plotRight + MARGIN_PX * dpr / 2;
        const cy = clampY(y(birdMidi));
        ctx.beginPath();
        ctx.arc(cx, cy, 7 * dpr, 0, Math.PI * 2);
        if (this.bird.singing) {
          ctx.fillStyle = "#F97316";
          ctx.fill();
        } else {
          ctx.lineWidth = 2.5 * dpr;
          ctx.strokeStyle = "#F97316";
          ctx.stroke();
        }
      }
    }
  };

  // src/main.ts
  function byId(id) {
    const el = document.getElementById(id);
    if (!el) {
      throw new Error(`Missing required DOM element #${id}`);
    }
    return el;
  }
  function formatMicStatus(status, micError, reason) {
    switch (status) {
      case "active":
        return {
          hudText: "Mic: Listening",
          titleText: "Mic: Active \u2014 ready to sing!",
          helpText: "",
          tone: "active"
        };
      case "requesting":
        return {
          hudText: "Mic: Waiting for permission...",
          titleText: "Mic: Waiting for permission...",
          helpText: "",
          tone: "pending"
        };
      case "denied":
      case "unavailable": {
        switch (reason) {
          case "opaque_origin":
            return {
              hudText: "Mic: Blocked by frame",
              titleText: "Mic: Blocked by sandboxed frame",
              helpText: "Chrome blocks microphone access inside a sandboxed/opaque frame even when mic is allowed in browser settings. Open on a standalone HTTPS or localhost page to sing, or use Debug \u2192 Click to Drag in Settings.",
              tone: "warn"
            };
          case "insecure_context":
            return {
              hudText: "Mic: HTTPS required",
              titleText: "Mic: HTTPS required",
              helpText: "Your browser requires a secure HTTPS (or localhost) page for microphone access. Open over HTTPS to sing, or use Debug \u2192 Click to Drag in Settings.",
              tone: "warn"
            };
          case "permissions_policy":
            return {
              hudText: "Mic: Blocked by frame",
              titleText: "Mic: Blocked by host frame policy",
              helpText: "The embedding page does not allow microphone access in this frame. Open the game standalone to sing, or use Debug \u2192 Click to Drag in Settings.",
              tone: "warn"
            };
          case "audio_session":
            return {
              hudText: "Mic: Audio session blocked",
              titleText: "Mic: Blocked by mobile audio session",
              helpText: "This mobile browser or app audio session blocks microphone capture inside this view. Open directly in Safari/Chrome to sing, or use Debug \u2192 Click to Drag in Settings.",
              tone: "warn"
            };
          case "permission_denied":
            return {
              hudText: "Mic: Permission blocked",
              titleText: "Mic: Permission blocked \u2014 tap to retry",
              helpText: "Allow microphone access in your browser site settings and tap above to retry, or use Debug \u2192 Click to Drag in Settings.",
              tone: "warn"
            };
          case "not_found":
            return {
              hudText: "Mic: Not found",
              titleText: "Mic: No microphone found \u2014 tap to retry",
              helpText: "Connect a microphone and tap above to retry, or use Debug \u2192 Click to Drag in Settings.",
              tone: "warn"
            };
          case "busy":
            return {
              hudText: "Mic: Busy",
              titleText: "Mic: Busy in another app \u2014 tap to retry",
              helpText: "Close other apps using your microphone and tap above to retry, or use Debug \u2192 Click to Drag in Settings.",
              tone: "warn"
            };
          default: {
            const detail = micError ? ` (${micError})` : "";
            return {
              hudText: `Mic: Unavailable${detail}`,
              titleText: `Mic: Unavailable${detail} \u2014 tap to retry`,
              helpText: "Microphone capture is unavailable in this browser context. You can still play using Debug \u2192 Click to Drag in Settings.",
              tone: "warn"
            };
          }
        }
      }
      default: {
        const detail = micError ? ` (${micError})` : "";
        return {
          hudText: "Mic: Off",
          titleText: detail ? `Mic: Off${detail} \u2014 tap to enable` : "Tap to Enable Microphone",
          helpText: "",
          tone: detail ? "warn" : "idle"
        };
      }
    }
  }
  async function bootstrap() {
    ensurePlayAndRecordAudioSession();
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready.catch(() => {
      });
    }
    const canvas = byId("game-canvas");
    const titleOverlay = byId("title-overlay");
    const gameoverOverlay = byId("gameover-overlay");
    const settingsOverlay = byId("settings-overlay");
    const hudBar = byId("hud-bar");
    const octaveGrid = byId("octave-grid");
    const titleMicBtn = byId("title-mic-btn");
    const titleMicText = byId("title-mic-text");
    const micHelpBox = byId("mic-help-box");
    const micHelpText = byId("mic-help-text");
    const micHelpDragBtn = byId("mic-help-drag-btn");
    const micHelpSettingsBtn = byId("mic-help-settings-btn");
    const titleSettingsBtn = byId("title-settings-btn");
    const hudSettingsBtn = byId("hud-settings-btn");
    const toggleNoteRailBtn = byId("toggle-note-rail-btn");
    const toggleClickDragBtn = byId("toggle-click-drag-btn");
    const settingsCloseBtn = byId("settings-close-btn");
    const startBtn = byId("start-btn");
    const restartBtn = byId("restart-btn");
    const changeOctaveBtn = byId("change-octave-btn");
    const micBadge = byId("mic-badge");
    const micBadgeText = byId("mic-badge-text");
    const titleBest = byId("title-best");
    const finalScoreEl = byId("final-score");
    const bestScoreEl = byId("best-score");
    const gameoverOctaveEl = byId("gameover-octave");
    const ptToggleBtn = byId("pt-toggle-btn");
    const ptBackBtn = byId("pt-back-btn");
    const openPitchTestBtn = byId("open-pitch-test-btn");
    const pitchTestOverlay = byId("pitchtest-overlay");
    const octaveButtons = /* @__PURE__ */ new Map();
    let settingsOpen = false;
    let pitchTestOpen = false;
    let pausedForSettings = false;
    for (const oct of OCTAVE_RANGES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "octave-pill";
      btn.dataset.octaveId = oct.id;
      btn.innerHTML = `<span class="octave-notes">${oct.label}</span><span class="octave-hint">${oct.voiceHint}</span>`;
      octaveGrid.appendChild(btn);
      octaveButtons.set(oct.id, btn);
    }
    const updateUi = (state) => {
      titleOverlay.classList.toggle("hidden", state.screen !== "title" || settingsOpen);
      gameoverOverlay.classList.toggle("hidden", state.screen !== "gameover" || settingsOpen);
      settingsOverlay.classList.toggle("hidden", !settingsOpen || pitchTestOpen);
      pitchTestOverlay.classList.toggle("hidden", !settingsOpen || !pitchTestOpen);
      hudBar.classList.toggle("hidden", state.screen === "title");
      for (const [id, btn] of octaveButtons) {
        const active = id === state.octaveId;
        btn.classList.toggle("selected", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
      }
      if (state.highScore > 0) {
        titleBest.textContent = `Best Score: ${state.highScore}`;
        titleBest.classList.remove("hidden");
      } else {
        titleBest.classList.add("hidden");
      }
      finalScoreEl.textContent = String(state.score);
      bestScoreEl.textContent = String(state.highScore);
      gameoverOctaveEl.textContent = state.octaveId.replace("-", "\u2013");
      toggleNoteRailBtn.textContent = state.showNoteRail ? "ON" : "OFF";
      toggleNoteRailBtn.setAttribute("aria-pressed", state.showNoteRail ? "true" : "false");
      toggleClickDragBtn.textContent = state.clickToDrag ? "ON" : "OFF";
      toggleClickDragBtn.setAttribute("aria-pressed", state.clickToDrag ? "true" : "false");
      const micReady = state.micStatus === "active";
      const canStart = state.clickToDrag || micReady;
      if (state.clickToDrag) {
        titleMicText.textContent = "Debug: Click to Drag (Mic Overridden)";
        titleMicBtn.dataset.tone = "active";
        micBadgeText.textContent = "Debug: Click to Drag";
        micBadge.dataset.tone = "active";
        micHelpBox.classList.add("hidden");
      } else {
        const info = formatMicStatus(state.micStatus, state.micError, state.micBlockReason);
        titleMicText.textContent = info.titleText;
        titleMicBtn.dataset.tone = info.tone;
        micBadgeText.textContent = info.hudText;
        micBadge.dataset.tone = info.tone;
        if (info.helpText) {
          micHelpText.textContent = info.helpText;
          micHelpBox.classList.remove("hidden");
        } else {
          micHelpBox.classList.add("hidden");
        }
      }
      startBtn.disabled = !canStart;
      startBtn.textContent = "START";
      restartBtn.disabled = !canStart;
    };
    const game = new PitchWingGame(canvas, { onStateChange: updateUi });
    const pitchTester = new PitchTester(game.getPitchDetector(), {
      noteEl: byId("pt-note"),
      hzEl: byId("pt-hz"),
      levelFill: byId("pt-level"),
      clarityFill: byId("pt-clarity"),
      tuneNeedle: byId("pt-needle"),
      canvas: byId("pt-canvas")
    });
    const setTestButton = (running, label) => {
      ptToggleBtn.textContent = label ?? (running ? "STOP TEST" : "START TEST");
      ptToggleBtn.setAttribute("aria-pressed", running ? "true" : "false");
    };
    const stopPitchTest = () => {
      pitchTester.stop();
      setTestButton(false);
    };
    openPitchTestBtn.addEventListener("click", () => {
      pitchTestOpen = true;
      updateUi(game.getPublicState());
    });
    ptBackBtn.addEventListener("click", () => {
      pitchTestOpen = false;
      stopPitchTest();
      updateUi(game.getPublicState());
    });
    ptToggleBtn.addEventListener("click", () => {
      if (pitchTester.isRunning()) {
        stopPitchTest();
        return;
      }
      pitchTester.showIdle();
      setTestButton(false, "REQUESTING MIC\u2026");
      void game.enableMic().then((status) => {
        if (status === "active") {
          pitchTester.start();
          setTestButton(true);
        } else {
          const st = game.getPublicState();
          setTestButton(false, `MIC UNAVAILABLE (${st.micError || status}) \u2013 RETRY`);
        }
      });
    });
    const openSettings = () => {
      settingsOpen = true;
      const st = game.getPublicState();
      if (st.screen === "countdown" || st.screen === "playing") {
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
      btn.addEventListener("click", () => game.selectOctave(id));
    }
    titleMicBtn.addEventListener("click", () => {
      if (game.getPublicState().clickToDrag) return;
      void game.enableMic();
    });
    micHelpDragBtn.addEventListener("click", () => {
      game.setClickToDrag(true, true);
    });
    micHelpSettingsBtn.addEventListener("click", openSettings);
    titleSettingsBtn.addEventListener("click", openSettings);
    hudSettingsBtn.addEventListener("click", openSettings);
    settingsCloseBtn.addEventListener("click", closeSettings);
    toggleNoteRailBtn.addEventListener("click", () => {
      game.toggleShowNoteRail();
    });
    toggleClickDragBtn.addEventListener("click", () => {
      game.toggleClickToDrag();
    });
    window.addEventListener("keydown", (e) => {
      if (e.code === "Escape" && settingsOpen) {
        e.preventDefault();
        if (pitchTestOpen) {
          ptBackBtn.click();
          return;
        }
        closeSettings();
      }
    });
    startBtn.addEventListener("click", () => {
      if (startBtn.disabled) return;
      settingsOpen = false;
      pausedForSettings = false;
      void game.startRun();
    });
    restartBtn.addEventListener("click", () => {
      if (restartBtn.disabled) return;
      settingsOpen = false;
      pausedForSettings = false;
      void game.startRun();
    });
    changeOctaveBtn.addEventListener("click", () => {
      settingsOpen = false;
      pausedForSettings = false;
      game.goToTitle();
    });
    micBadge.addEventListener("click", () => {
      if (game.getPublicState().clickToDrag) return;
      void game.retryMic();
    });
    await game.init();
  }
  void bootstrap();
})();
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vc3JjL3BsYXRmb3JtLmpzIiwgIi4uL3NyYy90eXBlcy50cyIsICIuLi9zcmMvc291bmQudHMiLCAiLi4vc3JjL3BpdGNoRGV0ZWN0b3IudHMiLCAiLi4vc3JjL3JlbmRlcmVyLnRzIiwgIi4uL3NyYy9nYW1lLnRzIiwgIi4uL3NyYy9waXRjaFRlc3Rlci50cyIsICIuLi9zcmMvbWFpbi50cyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsidmFyIEhPU1RfU1RPUkFHRV9USU1FT1VUX01TID0gMmUzO1xudmFyIHRpbWVkT3V0U3RvcmFnZXMgPSAvKiBAX19QVVJFX18gKi8gbmV3IFdlYWtTZXQoKTtcbmZ1bmN0aW9uIGdldFBpbGxvd2ZvcnQoKSB7XG4gIHJldHVybiBnbG9iYWxUaGlzLnBpbGxvd2ZvcnQ7XG59XG5mdW5jdGlvbiBjYWxsSG9zdFN0b3JhZ2Uoc3RvcmFnZSwgZm4pIHtcbiAgaWYgKHRpbWVkT3V0U3RvcmFnZXMuaGFzKHN0b3JhZ2UpKSB7XG4gICAgcmV0dXJuIFByb21pc2UucmVqZWN0KG5ldyBFcnJvcihcIkhvc3Qgc3RvcmFnZSB0aW1lZCBvdXRcIikpO1xuICB9XG4gIHJldHVybiBuZXcgUHJvbWlzZSgocmVzb2x2ZSwgcmVqZWN0KSA9PiB7XG4gICAgbGV0IHNldHRsZWQgPSBmYWxzZTtcbiAgICBjb25zdCB0aW1lciA9IHNldFRpbWVvdXQoKCkgPT4ge1xuICAgICAgaWYgKHNldHRsZWQpIHJldHVybjtcbiAgICAgIHNldHRsZWQgPSB0cnVlO1xuICAgICAgdGltZWRPdXRTdG9yYWdlcy5hZGQoc3RvcmFnZSk7XG4gICAgICBjb25zb2xlLndhcm4oXG4gICAgICAgIFwiW3dlYi1raXRdIGhvc3Qgc3RvcmFnZSB0aW1lZCBvdXQ7IGZhbGxpbmcgYmFjayB0byBsb2NhbFN0b3JhZ2UgZm9yIHRoaXMgc2Vzc2lvbi5cIlxuICAgICAgKTtcbiAgICAgIHJlamVjdChuZXcgRXJyb3IoXCJIb3N0IHN0b3JhZ2UgdGltZWQgb3V0XCIpKTtcbiAgICB9LCBIT1NUX1NUT1JBR0VfVElNRU9VVF9NUyk7XG4gICAgUHJvbWlzZS5yZXNvbHZlKCkudGhlbihmbikudGhlbihcbiAgICAgICh2YWx1ZSkgPT4ge1xuICAgICAgICBjbGVhclRpbWVvdXQodGltZXIpO1xuICAgICAgICBpZiAoIXNldHRsZWQpIHtcbiAgICAgICAgICBzZXR0bGVkID0gdHJ1ZTtcbiAgICAgICAgICByZXNvbHZlKHZhbHVlKTtcbiAgICAgICAgfVxuICAgICAgfSxcbiAgICAgIChlcnIpID0+IHtcbiAgICAgICAgY2xlYXJUaW1lb3V0KHRpbWVyKTtcbiAgICAgICAgaWYgKCFzZXR0bGVkKSB7XG4gICAgICAgICAgc2V0dGxlZCA9IHRydWU7XG4gICAgICAgICAgcmVqZWN0KGVycik7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICApO1xuICB9KTtcbn1cbmZ1bmN0aW9uIHJlYWRMb2NhbFN0b3JhZ2Uoa2V5LCBkZWZhdWx0VmFsdWUpIHtcbiAgdHJ5IHtcbiAgICBjb25zdCByYXcgPSBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8uZ2V0SXRlbShrZXkpO1xuICAgIGlmIChyYXcgPT09IG51bGwgfHwgcmF3ID09PSB1bmRlZmluZWQpIHJldHVybiBkZWZhdWx0VmFsdWU7XG4gICAgcmV0dXJuIEpTT04ucGFyc2UocmF3KTtcbiAgfSBjYXRjaCB7XG4gICAgcmV0dXJuIGRlZmF1bHRWYWx1ZTtcbiAgfVxufVxuZnVuY3Rpb24gd3JpdGVMb2NhbFN0b3JhZ2Uoa2V5LCB2YWx1ZSkge1xuICB0cnkge1xuICAgIGlmICh2YWx1ZSA9PT0gdW5kZWZpbmVkKSB7XG4gICAgICBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8ucmVtb3ZlSXRlbShrZXkpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCBzZXJpYWxpemVkID0gSlNPTi5zdHJpbmdpZnkodmFsdWUpO1xuICAgIGlmIChzZXJpYWxpemVkICE9PSB1bmRlZmluZWQpIHtcbiAgICAgIGdsb2JhbFRoaXMubG9jYWxTdG9yYWdlPy5zZXRJdGVtKGtleSwgc2VyaWFsaXplZCk7XG4gICAgfVxuICB9IGNhdGNoIHtcbiAgfVxufVxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIGxvYWRTdGF0ZShrZXksIGRlZmF1bHRWYWx1ZSkge1xuICBjb25zdCBzdG9yYWdlID0gZ2V0UGlsbG93Zm9ydCgpPy5zdG9yYWdlO1xuICBpZiAoc3RvcmFnZT8uZ2V0KSB7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHZhbHVlID0gYXdhaXQgY2FsbEhvc3RTdG9yYWdlKFxuICAgICAgICBzdG9yYWdlLFxuICAgICAgICAoKSA9PiBzdG9yYWdlLmdldChrZXksIGRlZmF1bHRWYWx1ZSlcbiAgICAgICk7XG4gICAgICByZXR1cm4gdmFsdWUgPT09IG51bGwgfHwgdmFsdWUgPT09IHVuZGVmaW5lZCA/IGRlZmF1bHRWYWx1ZSA6IHZhbHVlO1xuICAgIH0gY2F0Y2gge1xuICAgIH1cbiAgfVxuICByZXR1cm4gcmVhZExvY2FsU3RvcmFnZShrZXksIGRlZmF1bHRWYWx1ZSk7XG59XG5leHBvcnQgYXN5bmMgZnVuY3Rpb24gc2F2ZVN0YXRlKGtleSwgdmFsdWUpIHtcbiAgY29uc3Qgc3RvcmFnZSA9IGdldFBpbGxvd2ZvcnQoKT8uc3RvcmFnZTtcbiAgaWYgKHN0b3JhZ2U/LnNldCkge1xuICAgIHRyeSB7XG4gICAgICByZXR1cm4gYXdhaXQgY2FsbEhvc3RTdG9yYWdlKHN0b3JhZ2UsICgpID0+IHN0b3JhZ2Uuc2V0KGtleSwgdmFsdWUpKTtcbiAgICB9IGNhdGNoIHtcbiAgICB9XG4gIH1cbiAgd3JpdGVMb2NhbFN0b3JhZ2Uoa2V5LCB2YWx1ZSk7XG4gIHJldHVybiB2YWx1ZTtcbn1cbmZ1bmN0aW9uIG1pcnJvckF1dG9TYXZlVG9Mb2NhbFN0b3JhZ2UoZGF0YSwgb3B0aW9ucykge1xuICBpZiAoZGF0YSA9PT0gdW5kZWZpbmVkIHx8IGRhdGEgPT09IG51bGwpIHJldHVybjtcbiAgaWYgKG9wdGlvbnMua2V5KSB7XG4gICAgd3JpdGVMb2NhbFN0b3JhZ2Uob3B0aW9ucy5rZXksIGRhdGEpO1xuICB9IGVsc2UgaWYgKHR5cGVvZiBkYXRhID09PSBcIm9iamVjdFwiICYmICFBcnJheS5pc0FycmF5KGRhdGEpKSB7XG4gICAgZm9yIChjb25zdCBbaywgdl0gb2YgT2JqZWN0LmVudHJpZXMoZGF0YSkpIHtcbiAgICAgIGlmICh2ICE9PSB1bmRlZmluZWQpIHdyaXRlTG9jYWxTdG9yYWdlKGssIHYpO1xuICAgIH1cbiAgfVxufVxuYXN5bmMgZnVuY3Rpb24gcGVyc2lzdEF1dG9TYXZlUmVzdWx0KGRhdGEsIG9wdGlvbnMpIHtcbiAgaWYgKGRhdGEgPT09IHVuZGVmaW5lZCB8fCBkYXRhID09PSBudWxsKSByZXR1cm47XG4gIGlmIChvcHRpb25zLmtleSkge1xuICAgIGF3YWl0IHNhdmVTdGF0ZShvcHRpb25zLmtleSwgZGF0YSk7XG4gIH0gZWxzZSBpZiAodHlwZW9mIGRhdGEgPT09IFwib2JqZWN0XCIgJiYgIUFycmF5LmlzQXJyYXkoZGF0YSkpIHtcbiAgICBhd2FpdCBQcm9taXNlLmFsbChcbiAgICAgIE9iamVjdC5lbnRyaWVzKGRhdGEpLmZpbHRlcigoWywgdl0pID0+IHYgIT09IHVuZGVmaW5lZCkubWFwKChbaywgdl0pID0+IHNhdmVTdGF0ZShrLCB2KSlcbiAgICApO1xuICB9XG59XG5leHBvcnQgZnVuY3Rpb24gcmVnaXN0ZXJBdXRvU2F2ZShjYWxsYmFjaywgb3B0aW9ucyA9IHt9KSB7XG4gIGNvbnN0IHN0b3JhZ2UgPSBnZXRQaWxsb3dmb3J0KCk/LnN0b3JhZ2U7XG4gIGlmIChzdG9yYWdlPy5vbkF1dG9TYXZlICYmICF0aW1lZE91dFN0b3JhZ2VzLmhhcyhzdG9yYWdlKSkge1xuICAgIHJldHVybiBzdG9yYWdlLm9uQXV0b1NhdmUoYXN5bmMgKHJlYXNvbikgPT4ge1xuICAgICAgY29uc3QgZGF0YSA9IGF3YWl0IGNhbGxiYWNrKHJlYXNvbik7XG4gICAgICBpZiAodGltZWRPdXRTdG9yYWdlcy5oYXMoc3RvcmFnZSkpIHtcbiAgICAgICAgYXdhaXQgcGVyc2lzdEF1dG9TYXZlUmVzdWx0KGRhdGEsIG9wdGlvbnMpO1xuICAgICAgICByZXR1cm4gdW5kZWZpbmVkO1xuICAgICAgfVxuICAgICAgbWlycm9yQXV0b1NhdmVUb0xvY2FsU3RvcmFnZShkYXRhLCBvcHRpb25zKTtcbiAgICAgIHJldHVybiBkYXRhO1xuICAgIH0sIG9wdGlvbnMpO1xuICB9XG4gIGxldCBkaXNwb3NlZCA9IGZhbHNlO1xuICBjb25zdCBydW4gPSBhc3luYyAocmVhc29uKSA9PiB7XG4gICAgaWYgKGRpc3Bvc2VkKSByZXR1cm47XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IGRhdGEgPSBhd2FpdCBjYWxsYmFjayhyZWFzb24pO1xuICAgICAgYXdhaXQgcGVyc2lzdEF1dG9TYXZlUmVzdWx0KGRhdGEsIG9wdGlvbnMpO1xuICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICBjb25zb2xlLmVycm9yKFwiW3dlYi1raXRdIGF1dG8tc2F2ZTpcIiwgZXJyb3IpO1xuICAgIH1cbiAgfTtcbiAgY29uc3QgYWJvcnQgPSBuZXcgQWJvcnRDb250cm9sbGVyKCk7XG4gIGNvbnN0IGxpc3RlbmVyT3B0cyA9IHsgc2lnbmFsOiBhYm9ydC5zaWduYWwgfTtcbiAgY29uc3QgZG9jID0gZ2xvYmFsVGhpcy5kb2N1bWVudDtcbiAgY29uc3Qgd2luID0gZ2xvYmFsVGhpcy53aW5kb3c7XG4gIGRvYz8uYWRkRXZlbnRMaXN0ZW5lcihcbiAgICBcInZpc2liaWxpdHljaGFuZ2VcIixcbiAgICAoKSA9PiB7XG4gICAgICBpZiAoZG9jPy52aXNpYmlsaXR5U3RhdGUgPT09IFwiaGlkZGVuXCIpIHZvaWQgcnVuKFwidmlzaWJpbGl0eWNoYW5nZVwiKTtcbiAgICB9LFxuICAgIGxpc3RlbmVyT3B0c1xuICApO1xuICB3aW4/LmFkZEV2ZW50TGlzdGVuZXIoXCJwYWdlaGlkZVwiLCAoKSA9PiB2b2lkIHJ1bihcInBhZ2VoaWRlXCIpLCBsaXN0ZW5lck9wdHMpO1xuICBjb25zdCByYXdJbnRlcnZhbCA9IG9wdGlvbnMuaW50ZXJ2YWxNcyA/PyAxZTQ7XG4gIGxldCB0aW1lciA9IG51bGw7XG4gIGlmIChOdW1iZXIuaXNGaW5pdGUocmF3SW50ZXJ2YWwpICYmIHJhd0ludGVydmFsID4gMCkge1xuICAgIGNvbnN0IGNsYW1wZWRNcyA9IE1hdGgubWF4KDFlMywgcmF3SW50ZXJ2YWwpO1xuICAgIHRpbWVyID0gc2V0SW50ZXJ2YWwoKCkgPT4gdm9pZCBydW4oXCJpbnRlcnZhbFwiKSwgY2xhbXBlZE1zKTtcbiAgfVxuICByZXR1cm4gKCkgPT4ge1xuICAgIGRpc3Bvc2VkID0gdHJ1ZTtcbiAgICBhYm9ydC5hYm9ydCgpO1xuICAgIGlmICh0aW1lciAhPT0gbnVsbCkgY2xlYXJJbnRlcnZhbCh0aW1lcik7XG4gIH07XG59XG4iLCAiZXhwb3J0IHR5cGUgR2FtZVNjcmVlbiA9ICd0aXRsZScgfCAnY291bnRkb3duJyB8ICdwbGF5aW5nJyB8ICdnYW1lb3Zlcic7XG5cbmV4cG9ydCB0eXBlIE1pY1N0YXR1cyA9ICdpZGxlJyB8ICdyZXF1ZXN0aW5nJyB8ICdhY3RpdmUnIHwgJ2RlbmllZCcgfCAndW5hdmFpbGFibGUnO1xuXG5leHBvcnQgdHlwZSBNaWNCbG9ja1JlYXNvbiA9XG4gIHwgJ25vbmUnXG4gIHwgJ29wYXF1ZV9vcmlnaW4nXG4gIHwgJ2luc2VjdXJlX2NvbnRleHQnXG4gIHwgJ3Blcm1pc3Npb25zX3BvbGljeSdcbiAgfCAnYXVkaW9fc2Vzc2lvbidcbiAgfCAncGVybWlzc2lvbl9kZW5pZWQnXG4gIHwgJ25vdF9mb3VuZCdcbiAgfCAnYnVzeSdcbiAgfCAndW5zdXBwb3J0ZWQnXG4gIHwgJ290aGVyJztcblxuZXhwb3J0IGludGVyZmFjZSBPY3RhdmVSYW5nZSB7XG4gIGlkOiBzdHJpbmc7XG4gIGxhYmVsOiBzdHJpbmc7XG4gIHJvb3RNaWRpOiBudW1iZXI7IC8vIEJvdHRvbSBub3RlIE1JREkgbnVtYmVyIChlLmcuIEM0ID0gNjApXG4gIHRvcE1pZGk6IG51bWJlcjsgIC8vIFRvcCBub3RlIE1JREkgbnVtYmVyIChyb290TWlkaSArIDEyKVxuICB2b2ljZUhpbnQ6IHN0cmluZztcbn1cblxuZXhwb3J0IGNvbnN0IE9DVEFWRV9SQU5HRVM6IE9jdGF2ZVJhbmdlW10gPSBbXG4gIHsgaWQ6ICdDMy1DNCcsIGxhYmVsOiAnQzNcdTIwMTNDNCcsIHJvb3RNaWRpOiA0OCwgdG9wTWlkaTogNjAsIHZvaWNlSGludDogJ0xvdycgfSxcbiAgeyBpZDogJ0YzLUY0JywgbGFiZWw6ICdGM1x1MjAxM0Y0Jywgcm9vdE1pZGk6IDUzLCB0b3BNaWRpOiA2NSwgdm9pY2VIaW50OiAnQmFyaXRvbmUnIH0sXG4gIHsgaWQ6ICdBMy1BNCcsIGxhYmVsOiAnQTNcdTIwMTNBNCcsIHJvb3RNaWRpOiA1NywgdG9wTWlkaTogNjksIHZvaWNlSGludDogJ0FsdG8nIH0sXG4gIHsgaWQ6ICdDNC1DNScsIGxhYmVsOiAnQzRcdTIwMTNDNScsIHJvb3RNaWRpOiA2MCwgdG9wTWlkaTogNzIsIHZvaWNlSGludDogJ01pZGRsZScgfSxcbiAgeyBpZDogJ0Y0LUY1JywgbGFiZWw6ICdGNFx1MjAxM0Y1Jywgcm9vdE1pZGk6IDY1LCB0b3BNaWRpOiA3Nywgdm9pY2VIaW50OiAnTWV6em8nIH0sXG4gIHsgaWQ6ICdBNC1BNScsIGxhYmVsOiAnQTRcdTIwMTNBNScsIHJvb3RNaWRpOiA2OSwgdG9wTWlkaTogODEsIHZvaWNlSGludDogJ0hpZ2gnIH0sXG5dO1xuXG5leHBvcnQgY29uc3QgREVGQVVMVF9PQ1RBVkVfSUQgPSAnQzQtQzUnO1xuXG5jb25zdCBOT1RFX05BTUVTID0gWydDJywgJ0MjJywgJ0QnLCAnRCMnLCAnRScsICdGJywgJ0YjJywgJ0cnLCAnRyMnLCAnQScsICdBIycsICdCJ10gYXMgY29uc3Q7XG5cbmV4cG9ydCBmdW5jdGlvbiBtaWRpVG9GcmVxKG1pZGk6IG51bWJlcik6IG51bWJlciB7XG4gIHJldHVybiA0NDAgKiBNYXRoLnBvdygyLCAobWlkaSAtIDY5KSAvIDEyKTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGZyZXFUb01pZGkoZnJlcTogbnVtYmVyKTogbnVtYmVyIHtcbiAgcmV0dXJuIDY5ICsgMTIgKiBNYXRoLmxvZzIoZnJlcSAvIDQ0MCk7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBtaWRpVG9Ob3RlTmFtZShtaWRpOiBudW1iZXIpOiBzdHJpbmcge1xuICBjb25zdCByb3VuZGVkID0gTWF0aC5yb3VuZChtaWRpKTtcbiAgY29uc3Qgbm90ZUlkeCA9ICgocm91bmRlZCAlIDEyKSArIDEyKSAlIDEyO1xuICBjb25zdCBvY3RhdmUgPSBNYXRoLmZsb29yKHJvdW5kZWQgLyAxMikgLSAxO1xuICByZXR1cm4gYCR7Tk9URV9OQU1FU1tub3RlSWR4XX0ke29jdGF2ZX1gO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gbWlkaVRvUGl0Y2hDbGFzcyhtaWRpOiBudW1iZXIpOiBzdHJpbmcge1xuICBjb25zdCByb3VuZGVkID0gTWF0aC5yb3VuZChtaWRpKTtcbiAgY29uc3Qgbm90ZUlkeCA9ICgocm91bmRlZCAlIDEyKSArIDEyKSAlIDEyO1xuICByZXR1cm4gTk9URV9OQU1FU1tub3RlSWR4XTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGlzTmF0dXJhbE5vdGUobWlkaTogbnVtYmVyKTogYm9vbGVhbiB7XG4gIGNvbnN0IG5vdGVJZHggPSAoKE1hdGgucm91bmQobWlkaSkgJSAxMikgKyAxMikgJSAxMjtcbiAgcmV0dXJuIG5vdGVJZHggPT09IDAgfHwgbm90ZUlkeCA9PT0gMiB8fCBub3RlSWR4ID09PSA0IHx8IG5vdGVJZHggPT09IDUgfHwgbm90ZUlkeCA9PT0gNyB8fCBub3RlSWR4ID09PSA5IHx8IG5vdGVJZHggPT09IDExO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gZ2V0T2N0YXZlQnlJZChpZDogc3RyaW5nKTogT2N0YXZlUmFuZ2Uge1xuICByZXR1cm4gT0NUQVZFX1JBTkdFUy5maW5kKChvKSA9PiBvLmlkID09PSBpZCkgPz8gT0NUQVZFX1JBTkdFU1szXTtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBQaXBlIHtcbiAgaWQ6IG51bWJlcjtcbiAgeDogbnVtYmVyO1xuICB3aWR0aDogbnVtYmVyO1xuICB0YXJnZXRTZW1pdG9uZTogbnVtYmVyOyAvLyAwLi4xMiB3aXRoaW4gc2VsZWN0ZWQgb2N0YXZlXG4gIGNsZWFyZWQ6IGJvb2xlYW47XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgQ2xvdWQge1xuICB4OiBudW1iZXI7XG4gIHlGcmFjOiBudW1iZXI7IC8vIDAuLjEgb2Ygdmlld3BvcnQgaGVpZ2h0XG4gIHNjYWxlOiBudW1iZXI7XG4gIHNwZWVkOiBudW1iZXI7XG4gIG9wYWNpdHk6IG51bWJlcjtcbiAgdmFyaWFudDogbnVtYmVyO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFBpdGNoUmVhZGluZyB7XG4gIGZyZXF1ZW5jeTogbnVtYmVyO1xuICBtaWRpOiBudW1iZXI7XG4gIHNlbWl0b25lOiBudW1iZXI7IC8vIGNvbnRpbnVvdXMgb2Zmc2V0IGZyb20gb2N0YXZlIHJvb3QgKGNhbiBiZSBzbGlnaHRseSBvdXRzaWRlIDAuLjEyKVxuICBjZW50c09mZjogbnVtYmVyOyAvLyAtNTAuLis1MCByZWxhdGl2ZSB0byBuZWFyZXN0IGludGVnZXIgc2VtaXRvbmVcbiAgY2xhcml0eTogbnVtYmVyOyAgLy8gMC4uMVxuICBybXM6IG51bWJlcjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBCaXJkU3RhdGUge1xuICB4OiBudW1iZXI7XG4gIHk6IG51bWJlcjtcbiAgc2VtaXRvbmU6IG51bWJlcjsgICAgICAgLy8gc21vb3RoZWQgY29udGludW91cyBzZW1pdG9uZSAoMC4uMTIpXG4gIHRhcmdldFNlbWl0b25lOiBudW1iZXI7IC8vIHRhcmdldCBzZW1pdG9uZSBmcm9tIG1pYyBvciBmYWxsYmFja1xuICB2ZWxvY2l0eVk6IG51bWJlcjtcbiAgd2luZ1BoYXNlOiBudW1iZXI7XG4gIHRpbHQ6IG51bWJlcjtcbiAgc2luZ2luZzogYm9vbGVhbjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBTYXZlZERhdGEge1xuICBzY2hlbWFWZXJzaW9uOiBudW1iZXI7XG4gIGhpZ2hTY29yZTogbnVtYmVyO1xuICBzZWxlY3RlZE9jdGF2ZUlkOiBzdHJpbmc7XG4gIHNob3dOb3RlUmFpbDogYm9vbGVhbjtcbiAgY2xpY2tUb0RyYWc6IGJvb2xlYW47XG59XG5cbmV4cG9ydCBjb25zdCBERUZBVUxUX1NBVkVEX0RBVEE6IFNhdmVkRGF0YSA9IHtcbiAgc2NoZW1hVmVyc2lvbjogMSxcbiAgaGlnaFNjb3JlOiAwLFxuICBzZWxlY3RlZE9jdGF2ZUlkOiBERUZBVUxUX09DVEFWRV9JRCxcbiAgc2hvd05vdGVSYWlsOiBmYWxzZSxcbiAgY2xpY2tUb0RyYWc6IGZhbHNlLFxufTtcblxuZXhwb3J0IGludGVyZmFjZSBHYW1lUHVibGljU3RhdGUge1xuICBzY3JlZW46IEdhbWVTY3JlZW47XG4gIHNjb3JlOiBudW1iZXI7XG4gIGhpZ2hTY29yZTogbnVtYmVyO1xuICBsaXZlczogbnVtYmVyO1xuICBvY3RhdmVJZDogc3RyaW5nO1xuICBjb3VudGRvd25WYWx1ZTogbnVtYmVyO1xuICBjdXJyZW50Tm90ZTogc3RyaW5nO1xuICB0YXJnZXROb3RlOiBzdHJpbmc7XG4gIG1pY1N0YXR1czogTWljU3RhdHVzO1xuICBtaWNFcnJvcjogc3RyaW5nO1xuICBtaWNCbG9ja1JlYXNvbjogTWljQmxvY2tSZWFzb247XG4gIG1pY0xldmVsOiBudW1iZXI7XG4gIHNob3dOb3RlUmFpbDogYm9vbGVhbjtcbiAgY2xpY2tUb0RyYWc6IGJvb2xlYW47XG4gIHBsYXllcjoge1xuICAgIHg6IG51bWJlcjtcbiAgICB5OiBudW1iZXI7XG4gICAgc2VtaXRvbmU6IG51bWJlcjtcbiAgfTtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBHYW1lSGFuZGxlIHtcbiAgc3RhdGU6IEdhbWVQdWJsaWNTdGF0ZTtcbiAgc2ltKHNlY29uZHM6IG51bWJlcik6IHZvaWQ7XG4gIHNldFBpdGNoU2VtaXRvbmUoc2VtaXRvbmU6IG51bWJlcik6IHZvaWQ7XG4gIHNldENsaWNrVG9EcmFnKGVuYWJsZWQ6IGJvb2xlYW4pOiB2b2lkO1xuICBzdGFydEdhbWUoKTogdm9pZDtcbiAgcGF1c2UoKTogdm9pZDtcbiAgcmVzdW1lKCk6IHZvaWQ7XG59XG5cbmRlY2xhcmUgZ2xvYmFsIHtcbiAgaW50ZXJmYWNlIFdpbmRvdyB7XG4gICAgZ2FtZT86IEdhbWVIYW5kbGU7XG4gIH1cbn1cbiIsICJpbXBvcnQgeyBtaWRpVG9GcmVxIH0gZnJvbSAnLi90eXBlcyc7XG5cbmludGVyZmFjZSBOYXZpZ2F0b3JXaXRoQXVkaW9TZXNzaW9uIGV4dGVuZHMgTmF2aWdhdG9yIHtcbiAgYXVkaW9TZXNzaW9uPzogeyB0eXBlOiBzdHJpbmcgfTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTogdm9pZCB7XG4gIGlmICh0eXBlb2YgbmF2aWdhdG9yID09PSAndW5kZWZpbmVkJyB8fCAhKCdhdWRpb1Nlc3Npb24nIGluIG5hdmlnYXRvcikpIHJldHVybjtcbiAgY29uc3QgbmF2ID0gbmF2aWdhdG9yIGFzIE5hdmlnYXRvcldpdGhBdWRpb1Nlc3Npb247XG4gIGlmICghbmF2LmF1ZGlvU2Vzc2lvbikgcmV0dXJuO1xuICB0cnkge1xuICAgIGlmIChuYXYuYXVkaW9TZXNzaW9uLnR5cGUgIT09ICdwbGF5LWFuZC1yZWNvcmQnKSB7XG4gICAgICBuYXYuYXVkaW9TZXNzaW9uLnR5cGUgPSAncGxheS1hbmQtcmVjb3JkJztcbiAgICB9XG4gIH0gY2F0Y2gge1xuICAgIC8vIElnbm9yZSBicm93c2VycyB3aGVyZSBhdWRpb1Nlc3Npb24udHlwZSBpcyByZWFkLW9ubHkgb3IgdW5zdXBwb3J0ZWRcbiAgfVxufVxuXG4vKipcbiAqIExpZ2h0d2VpZ2h0IFdlYiBBdWRpbyBzeW50aGVzaXplciBmb3IgUGl0Y2ggV2luZy5cbiAqIC0gQXZvaWRzIGdsb2JhbCBwb2ludGVyZG93biBBdWRpb0NvbnRleHQgY3JlYXRpb24gc28gaU9TIFNhZmFyaSBkb2VzIG5vdCBsb2NrXG4gKiAgIEF1ZGlvU2Vzc2lvbiBpbnRvIGEgcGxheWJhY2stb25seSBjYXRlZ29yeSBiZWZvcmUgZ2V0VXNlck1lZGlhKCkuXG4gKiAtIFN5bnRoZXNpemVzIHB1cmUsIHdhcm0gV2ViIEF1ZGlvIHJlZmVyZW5jZSBwaXRjaGVzIG9uIHRoZSBleGFjdCBmcmVxdWVuY3kgb2YgdGhlIHNlbGVjdGVkIG9jdGF2ZSByb290LlxuICogLSBTeW50aGVzaXplcyBjcmlzcCBVSSB0YXAgYW5kIEdhbWUgT3ZlciBzb3VuZCBlZmZlY3RzLlxuICogLSBQZXIgc3BlYzogbm8gYXVkaW8gZmxvdXJpc2ggb24gcGlwZSBjbGVhciBhbmQgbm8gYmFja2dyb3VuZCBtdXNpYy5cbiAqL1xuZXhwb3J0IGNsYXNzIFNvdW5kTWFuYWdlciB7XG4gIHByaXZhdGUgY3R4OiBBdWRpb0NvbnRleHQgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBzZnhHYWluOiBHYWluTm9kZSB8IG51bGwgPSBudWxsO1xuXG4gIGNvbnN0cnVjdG9yKCkge1xuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcbiAgfVxuXG4gIHByaXZhdGUgZW5zdXJlQ29udGV4dCgpOiBBdWRpb0NvbnRleHQgfCBudWxsIHtcbiAgICBpZiAodGhpcy5jdHggJiYgdGhpcy5jdHguc3RhdGUgIT09ICdjbG9zZWQnKSB7XG4gICAgICByZXR1cm4gdGhpcy5jdHg7XG4gICAgfVxuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcbiAgICBjb25zdCBBdWRpb0N0eCA9XG4gICAgICBnbG9iYWxUaGlzLkF1ZGlvQ29udGV4dCA/P1xuICAgICAgKGdsb2JhbFRoaXMgYXMgdW5rbm93biBhcyB7IHdlYmtpdEF1ZGlvQ29udGV4dD86IHR5cGVvZiBBdWRpb0NvbnRleHQgfSkud2Via2l0QXVkaW9Db250ZXh0O1xuICAgIGlmICghQXVkaW9DdHgpIHJldHVybiBudWxsO1xuICAgIHRyeSB7XG4gICAgICBjb25zdCBjdHggPSBuZXcgQXVkaW9DdHgoKTtcbiAgICAgIGNvbnN0IGdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgZ2Fpbi5nYWluLnZhbHVlID0gMC43MjtcbiAgICAgIGdhaW4uY29ubmVjdChjdHguZGVzdGluYXRpb24pO1xuICAgICAgdGhpcy5jdHggPSBjdHg7XG4gICAgICB0aGlzLnNmeEdhaW4gPSBnYWluO1xuICAgICAgcmV0dXJuIGN0eDtcbiAgICB9IGNhdGNoIHtcbiAgICAgIHRoaXMuY3R4ID0gbnVsbDtcbiAgICAgIHRoaXMuc2Z4R2FpbiA9IG51bGw7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgdW5sb2NrKCk6IEF1ZGlvQ29udGV4dCB8IG51bGwge1xuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcbiAgICBjb25zdCBjdHggPSB0aGlzLmVuc3VyZUNvbnRleHQoKTtcbiAgICBpZiAoY3R4ICYmIGN0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgIHZvaWQgY3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG4gICAgcmV0dXJuIGN0eDtcbiAgfVxuXG4gIHB1YmxpYyBnZXRDb250ZXh0KCk6IEF1ZGlvQ29udGV4dCB8IG51bGwge1xuICAgIHJldHVybiB0aGlzLmN0eCAmJiB0aGlzLmN0eC5zdGF0ZSAhPT0gJ2Nsb3NlZCcgPyB0aGlzLmN0eCA6IG51bGw7XG4gIH1cblxuICBwdWJsaWMgc3VzcGVuZCgpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5jdHggJiYgdGhpcy5jdHguc3RhdGUgPT09ICdydW5uaW5nJykge1xuICAgICAgdm9pZCB0aGlzLmN0eC5zdXNwZW5kKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cbiAgfVxuXG4gIHB1YmxpYyBhc3luYyByZXNldENvbnRleHQoKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgY29uc3Qgb2xkQ3R4ID0gdGhpcy5jdHg7XG4gICAgdGhpcy5jdHggPSBudWxsO1xuICAgIHRoaXMuc2Z4R2FpbiA9IG51bGw7XG4gICAgaWYgKG9sZEN0eCAmJiBvbGRDdHguc3RhdGUgIT09ICdjbG9zZWQnKSB7XG4gICAgICBhd2FpdCBvbGRDdHguY2xvc2UoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgfVxuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcbiAgfVxuXG4gIC8qKlxuICAgKiBQbGF5cyBhIGNsZWFyLCB3YXJtIHJlZmVyZW5jZSBwaXRjaCB0b25lIGF0IHRoZSBleGFjdCBNSURJIG5vdGUgZnJlcXVlbmN5LlxuICAgKiBVc2VkIG9uIGVhY2ggYmVhdCBvZiB0aGUgMy0yLTEgY291bnRkb3duIGFuZCB3aGVuIHByZXZpZXdpbmcgYW4gb2N0YXZlLlxuICAgKi9cbiAgcHVibGljIHBsYXlSZWZlcmVuY2VQaXRjaChtaWRpOiBudW1iZXIsIGR1cmF0aW9uU2VjID0gMC40OCwgdm9sdW1lID0gMC40Mik6IHZvaWQge1xuICAgIGNvbnN0IGN0eCA9IHRoaXMuZ2V0Q29udGV4dCgpO1xuICAgIGNvbnN0IGRlc3QgPSB0aGlzLnNmeEdhaW47XG4gICAgaWYgKCFjdHggfHwgIWRlc3QpIHJldHVybjtcbiAgICBpZiAoY3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdm9pZCBjdHgucmVzdW1lKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cblxuICAgIGNvbnN0IG5vdyA9IGN0eC5jdXJyZW50VGltZTtcbiAgICBjb25zdCBmcmVxID0gbWlkaVRvRnJlcShtaWRpKTtcblxuICAgIC8vIE1hc3RlciBlbnZlbG9wZSBnYWluXG4gICAgY29uc3QgZW52ID0gY3R4LmNyZWF0ZUdhaW4oKTtcbiAgICBlbnYuZ2Fpbi5zZXRWYWx1ZUF0VGltZSgwLjAwMDEsIG5vdyk7XG4gICAgZW52LmdhaW4ubGluZWFyUmFtcFRvVmFsdWVBdFRpbWUodm9sdW1lLCBub3cgKyAwLjAyKTtcbiAgICBlbnYuZ2Fpbi5leHBvbmVudGlhbFJhbXBUb1ZhbHVlQXRUaW1lKHZvbHVtZSAqIDAuNjUsIG5vdyArIGR1cmF0aW9uU2VjICogMC42NSk7XG4gICAgZW52LmdhaW4uZXhwb25lbnRpYWxSYW1wVG9WYWx1ZUF0VGltZSgwLjAwMDEsIG5vdyArIGR1cmF0aW9uU2VjKTtcbiAgICBlbnYuY29ubmVjdChkZXN0KTtcblxuICAgIC8vIFB1cmUgZnVuZGFtZW50YWwgc2luZSAobWFpbiB2b2NhbCBwaXRjaCByZWZlcmVuY2UpXG4gICAgY29uc3Qgb3NjMSA9IGN0eC5jcmVhdGVPc2NpbGxhdG9yKCk7XG4gICAgb3NjMS50eXBlID0gJ3NpbmUnO1xuICAgIG9zYzEuZnJlcXVlbmN5LnNldFZhbHVlQXRUaW1lKGZyZXEsIG5vdyk7XG4gICAgY29uc3QgZzEgPSBjdHguY3JlYXRlR2FpbigpO1xuICAgIGcxLmdhaW4udmFsdWUgPSAwLjc4O1xuICAgIG9zYzEuY29ubmVjdChnMSkuY29ubmVjdChlbnYpO1xuXG4gICAgLy8gR2VudGxlIHdhcm0gdHJpYW5nbGUgb3ZlcnRvbmUgZm9yIHBob25lIHNwZWFrZXIgYXVkaWJpbGl0eSAoZXNwZWNpYWxseSBvbiBDMylcbiAgICBjb25zdCBvc2MyID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICBvc2MyLnR5cGUgPSAndHJpYW5nbGUnO1xuICAgIG9zYzIuZnJlcXVlbmN5LnNldFZhbHVlQXRUaW1lKGZyZXEsIG5vdyk7XG4gICAgY29uc3QgZzIgPSBjdHguY3JlYXRlR2FpbigpO1xuICAgIGcyLmdhaW4udmFsdWUgPSAwLjE2O1xuICAgIG9zYzIuY29ubmVjdChnMikuY29ubmVjdChlbnYpO1xuXG4gICAgLy8gU29mdCAybmQgaGFybW9uaWMgc2hpbW1lciB0aGF0IGZhZGVzIHF1aWNrbHlcbiAgICBjb25zdCBvc2MzID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICBvc2MzLnR5cGUgPSAnc2luZSc7XG4gICAgb3NjMy5mcmVxdWVuY3kuc2V0VmFsdWVBdFRpbWUoZnJlcSAqIDIsIG5vdyk7XG4gICAgY29uc3QgZzMgPSBjdHguY3JlYXRlR2FpbigpO1xuICAgIGczLmdhaW4uc2V0VmFsdWVBdFRpbWUoMC4xMiwgbm93KTtcbiAgICBnMy5nYWluLmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUoMC4wMDEsIG5vdyArIGR1cmF0aW9uU2VjICogMC40NSk7XG4gICAgb3NjMy5jb25uZWN0KGczKS5jb25uZWN0KGVudik7XG5cbiAgICBvc2MxLnN0YXJ0KG5vdyk7XG4gICAgb3NjMi5zdGFydChub3cpO1xuICAgIG9zYzMuc3RhcnQobm93KTtcbiAgICBvc2MxLnN0b3Aobm93ICsgZHVyYXRpb25TZWMgKyAwLjAzKTtcbiAgICBvc2MyLnN0b3Aobm93ICsgZHVyYXRpb25TZWMgKyAwLjAzKTtcbiAgICBvc2MzLnN0b3Aobm93ICsgZHVyYXRpb25TZWMgKyAwLjAzKTtcbiAgfVxuXG4gIC8qKlxuICAgKiBTb2Z0IHRhcCBjbGljayBmb3IgVUkgaW50ZXJhY3Rpb25zLlxuICAgKi9cbiAgcHVibGljIHBsYXlVaVRhcCgpOiB2b2lkIHtcbiAgICBjb25zdCBjdHggPSB0aGlzLmdldENvbnRleHQoKTtcbiAgICBjb25zdCBkZXN0ID0gdGhpcy5zZnhHYWluO1xuICAgIGlmICghY3R4IHx8ICFkZXN0KSByZXR1cm47XG4gICAgaWYgKGN0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgIHZvaWQgY3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG5cbiAgICBjb25zdCBub3cgPSBjdHguY3VycmVudFRpbWU7XG4gICAgY29uc3Qgb3NjID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICBjb25zdCBnYWluID0gY3R4LmNyZWF0ZUdhaW4oKTtcbiAgICBvc2MudHlwZSA9ICdzaW5lJztcbiAgICBvc2MuZnJlcXVlbmN5LnNldFZhbHVlQXRUaW1lKDY0MCwgbm93KTtcbiAgICBvc2MuZnJlcXVlbmN5LmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUoNDIwLCBub3cgKyAwLjA1NSk7XG5cbiAgICBnYWluLmdhaW4uc2V0VmFsdWVBdFRpbWUoMC4xNCwgbm93KTtcbiAgICBnYWluLmdhaW4uZXhwb25lbnRpYWxSYW1wVG9WYWx1ZUF0VGltZSgwLjAwMDEsIG5vdyArIDAuMDYpO1xuXG4gICAgb3NjLmNvbm5lY3QoZ2FpbikuY29ubmVjdChkZXN0KTtcbiAgICBvc2Muc3RhcnQobm93KTtcbiAgICBvc2Muc3RvcChub3cgKyAwLjA3KTtcbiAgfVxuXG4gIC8qKlxuICAgKiBEaXN0aW5jdCBidXQgZ2VudGxlIGdhbWUgb3ZlciBib25rICsgZGVzY2VuZGluZyB0b25lLlxuICAgKi9cbiAgcHVibGljIHBsYXlHYW1lT3ZlcigpOiB2b2lkIHtcbiAgICBjb25zdCBjdHggPSB0aGlzLmdldENvbnRleHQoKTtcbiAgICBjb25zdCBkZXN0ID0gdGhpcy5zZnhHYWluO1xuICAgIGlmICghY3R4IHx8ICFkZXN0KSByZXR1cm47XG4gICAgaWYgKGN0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgIHZvaWQgY3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG5cbiAgICBjb25zdCBub3cgPSBjdHguY3VycmVudFRpbWU7XG5cbiAgICAvLyBTb2Z0IGltcGFjdCB0aHVkXG4gICAgY29uc3QgdGh1ZCA9IGN0eC5jcmVhdGVPc2NpbGxhdG9yKCk7XG4gICAgY29uc3QgdGh1ZEdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgIHRodWQudHlwZSA9ICd0cmlhbmdsZSc7XG4gICAgdGh1ZC5mcmVxdWVuY3kuc2V0VmFsdWVBdFRpbWUoMTcwLCBub3cpO1xuICAgIHRodWQuZnJlcXVlbmN5LmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUoNjgsIG5vdyArIDAuMTQpO1xuICAgIHRodWRHYWluLmdhaW4uc2V0VmFsdWVBdFRpbWUoMC4zMiwgbm93KTtcbiAgICB0aHVkR2Fpbi5nYWluLmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUoMC4wMDAxLCBub3cgKyAwLjE2KTtcbiAgICB0aHVkLmNvbm5lY3QodGh1ZEdhaW4pLmNvbm5lY3QoZGVzdCk7XG4gICAgdGh1ZC5zdGFydChub3cpO1xuICAgIHRodWQuc3RvcChub3cgKyAwLjE4KTtcblxuICAgIC8vIEdlbnRsZSBkZXNjZW5kaW5nIHR3by1ub3RlIHNpZ2hcbiAgICBjb25zdCBub3RlcyA9IFszMzAsIDI0N107XG4gICAgbm90ZXMuZm9yRWFjaCgoZnJlcSwgaWR4KSA9PiB7XG4gICAgICBjb25zdCBzdGFydCA9IG5vdyArIDAuMDYgKyBpZHggKiAwLjE0O1xuICAgICAgY29uc3Qgb3NjID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICAgIGNvbnN0IGdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgb3NjLnR5cGUgPSAnc2luZSc7XG4gICAgICBvc2MuZnJlcXVlbmN5LnNldFZhbHVlQXRUaW1lKGZyZXEsIHN0YXJ0KTtcbiAgICAgIG9zYy5mcmVxdWVuY3kuZXhwb25lbnRpYWxSYW1wVG9WYWx1ZUF0VGltZShmcmVxICogMC45NCwgc3RhcnQgKyAwLjIyKTtcbiAgICAgIGdhaW4uZ2Fpbi5zZXRWYWx1ZUF0VGltZSgwLjAwMDEsIHN0YXJ0KTtcbiAgICAgIGdhaW4uZ2Fpbi5saW5lYXJSYW1wVG9WYWx1ZUF0VGltZSgwLjIyLCBzdGFydCArIDAuMDIpO1xuICAgICAgZ2Fpbi5nYWluLmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUoMC4wMDAxLCBzdGFydCArIDAuMjQpO1xuICAgICAgb3NjLmNvbm5lY3QoZ2FpbikuY29ubmVjdChkZXN0KTtcbiAgICAgIG9zYy5zdGFydChzdGFydCk7XG4gICAgICBvc2Muc3RvcChzdGFydCArIDAuMjYpO1xuICAgIH0pO1xuICB9XG5cbiAgcHVibGljIGRpc3Bvc2UoKTogdm9pZCB7XG4gICAgY29uc3Qgb2xkQ3R4ID0gdGhpcy5jdHg7XG4gICAgdGhpcy5jdHggPSBudWxsO1xuICAgIHRoaXMuc2Z4R2FpbiA9IG51bGw7XG4gICAgaWYgKG9sZEN0eCAmJiBvbGRDdHguc3RhdGUgIT09ICdjbG9zZWQnKSB7XG4gICAgICB2b2lkIG9sZEN0eC5jbG9zZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG4gIH1cbn1cbiIsICJpbXBvcnQgeyBlbnN1cmVQbGF5QW5kUmVjb3JkQXVkaW9TZXNzaW9uIH0gZnJvbSAnLi9zb3VuZCc7XG5pbXBvcnQgeyBmcmVxVG9NaWRpLCBtaWRpVG9GcmVxLCBNaWNCbG9ja1JlYXNvbiwgTWljU3RhdHVzLCBPY3RhdmVSYW5nZSwgUGl0Y2hSZWFkaW5nIH0gZnJvbSAnLi90eXBlcyc7XG5cbi8qKlxuICogUmVhbC10aW1lIFlJTiBhdXRvY29ycmVsYXRpb24gcGl0Y2ggZGV0ZWN0b3IgdXNpbmcgV2ViIEF1ZGlvIEFuYWx5c2VyTm9kZS5cbiAqIFR1bmVkIHNwZWNpZmljYWxseSBmb3IgaHVtYW4gc2luZ2luZyB2b2ljZSB3aXRoaW4gYSBzZWxlY3RhYmxlIDEtb2N0YXZlIHJhbmdlXG4gKiB3aXRoIGhhbGYtcGl0Y2ggKHNlbWl0b25lKSBhY2N1cmFjeSBhbmQgbG93IGxhdGVuY3kuXG4gKi9cbmV4cG9ydCBjbGFzcyBQaXRjaERldGVjdG9yIHtcbiAgcHJpdmF0ZSBhdWRpb0N0eDogQXVkaW9Db250ZXh0IHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgYW5hbHlzZXI6IEFuYWx5c2VyTm9kZSB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHN0cmVhbTogTWVkaWFTdHJlYW0gfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBzb3VyY2U6IE1lZGlhU3RyZWFtQXVkaW9Tb3VyY2VOb2RlIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgYnVmZmVyOiBGbG9hdDMyQXJyYXk8QXJyYXlCdWZmZXI+ID0gbmV3IEZsb2F0MzJBcnJheSgyMDQ4KTtcbiAgcHJpdmF0ZSBzdGF0dXM6IE1pY1N0YXR1cyA9ICdpZGxlJztcbiAgcHJpdmF0ZSBsYXN0RXJyb3IgPSAnJztcbiAgcHJpdmF0ZSBibG9ja1JlYXNvbjogTWljQmxvY2tSZWFzb24gPSAnbm9uZSc7XG4gIHByaXZhdGUgbGFzdFJtcyA9IDA7XG4gIHByaXZhdGUgcGVuZGluZ1JlcXVlc3Q6IFByb21pc2U8TWljU3RhdHVzPiB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHJlY2VudE1pZGlzOiBudW1iZXJbXSA9IFtdO1xuICBwcml2YXRlIGxhc3RSZWFkaW5nOiBQaXRjaFJlYWRpbmcgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsYXN0VmFsaWRUaW1lID0gMDtcblxuICBwdWJsaWMgZ2V0U3RhdHVzKCk6IE1pY1N0YXR1cyB7XG4gICAgcmV0dXJuIHRoaXMuc3RhdHVzO1xuICB9XG5cbiAgcHVibGljIGdldEVycm9yKCk6IHN0cmluZyB7XG4gICAgcmV0dXJuIHRoaXMubGFzdEVycm9yO1xuICB9XG5cbiAgcHVibGljIGdldEJsb2NrUmVhc29uKCk6IE1pY0Jsb2NrUmVhc29uIHtcbiAgICByZXR1cm4gdGhpcy5ibG9ja1JlYXNvbjtcbiAgfVxuXG4gIHB1YmxpYyBnZXRMZXZlbCgpOiBudW1iZXIge1xuICAgIGlmICh0aGlzLnN0YXR1cyAhPT0gJ2FjdGl2ZScpIHJldHVybiAwO1xuICAgIHJldHVybiBNYXRoLm1heCgwLCBNYXRoLm1pbigxLCB0aGlzLmxhc3RSbXMgKiAxMikpO1xuICB9XG5cbiAgcHVibGljIGlzQWN0aXZlKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLnN0YXR1cyA9PT0gJ2FjdGl2ZScgJiYgdGhpcy5hbmFseXNlciAhPT0gbnVsbDtcbiAgfVxuXG4gIHByaXZhdGUgZGV0ZWN0RW52aXJvbm1lbnRCbG9jaygpOiB7IHJlYXNvbjogTWljQmxvY2tSZWFzb247IGVycm9yOiBzdHJpbmcgfSB7XG4gICAgY29uc3QgaXNPcGFxdWVPcmlnaW4gPVxuICAgICAgdHlwZW9mIHdpbmRvdyAhPT0gJ3VuZGVmaW5lZCcgJiZcbiAgICAgICh3aW5kb3cub3JpZ2luID09PSAnbnVsbCcgfHwgd2luZG93LmxvY2F0aW9uPy5vcmlnaW4gPT09ICdudWxsJyk7XG4gICAgaWYgKGlzT3BhcXVlT3JpZ2luKSB7XG4gICAgICByZXR1cm4geyByZWFzb246ICdvcGFxdWVfb3JpZ2luJywgZXJyb3I6ICdJbnZhbGlkIHNlY3VyaXR5IG9yaWdpbiAoc2FuZGJveGVkIGZyYW1lKScgfTtcbiAgICB9XG5cbiAgICBpZiAodHlwZW9mIHdpbmRvdyAhPT0gJ3VuZGVmaW5lZCcgJiYgd2luZG93LmlzU2VjdXJlQ29udGV4dCA9PT0gZmFsc2UpIHtcbiAgICAgIHJldHVybiB7IHJlYXNvbjogJ2luc2VjdXJlX2NvbnRleHQnLCBlcnJvcjogJ0hUVFBTIHJlcXVpcmVkIGZvciBtaWMnIH07XG4gICAgfVxuXG4gICAgY29uc3QgcG9saWN5QmxvY2tlZCA9XG4gICAgICB0eXBlb2YgZG9jdW1lbnQgIT09ICd1bmRlZmluZWQnICYmXG4gICAgICAoZG9jdW1lbnQgYXMgdW5rbm93biBhcyB7IHBlcm1pc3Npb25zUG9saWN5PzogeyBhbGxvd3NGZWF0dXJlPzogKGY6IHN0cmluZykgPT4gYm9vbGVhbiB9IH0pXG4gICAgICAgIC5wZXJtaXNzaW9uc1BvbGljeT8uYWxsb3dzRmVhdHVyZT8uKCdtaWNyb3Bob25lJykgPT09IGZhbHNlO1xuICAgIGlmIChwb2xpY3lCbG9ja2VkKSB7XG4gICAgICByZXR1cm4geyByZWFzb246ICdwZXJtaXNzaW9uc19wb2xpY3knLCBlcnJvcjogJ0Jsb2NrZWQgYnkgZnJhbWUgcG9saWN5JyB9O1xuICAgIH1cblxuICAgIGlmIChcbiAgICAgIHR5cGVvZiBuYXZpZ2F0b3IgPT09ICd1bmRlZmluZWQnIHx8XG4gICAgICAhbmF2aWdhdG9yLm1lZGlhRGV2aWNlcyB8fFxuICAgICAgdHlwZW9mIG5hdmlnYXRvci5tZWRpYURldmljZXMuZ2V0VXNlck1lZGlhICE9PSAnZnVuY3Rpb24nXG4gICAgKSB7XG4gICAgICByZXR1cm4geyByZWFzb246ICd1bnN1cHBvcnRlZCcsIGVycm9yOiAnTWljcm9waG9uZSBub3Qgc3VwcG9ydGVkJyB9O1xuICAgIH1cblxuICAgIHJldHVybiB7IHJlYXNvbjogJ25vbmUnLCBlcnJvcjogJycgfTtcbiAgfVxuXG4gIHByaXZhdGUgY2xhc3NpZnlFcnJvcihlcnI6IHVua25vd24pOiB7XG4gICAgc3RhdHVzOiBNaWNTdGF0dXM7XG4gICAgcmVhc29uOiBNaWNCbG9ja1JlYXNvbjtcbiAgICBlcnJvcjogc3RyaW5nO1xuICAgIG5hbWU6IHN0cmluZztcbiAgICBtZXNzYWdlOiBzdHJpbmc7XG4gIH0ge1xuICAgIGNvbnN0IG5hbWUgPSBlcnIgaW5zdGFuY2VvZiBFcnJvciA/IGVyci5uYW1lIDogJyc7XG4gICAgY29uc3QgbWVzc2FnZSA9IGVyciBpbnN0YW5jZW9mIEVycm9yID8gZXJyLm1lc3NhZ2UgOiBTdHJpbmcoZXJyID8/ICcnKTtcbiAgICBjb25zdCBsb3dlck1zZyA9IG1lc3NhZ2UudG9Mb3dlckNhc2UoKTtcbiAgICBjb25zdCBlbnYgPSB0aGlzLmRldGVjdEVudmlyb25tZW50QmxvY2soKTtcblxuICAgIGNvbnN0IGlzQXVkaW9TZXNzaW9uRXJyID0gL2F1ZGlvXFxzKnNlc3Npb258Y2F0ZWdvcnkuKmNhcHR1cmUvaS50ZXN0KG1lc3NhZ2UpO1xuICAgIGlmIChpc0F1ZGlvU2Vzc2lvbkVycikge1xuICAgICAgcmV0dXJuIHtcbiAgICAgICAgc3RhdHVzOiAndW5hdmFpbGFibGUnLFxuICAgICAgICByZWFzb246ICdhdWRpb19zZXNzaW9uJyxcbiAgICAgICAgZXJyb3I6ICdCbG9ja2VkIGJ5IG1vYmlsZSBhdWRpbyBzZXNzaW9uJyxcbiAgICAgICAgbmFtZSxcbiAgICAgICAgbWVzc2FnZSxcbiAgICAgIH07XG4gICAgfVxuXG4gICAgY29uc3QgaXNTZWN1cml0eU9yaWdpbkVyciA9XG4gICAgICBuYW1lID09PSAnU2VjdXJpdHlFcnJvcicgfHxcbiAgICAgIGxvd2VyTXNnLmluY2x1ZGVzKCdpbnZhbGlkIHNlY3VyaXR5IG9yaWdpbicpIHx8XG4gICAgICBsb3dlck1zZy5pbmNsdWRlcygnc2VjdXJlIG9yaWdpbicpO1xuXG4gICAgaWYgKGlzU2VjdXJpdHlPcmlnaW5FcnIpIHtcbiAgICAgIGlmIChlbnYucmVhc29uID09PSAnaW5zZWN1cmVfY29udGV4dCcpIHtcbiAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICBzdGF0dXM6ICd1bmF2YWlsYWJsZScsXG4gICAgICAgICAgcmVhc29uOiAnaW5zZWN1cmVfY29udGV4dCcsXG4gICAgICAgICAgZXJyb3I6ICdIVFRQUyByZXF1aXJlZCBmb3IgbWljJyxcbiAgICAgICAgICBuYW1lLFxuICAgICAgICAgIG1lc3NhZ2UsXG4gICAgICAgIH07XG4gICAgICB9XG4gICAgICBpZiAoZW52LnJlYXNvbiA9PT0gJ3Blcm1pc3Npb25zX3BvbGljeScgfHwgbG93ZXJNc2cuaW5jbHVkZXMoJ3BvbGljeScpKSB7XG4gICAgICAgIHJldHVybiB7XG4gICAgICAgICAgc3RhdHVzOiAnZGVuaWVkJyxcbiAgICAgICAgICByZWFzb246ICdwZXJtaXNzaW9uc19wb2xpY3knLFxuICAgICAgICAgIGVycm9yOiAnQmxvY2tlZCBieSBmcmFtZSBwb2xpY3knLFxuICAgICAgICAgIG5hbWUsXG4gICAgICAgICAgbWVzc2FnZSxcbiAgICAgICAgfTtcbiAgICAgIH1cbiAgICAgIHJldHVybiB7XG4gICAgICAgIHN0YXR1czogJ3VuYXZhaWxhYmxlJyxcbiAgICAgICAgcmVhc29uOiAnb3BhcXVlX29yaWdpbicsXG4gICAgICAgIGVycm9yOiAnSW52YWxpZCBzZWN1cml0eSBvcmlnaW4gKHNhbmRib3hlZCBmcmFtZSknLFxuICAgICAgICBuYW1lLFxuICAgICAgICBtZXNzYWdlLFxuICAgICAgfTtcbiAgICB9XG5cbiAgICBpZiAobmFtZSA9PT0gJ05vdEFsbG93ZWRFcnJvcicgfHwgbmFtZSA9PT0gJ1Blcm1pc3Npb25EZW5pZWRFcnJvcicpIHtcbiAgICAgIGlmIChlbnYucmVhc29uID09PSAncGVybWlzc2lvbnNfcG9saWN5JyB8fCBsb3dlck1zZy5pbmNsdWRlcygncG9saWN5JykpIHtcbiAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICBzdGF0dXM6ICdkZW5pZWQnLFxuICAgICAgICAgIHJlYXNvbjogJ3Blcm1pc3Npb25zX3BvbGljeScsXG4gICAgICAgICAgZXJyb3I6ICdCbG9ja2VkIGJ5IGZyYW1lIHBvbGljeScsXG4gICAgICAgICAgbmFtZSxcbiAgICAgICAgICBtZXNzYWdlLFxuICAgICAgICB9O1xuICAgICAgfVxuICAgICAgaWYgKGVudi5yZWFzb24gPT09ICdvcGFxdWVfb3JpZ2luJykge1xuICAgICAgICByZXR1cm4ge1xuICAgICAgICAgIHN0YXR1czogJ3VuYXZhaWxhYmxlJyxcbiAgICAgICAgICByZWFzb246ICdvcGFxdWVfb3JpZ2luJyxcbiAgICAgICAgICBlcnJvcjogJ0ludmFsaWQgc2VjdXJpdHkgb3JpZ2luIChzYW5kYm94ZWQgZnJhbWUpJyxcbiAgICAgICAgICBuYW1lLFxuICAgICAgICAgIG1lc3NhZ2UsXG4gICAgICAgIH07XG4gICAgICB9XG4gICAgICByZXR1cm4ge1xuICAgICAgICBzdGF0dXM6ICdkZW5pZWQnLFxuICAgICAgICByZWFzb246ICdwZXJtaXNzaW9uX2RlbmllZCcsXG4gICAgICAgIGVycm9yOiAnUGVybWlzc2lvbiBibG9ja2VkJyxcbiAgICAgICAgbmFtZSxcbiAgICAgICAgbWVzc2FnZSxcbiAgICAgIH07XG4gICAgfVxuXG4gICAgaWYgKG5hbWUgPT09ICdOb3RGb3VuZEVycm9yJyB8fCBuYW1lID09PSAnRGV2aWNlc05vdEZvdW5kRXJyb3InKSB7XG4gICAgICByZXR1cm4ge1xuICAgICAgICBzdGF0dXM6ICd1bmF2YWlsYWJsZScsXG4gICAgICAgIHJlYXNvbjogJ25vdF9mb3VuZCcsXG4gICAgICAgIGVycm9yOiAnTm8gbWljcm9waG9uZSBmb3VuZCcsXG4gICAgICAgIG5hbWUsXG4gICAgICAgIG1lc3NhZ2UsXG4gICAgICB9O1xuICAgIH1cblxuICAgIGlmIChuYW1lID09PSAnTm90UmVhZGFibGVFcnJvcicgfHwgbmFtZSA9PT0gJ1RyYWNrU3RhcnRFcnJvcicpIHtcbiAgICAgIHJldHVybiB7XG4gICAgICAgIHN0YXR1czogJ2RlbmllZCcsXG4gICAgICAgIHJlYXNvbjogJ2J1c3knLFxuICAgICAgICBlcnJvcjogJ01pYyBidXN5IGluIGFub3RoZXIgYXBwJyxcbiAgICAgICAgbmFtZSxcbiAgICAgICAgbWVzc2FnZSxcbiAgICAgIH07XG4gICAgfVxuXG4gICAgcmV0dXJuIHtcbiAgICAgIHN0YXR1czogJ3VuYXZhaWxhYmxlJyxcbiAgICAgIHJlYXNvbjogZW52LnJlYXNvbiAhPT0gJ25vbmUnID8gZW52LnJlYXNvbiA6ICdvdGhlcicsXG4gICAgICBlcnJvcjogbWVzc2FnZSB8fCBlbnYuZXJyb3IgfHwgJ01pY3JvcGhvbmUgdW5hdmFpbGFibGUnLFxuICAgICAgbmFtZSxcbiAgICAgIG1lc3NhZ2UsXG4gICAgfTtcbiAgfVxuXG4gIHB1YmxpYyBjaGVja0F2YWlsYWJpbGl0eSgpOiBNaWNTdGF0dXMge1xuICAgIGNvbnN0IGVudiA9IHRoaXMuZGV0ZWN0RW52aXJvbm1lbnRCbG9jaygpO1xuICAgIGlmIChlbnYucmVhc29uICE9PSAnbm9uZScpIHtcbiAgICAgIHRoaXMuc3RhdHVzID0gZW52LnJlYXNvbiA9PT0gJ3Blcm1pc3Npb25zX3BvbGljeScgPyAnZGVuaWVkJyA6ICd1bmF2YWlsYWJsZSc7XG4gICAgICB0aGlzLmJsb2NrUmVhc29uID0gZW52LnJlYXNvbjtcbiAgICAgIHRoaXMubGFzdEVycm9yID0gZW52LmVycm9yO1xuICAgIH0gZWxzZSBpZiAodGhpcy5zdGF0dXMgPT09ICd1bmF2YWlsYWJsZScpIHtcbiAgICAgIHRoaXMuc3RhdHVzID0gJ2lkbGUnO1xuICAgICAgdGhpcy5ibG9ja1JlYXNvbiA9ICdub25lJztcbiAgICAgIHRoaXMubGFzdEVycm9yID0gJyc7XG4gICAgfVxuICAgIHJldHVybiB0aGlzLnN0YXR1cztcbiAgfVxuXG4gIHB1YmxpYyByZXN1bWVDb250ZXh0KCk6IHZvaWQge1xuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcbiAgICBpZiAodGhpcy5hdWRpb0N0eCAmJiB0aGlzLmF1ZGlvQ3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdm9pZCB0aGlzLmF1ZGlvQ3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgcmVxdWVzdE1pYyhcbiAgICBnZXRPckNyZWF0ZUNvbnRleHQ/OiAoKSA9PiBBdWRpb0NvbnRleHQgfCBudWxsLFxuICAgIG9uU3RhdHVzQ2hhbmdlPzogKCkgPT4gdm9pZCxcbiAgICBwcmVwYXJlRm9yQ2FwdHVyZT86ICgpID0+IHZvaWQsXG4gICAgcmVzZXRPdXRwdXRDb250ZXh0PzogKCkgPT4gUHJvbWlzZTx2b2lkPixcbiAgKTogUHJvbWlzZTxNaWNTdGF0dXM+IHtcbiAgICAvLyBSZXVzZSBsaXZlIHN0cmVhbSBpZiBhbHJlYWR5IGFjdGl2ZVxuICAgIGNvbnN0IGhhc0xpdmVUcmFjayA9XG4gICAgICB0aGlzLnN0cmVhbT8uZ2V0QXVkaW9UcmFja3MoKS5zb21lKCh0KSA9PiB0LnJlYWR5U3RhdGUgPT09ICdsaXZlJykgPz8gZmFsc2U7XG4gICAgaWYgKHRoaXMuc3RhdHVzID09PSAnYWN0aXZlJyAmJiBoYXNMaXZlVHJhY2sgJiYgdGhpcy5hbmFseXNlcikge1xuICAgICAgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpO1xuICAgICAgaWYgKHRoaXMuYXVkaW9DdHggJiYgdGhpcy5hdWRpb0N0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgICAgdm9pZCB0aGlzLmF1ZGlvQ3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICAgIH1cbiAgICAgIHJldHVybiBQcm9taXNlLnJlc29sdmUoJ2FjdGl2ZScpO1xuICAgIH1cblxuICAgIGlmIChcbiAgICAgIHR5cGVvZiBuYXZpZ2F0b3IgPT09ICd1bmRlZmluZWQnIHx8XG4gICAgICAhbmF2aWdhdG9yLm1lZGlhRGV2aWNlcyB8fFxuICAgICAgdHlwZW9mIG5hdmlnYXRvci5tZWRpYURldmljZXMuZ2V0VXNlck1lZGlhICE9PSAnZnVuY3Rpb24nXG4gICAgKSB7XG4gICAgICBjb25zdCBlbnYgPSB0aGlzLmRldGVjdEVudmlyb25tZW50QmxvY2soKTtcbiAgICAgIHRoaXMuc3RhdHVzID0gJ3VuYXZhaWxhYmxlJztcbiAgICAgIHRoaXMuYmxvY2tSZWFzb24gPSBlbnYucmVhc29uICE9PSAnbm9uZScgPyBlbnYucmVhc29uIDogJ3Vuc3VwcG9ydGVkJztcbiAgICAgIHRoaXMubGFzdEVycm9yID0gZW52LmVycm9yIHx8ICdNaWNyb3Bob25lIG5vdCBzdXBwb3J0ZWQnO1xuICAgICAgY29uc29sZS53YXJuKCdbUGl0Y2hXaW5nXSBNaWNyb3Bob25lIEFQSSB1bmF2YWlsYWJsZTonLCB0aGlzLmxhc3RFcnJvcik7XG4gICAgICBvblN0YXR1c0NoYW5nZT8uKCk7XG4gICAgICByZXR1cm4gUHJvbWlzZS5yZXNvbHZlKHRoaXMuc3RhdHVzKTtcbiAgICB9XG5cbiAgICAvLyBPbiBpT1MgU2FmYXJpL1dlYktpdCwgc3dpdGNoIEF1ZGlvU2Vzc2lvbiB0byBwbGF5LWFuZC1yZWNvcmQgQkVGT1JFIGdldFVzZXJNZWRpYVxuICAgIC8vIGFuZCBzdXNwZW5kIGFueSBleGlzdGluZyBvdXRwdXQgQXVkaW9Db250ZXh0IHN5bmNocm9ub3VzbHkgd2l0aG91dCBicmVha2luZyBnZXN0dXJlIGFjdGl2YXRpb24uXG4gICAgcHJlcGFyZUZvckNhcHR1cmU/LigpO1xuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcblxuICAgIC8vIEludm9rZSBnZXRVc2VyTWVkaWEoeyBhdWRpbzogdHJ1ZSB9KSBkaXJlY3RseSBhbmQgc3luY2hyb25vdXNseSBpbnNpZGUgdGhlIHVzZXIgZ2VzdHVyZSBoYW5kbGVyXG4gICAgbGV0IGd1bVByb21pc2U6IFByb21pc2U8TWVkaWFTdHJlYW0+O1xuICAgIHRyeSB7XG4gICAgICBndW1Qcm9taXNlID0gbmF2aWdhdG9yLm1lZGlhRGV2aWNlcy5nZXRVc2VyTWVkaWEoeyBhdWRpbzogdHJ1ZSB9KTtcbiAgICB9IGNhdGNoIChzeW5jRXJyKSB7XG4gICAgICBjb25zdCBjbGFzc2lmaWVkID0gdGhpcy5jbGFzc2lmeUVycm9yKHN5bmNFcnIpO1xuICAgICAgdGhpcy5zdGF0dXMgPSBjbGFzc2lmaWVkLnN0YXR1cztcbiAgICAgIHRoaXMuYmxvY2tSZWFzb24gPSBjbGFzc2lmaWVkLnJlYXNvbjtcbiAgICAgIHRoaXMubGFzdEVycm9yID0gY2xhc3NpZmllZC5lcnJvcjtcbiAgICAgIHRoaXMubGFzdFJtcyA9IDA7XG4gICAgICBjb25zb2xlLndhcm4oJ1tQaXRjaFdpbmddIGdldFVzZXJNZWRpYSBmYWlsZWQ6JywgY2xhc3NpZmllZC5uYW1lIHx8ICdFcnJvcicsIGNsYXNzaWZpZWQubWVzc2FnZSk7XG4gICAgICBvblN0YXR1c0NoYW5nZT8uKCk7XG4gICAgICByZXR1cm4gUHJvbWlzZS5yZXNvbHZlKHRoaXMuc3RhdHVzKTtcbiAgICB9XG5cbiAgICB0aGlzLnN0YXR1cyA9ICdyZXF1ZXN0aW5nJztcbiAgICB0aGlzLmJsb2NrUmVhc29uID0gJ25vbmUnO1xuICAgIHRoaXMubGFzdEVycm9yID0gJyc7XG4gICAgb25TdGF0dXNDaGFuZ2U/LigpO1xuXG4gICAgY29uc3QgcmVxdWVzdFByb21pc2UgPSAoYXN5bmMgKCk6IFByb21pc2U8TWljU3RhdHVzPiA9PiB7XG4gICAgICB0cnkge1xuICAgICAgICBsZXQgc3RyZWFtOiBNZWRpYVN0cmVhbTtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICBzdHJlYW0gPSBhd2FpdCBndW1Qcm9taXNlO1xuICAgICAgICB9IGNhdGNoIChmaXJzdEVycikge1xuICAgICAgICAgIGNvbnN0IGZpcnN0TXNnID0gZmlyc3RFcnIgaW5zdGFuY2VvZiBFcnJvciA/IGZpcnN0RXJyLm1lc3NhZ2UgOiBTdHJpbmcoZmlyc3RFcnIgPz8gJycpO1xuICAgICAgICAgIGNvbnN0IGlzQXVkaW9TZXNzaW9uRXJyID0gL2F1ZGlvXFxzKnNlc3Npb258Y2F0ZWdvcnkvaS50ZXN0KGZpcnN0TXNnKTtcbiAgICAgICAgICBpZiAoIWlzQXVkaW9TZXNzaW9uRXJyKSB7XG4gICAgICAgICAgICB0aHJvdyBmaXJzdEVycjtcbiAgICAgICAgICB9XG4gICAgICAgICAgLy8gQ2xvc2UgYW55IGV4aXN0aW5nIG91dHB1dCBBdWRpb0NvbnRleHQgYW5kIGxldCBXZWJLaXQgYXV0by1uZWdvdGlhdGUgQXVkaW9TZXNzaW9uIG9uIHJldHJ5XG4gICAgICAgICAgaWYgKHRoaXMuYXVkaW9DdHggJiYgdGhpcy5hdWRpb0N0eC5zdGF0ZSAhPT0gJ2Nsb3NlZCcpIHtcbiAgICAgICAgICAgIGF3YWl0IHRoaXMuYXVkaW9DdHguY2xvc2UoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgICAgICAgICB0aGlzLmF1ZGlvQ3R4ID0gbnVsbDtcbiAgICAgICAgICB9XG4gICAgICAgICAgYXdhaXQgcmVzZXRPdXRwdXRDb250ZXh0Py4oKTtcbiAgICAgICAgICBpZiAodHlwZW9mIG5hdmlnYXRvciAhPT0gJ3VuZGVmaW5lZCcgJiYgJ2F1ZGlvU2Vzc2lvbicgaW4gbmF2aWdhdG9yKSB7XG4gICAgICAgICAgICBjb25zdCBuYXYgPSBuYXZpZ2F0b3IgYXMgTmF2aWdhdG9yICYgeyBhdWRpb1Nlc3Npb24/OiB7IHR5cGU6IHN0cmluZyB9IH07XG4gICAgICAgICAgICBpZiAobmF2LmF1ZGlvU2Vzc2lvbikge1xuICAgICAgICAgICAgICB0cnkge1xuICAgICAgICAgICAgICAgIG5hdi5hdWRpb1Nlc3Npb24udHlwZSA9ICdhdXRvJztcbiAgICAgICAgICAgICAgfSBjYXRjaCB7fVxuICAgICAgICAgICAgfVxuICAgICAgICAgIH1cbiAgICAgICAgICBzdHJlYW0gPSBhd2FpdCBuYXZpZ2F0b3IubWVkaWFEZXZpY2VzLmdldFVzZXJNZWRpYSh7IGF1ZGlvOiB0cnVlIH0pO1xuICAgICAgICB9XG5cbiAgICAgICAgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpO1xuICAgICAgICBjb25zdCBDdHggPVxuICAgICAgICAgIHdpbmRvdy5BdWRpb0NvbnRleHQgfHxcbiAgICAgICAgICAod2luZG93IGFzIHVua25vd24gYXMgeyB3ZWJraXRBdWRpb0NvbnRleHQ/OiB0eXBlb2YgQXVkaW9Db250ZXh0IH0pLndlYmtpdEF1ZGlvQ29udGV4dDtcbiAgICAgICAgY29uc3QgYWN0aXZlQ3R4ID0gZ2V0T3JDcmVhdGVDb250ZXh0Py4oKSA/PyB0aGlzLmF1ZGlvQ3R4ID8/IChDdHggPyBuZXcgQ3R4KCkgOiBudWxsKTtcbiAgICAgICAgaWYgKCFhY3RpdmVDdHgpIHtcbiAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ0F1ZGlvQ29udGV4dCB1bmF2YWlsYWJsZScpO1xuICAgICAgICB9XG4gICAgICAgIGlmIChhY3RpdmVDdHguc3RhdGUgPT09ICdzdXNwZW5kZWQnKSB7XG4gICAgICAgICAgYXdhaXQgYWN0aXZlQ3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICAgICAgfVxuXG4gICAgICAgIC8vIENsZWFuIHVwIGFueSBwcmV2aW91cyBzdHJlYW0gYmVmb3JlIHdpcmluZyB0aGUgbmV3IG9uZVxuICAgICAgICBpZiAodGhpcy5zb3VyY2UpIHtcbiAgICAgICAgICB0cnkge1xuICAgICAgICAgICAgdGhpcy5zb3VyY2UuZGlzY29ubmVjdCgpO1xuICAgICAgICAgIH0gY2F0Y2gge31cbiAgICAgICAgfVxuICAgICAgICBpZiAodGhpcy5zdHJlYW0pIHtcbiAgICAgICAgICBmb3IgKGNvbnN0IHRyYWNrIG9mIHRoaXMuc3RyZWFtLmdldFRyYWNrcygpKSB7XG4gICAgICAgICAgICB0cmFjay5zdG9wKCk7XG4gICAgICAgICAgfVxuICAgICAgICB9XG5cbiAgICAgICAgY29uc3QgYW5hbHlzZXIgPSBhY3RpdmVDdHguY3JlYXRlQW5hbHlzZXIoKTtcbiAgICAgICAgYW5hbHlzZXIuZmZ0U2l6ZSA9IDIwNDg7XG4gICAgICAgIGFuYWx5c2VyLnNtb290aGluZ1RpbWVDb25zdGFudCA9IDA7XG5cbiAgICAgICAgY29uc3Qgc291cmNlID0gYWN0aXZlQ3R4LmNyZWF0ZU1lZGlhU3RyZWFtU291cmNlKHN0cmVhbSk7XG4gICAgICAgIHNvdXJjZS5jb25uZWN0KGFuYWx5c2VyKTtcblxuICAgICAgICBmb3IgKGNvbnN0IHRyYWNrIG9mIHN0cmVhbS5nZXRBdWRpb1RyYWNrcygpKSB7XG4gICAgICAgICAgdHJhY2suYWRkRXZlbnRMaXN0ZW5lcignZW5kZWQnLCAoKSA9PiB7XG4gICAgICAgICAgICBpZiAodGhpcy5zdHJlYW0gPT09IHN0cmVhbSkge1xuICAgICAgICAgICAgICB0aGlzLnN0YXR1cyA9ICdpZGxlJztcbiAgICAgICAgICAgICAgdGhpcy5ibG9ja1JlYXNvbiA9ICdub25lJztcbiAgICAgICAgICAgICAgdGhpcy5sYXN0RXJyb3IgPSAnTWljcm9waG9uZSBkaXNjb25uZWN0ZWQnO1xuICAgICAgICAgICAgICB0aGlzLmxhc3RSbXMgPSAwO1xuICAgICAgICAgICAgICBvblN0YXR1c0NoYW5nZT8uKCk7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfSk7XG4gICAgICAgIH1cblxuICAgICAgICB0aGlzLmF1ZGlvQ3R4ID0gYWN0aXZlQ3R4O1xuICAgICAgICB0aGlzLmFuYWx5c2VyID0gYW5hbHlzZXI7XG4gICAgICAgIHRoaXMuc3RyZWFtID0gc3RyZWFtO1xuICAgICAgICB0aGlzLnNvdXJjZSA9IHNvdXJjZTtcbiAgICAgICAgdGhpcy5idWZmZXIgPSBuZXcgRmxvYXQzMkFycmF5KGFuYWx5c2VyLmZmdFNpemUpO1xuICAgICAgICB0aGlzLnJlY2VudE1pZGlzID0gW107XG4gICAgICAgIHRoaXMubGFzdFJtcyA9IDA7XG4gICAgICAgIHRoaXMubGFzdEVycm9yID0gJyc7XG4gICAgICAgIHRoaXMuYmxvY2tSZWFzb24gPSAnbm9uZSc7XG4gICAgICAgIHRoaXMuc3RhdHVzID0gJ2FjdGl2ZSc7XG4gICAgICAgIG9uU3RhdHVzQ2hhbmdlPy4oKTtcbiAgICAgICAgcmV0dXJuIHRoaXMuc3RhdHVzO1xuICAgICAgfSBjYXRjaCAoZXJyKSB7XG4gICAgICAgIGNvbnN0IGNsYXNzaWZpZWQgPSB0aGlzLmNsYXNzaWZ5RXJyb3IoZXJyKTtcbiAgICAgICAgbGV0IGluSWZyYW1lID0gZmFsc2U7XG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgaW5JZnJhbWUgPSB0eXBlb2Ygd2luZG93ICE9PSAndW5kZWZpbmVkJyAmJiB3aW5kb3cuc2VsZiAhPT0gd2luZG93LnRvcDtcbiAgICAgICAgfSBjYXRjaCB7XG4gICAgICAgICAgaW5JZnJhbWUgPSB0cnVlO1xuICAgICAgICB9XG4gICAgICAgIGNvbnNvbGUud2FybignW1BpdGNoV2luZ10gZ2V0VXNlck1lZGlhIGZhaWxlZDonLCBjbGFzc2lmaWVkLm5hbWUgfHwgJ0Vycm9yJywgY2xhc3NpZmllZC5tZXNzYWdlLCB7XG4gICAgICAgICAgb3JpZ2luOiB0eXBlb2Ygd2luZG93ICE9PSAndW5kZWZpbmVkJyA/IHdpbmRvdy5vcmlnaW4gOiAndW5rbm93bicsXG4gICAgICAgICAgaXNTZWN1cmVDb250ZXh0OiB0eXBlb2Ygd2luZG93ICE9PSAndW5kZWZpbmVkJyA/IHdpbmRvdy5pc1NlY3VyZUNvbnRleHQgOiBmYWxzZSxcbiAgICAgICAgICBpbklmcmFtZSxcbiAgICAgICAgICBibG9ja1JlYXNvbjogY2xhc3NpZmllZC5yZWFzb24sXG4gICAgICAgIH0pO1xuXG4gICAgICAgIHRoaXMuc3RhdHVzID0gY2xhc3NpZmllZC5zdGF0dXM7XG4gICAgICAgIHRoaXMuYmxvY2tSZWFzb24gPSBjbGFzc2lmaWVkLnJlYXNvbjtcbiAgICAgICAgdGhpcy5sYXN0RXJyb3IgPSBjbGFzc2lmaWVkLmVycm9yO1xuICAgICAgICB0aGlzLmxhc3RSbXMgPSAwO1xuICAgICAgICBvblN0YXR1c0NoYW5nZT8uKCk7XG4gICAgICAgIHJldHVybiB0aGlzLnN0YXR1cztcbiAgICAgIH0gZmluYWxseSB7XG4gICAgICAgIHRoaXMucGVuZGluZ1JlcXVlc3QgPSBudWxsO1xuICAgICAgfVxuICAgIH0pKCk7XG5cbiAgICB0aGlzLnBlbmRpbmdSZXF1ZXN0ID0gcmVxdWVzdFByb21pc2U7XG4gICAgcmV0dXJuIHJlcXVlc3RQcm9taXNlO1xuICB9XG5cbiAgcHVibGljIGRldGVjdChvY3RhdmU6IE9jdGF2ZVJhbmdlLCBub3dTZWM6IG51bWJlcik6IFBpdGNoUmVhZGluZyB8IG51bGwge1xuICAgIGlmICh0aGlzLnN0YXR1cyAhPT0gJ2FjdGl2ZScgfHwgIXRoaXMuYW5hbHlzZXIgfHwgIXRoaXMuYXVkaW9DdHgpIHtcbiAgICAgIHRoaXMubGFzdFJtcyA9IDA7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5hdWRpb0N0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgIHRoaXMubGFzdFJtcyA9IDA7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG5cbiAgICB0aGlzLmFuYWx5c2VyLmdldEZsb2F0VGltZURvbWFpbkRhdGEodGhpcy5idWZmZXIpO1xuXG4gICAgLy8gMS4gQ29tcHV0ZSBSTVMgZW5lcmd5IGdhdGVcbiAgICBsZXQgc3VtU3EgPSAwO1xuICAgIGNvbnN0IGxlbiA9IHRoaXMuYnVmZmVyLmxlbmd0aDtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IGxlbjsgaSsrKSB7XG4gICAgICBjb25zdCBzID0gdGhpcy5idWZmZXJbaV07XG4gICAgICBzdW1TcSArPSBzICogcztcbiAgICB9XG4gICAgY29uc3Qgcm1zID0gTWF0aC5zcXJ0KHN1bVNxIC8gbGVuKTtcbiAgICB0aGlzLmxhc3RSbXMgPSBybXM7XG5cbiAgICBpZiAocm1zIDwgMC4wMDgpIHtcbiAgICAgIGlmIChub3dTZWMgLSB0aGlzLmxhc3RWYWxpZFRpbWUgPiAwLjE4KSB7XG4gICAgICAgIHRoaXMucmVjZW50TWlkaXMubGVuZ3RoID0gMDtcbiAgICAgICAgdGhpcy5sYXN0UmVhZGluZyA9IG51bGw7XG4gICAgICB9XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG5cbiAgICAvLyAyLiBGb2N1cyBsYWcgc2VhcmNoIHRvIFtyb290TWlkaSAtIDMsIHRvcE1pZGkgKyAzXSB0byBwcmV2ZW50IG9jdGF2ZSBmbGlwc1xuICAgIGNvbnN0IHNhbXBsZVJhdGUgPSB0aGlzLmF1ZGlvQ3R4LnNhbXBsZVJhdGU7XG4gICAgY29uc3QgbWluRnJlcSA9IG1pZGlUb0ZyZXEob2N0YXZlLnJvb3RNaWRpIC0gMyk7XG4gICAgY29uc3QgbWF4RnJlcSA9IG1pZGlUb0ZyZXEob2N0YXZlLnRvcE1pZGkgKyAzKTtcbiAgICBjb25zdCBtaW5UYXUgPSBNYXRoLm1heCgyLCBNYXRoLmZsb29yKHNhbXBsZVJhdGUgLyBtYXhGcmVxKSk7XG4gICAgY29uc3QgbWF4VGF1ID0gTWF0aC5taW4oTWF0aC5mbG9vcihsZW4gLyAyKSAtIDEsIE1hdGguY2VpbChzYW1wbGVSYXRlIC8gbWluRnJlcSkpO1xuXG4gICAgaWYgKG1heFRhdSA8PSBtaW5UYXUgKyAyKSB7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG5cbiAgICAvLyAzLiBZSU4gZGlmZmVyZW5jZSBmdW5jdGlvbiArIGN1bXVsYXRpdmUgbWVhbiBub3JtYWxpemVkIGRpZmZlcmVuY2UgKENNTkRGKVxuICAgIGNvbnN0IHlpbkxlbiA9IG1heFRhdSArIDI7XG4gICAgY29uc3QgZGlmZiA9IG5ldyBGbG9hdDMyQXJyYXkoeWluTGVuKTtcbiAgICBjb25zdCBoYWxmTGVuID0gTWF0aC5mbG9vcihsZW4gLyAyKTtcblxuICAgIGZvciAobGV0IHRhdSA9IDE7IHRhdSA8IHlpbkxlbjsgdGF1KyspIHtcbiAgICAgIGxldCBhY2MgPSAwO1xuICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCBoYWxmTGVuOyBpKyspIHtcbiAgICAgICAgY29uc3QgZCA9IHRoaXMuYnVmZmVyW2ldIC0gdGhpcy5idWZmZXJbaSArIHRhdV07XG4gICAgICAgIGFjYyArPSBkICogZDtcbiAgICAgIH1cbiAgICAgIGRpZmZbdGF1XSA9IGFjYztcbiAgICB9XG5cbiAgICBjb25zdCBjbW5kZiA9IG5ldyBGbG9hdDMyQXJyYXkoeWluTGVuKTtcbiAgICBjbW5kZlswXSA9IDE7XG4gICAgbGV0IHJ1bm5pbmdTdW0gPSAwO1xuICAgIGZvciAobGV0IHRhdSA9IDE7IHRhdSA8IHlpbkxlbjsgdGF1KyspIHtcbiAgICAgIHJ1bm5pbmdTdW0gKz0gZGlmZlt0YXVdO1xuICAgICAgY21uZGZbdGF1XSA9IHJ1bm5pbmdTdW0gPiAwID8gKGRpZmZbdGF1XSAqIHRhdSkgLyBydW5uaW5nU3VtIDogMTtcbiAgICB9XG5cbiAgICAvLyA0LiBBYnNvbHV0ZSB0aHJlc2hvbGQgc2VhcmNoIHdpdGhpbiB2b2NhbCBvY3RhdmUgd2luZG93XG4gICAgY29uc3QgdGhyZXNob2xkID0gMC4xNjtcbiAgICBsZXQgYmVzdFRhdSA9IC0xO1xuICAgIGZvciAobGV0IHRhdSA9IG1pblRhdTsgdGF1IDw9IG1heFRhdTsgdGF1KyspIHtcbiAgICAgIGlmIChjbW5kZlt0YXVdIDwgdGhyZXNob2xkKSB7XG4gICAgICAgIHdoaWxlICh0YXUgKyAxIDw9IG1heFRhdSAmJiBjbW5kZlt0YXUgKyAxXSA8IGNtbmRmW3RhdV0pIHtcbiAgICAgICAgICB0YXUrKztcbiAgICAgICAgfVxuICAgICAgICBiZXN0VGF1ID0gdGF1O1xuICAgICAgICBicmVhaztcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBGYWxsYmFjayB0byBnbG9iYWwgbWluaW11bSBpbiByYW5nZSBpZiBjbGFyaXR5IGlzIHN0aWxsIGRlY2VudFxuICAgIGlmIChiZXN0VGF1ID09PSAtMSkge1xuICAgICAgbGV0IG1pblZhbCA9IDAuMjg7XG4gICAgICBmb3IgKGxldCB0YXUgPSBtaW5UYXU7IHRhdSA8PSBtYXhUYXU7IHRhdSsrKSB7XG4gICAgICAgIGlmIChjbW5kZlt0YXVdIDwgbWluVmFsKSB7XG4gICAgICAgICAgbWluVmFsID0gY21uZGZbdGF1XTtcbiAgICAgICAgICBiZXN0VGF1ID0gdGF1O1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuXG4gICAgaWYgKGJlc3RUYXUgPT09IC0xKSB7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG5cbiAgICAvLyA1LiBQYXJhYm9saWMgaW50ZXJwb2xhdGlvbiBhcm91bmQgYmVzdFRhdSBmb3Igc3ViLXNhbXBsZSBmcmVxdWVuY3kgcHJlY2lzaW9uXG4gICAgbGV0IHJlZmluZWRUYXUgPSBiZXN0VGF1O1xuICAgIGlmIChiZXN0VGF1ID4gMSAmJiBiZXN0VGF1IDwgeWluTGVuIC0gMSkge1xuICAgICAgY29uc3QgczAgPSBjbW5kZltiZXN0VGF1IC0gMV07XG4gICAgICBjb25zdCBzMSA9IGNtbmRmW2Jlc3RUYXVdO1xuICAgICAgY29uc3QgczIgPSBjbW5kZltiZXN0VGF1ICsgMV07XG4gICAgICBjb25zdCBkZW5vbSA9IDIgKiAoMiAqIHMxIC0gczIgLSBzMCk7XG4gICAgICBpZiAoTWF0aC5hYnMoZGVub20pID4gMWUtNikge1xuICAgICAgICByZWZpbmVkVGF1ID0gYmVzdFRhdSArIChzMiAtIHMwKSAvIGRlbm9tO1xuICAgICAgfVxuICAgIH1cblxuICAgIGNvbnN0IGZyZXF1ZW5jeSA9IHNhbXBsZVJhdGUgLyByZWZpbmVkVGF1O1xuICAgIGNvbnN0IGNsYXJpdHkgPSBNYXRoLm1heCgwLCBNYXRoLm1pbigxLCAxIC0gY21uZGZbYmVzdFRhdV0pKTtcbiAgICBpZiAoIU51bWJlci5pc0Zpbml0ZShmcmVxdWVuY3kpIHx8IGZyZXF1ZW5jeSA8IG1pbkZyZXEgKiAwLjkgfHwgZnJlcXVlbmN5ID4gbWF4RnJlcSAqIDEuMSkge1xuICAgICAgcmV0dXJuIG51bGw7XG4gICAgfVxuXG4gICAgY29uc3QgcmF3TWlkaSA9IGZyZXFUb01pZGkoZnJlcXVlbmN5KTtcblxuICAgIC8vIDYuIDMtc2FtcGxlIG1lZGlhbiBmaWx0ZXIgdG8gcmVqZWN0IHNpbmdsZS1mcmFtZSB2b2NhbCBjcmFja2xlc1xuICAgIHRoaXMucmVjZW50TWlkaXMucHVzaChyYXdNaWRpKTtcbiAgICBpZiAodGhpcy5yZWNlbnRNaWRpcy5sZW5ndGggPiAzKSB7XG4gICAgICB0aGlzLnJlY2VudE1pZGlzLnNoaWZ0KCk7XG4gICAgfVxuICAgIGNvbnN0IHNvcnRlZCA9IFsuLi50aGlzLnJlY2VudE1pZGlzXS5zb3J0KChhLCBiKSA9PiBhIC0gYik7XG4gICAgY29uc3Qgc21vb3RoZWRNaWRpID0gc29ydGVkW01hdGguZmxvb3Ioc29ydGVkLmxlbmd0aCAvIDIpXTtcblxuICAgIGNvbnN0IHNlbWl0b25lID0gc21vb3RoZWRNaWRpIC0gb2N0YXZlLnJvb3RNaWRpO1xuICAgIGNvbnN0IG5lYXJlc3RTZW1pdG9uZSA9IE1hdGgucm91bmQoc2VtaXRvbmUpO1xuICAgIGNvbnN0IGNlbnRzT2ZmID0gTWF0aC5yb3VuZCgoc2VtaXRvbmUgLSBuZWFyZXN0U2VtaXRvbmUpICogMTAwKTtcblxuICAgIHRoaXMubGFzdFZhbGlkVGltZSA9IG5vd1NlYztcbiAgICB0aGlzLmxhc3RSZWFkaW5nID0ge1xuICAgICAgZnJlcXVlbmN5LFxuICAgICAgbWlkaTogc21vb3RoZWRNaWRpLFxuICAgICAgc2VtaXRvbmUsXG4gICAgICBjZW50c09mZixcbiAgICAgIGNsYXJpdHksXG4gICAgICBybXMsXG4gICAgfTtcbiAgICByZXR1cm4gdGhpcy5sYXN0UmVhZGluZztcbiAgfVxuXG4gIHB1YmxpYyBkaXNwb3NlKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnNvdXJjZSkge1xuICAgICAgdHJ5IHtcbiAgICAgICAgdGhpcy5zb3VyY2UuZGlzY29ubmVjdCgpO1xuICAgICAgfSBjYXRjaCB7fVxuICAgICAgdGhpcy5zb3VyY2UgPSBudWxsO1xuICAgIH1cbiAgICBpZiAodGhpcy5zdHJlYW0pIHtcbiAgICAgIGZvciAoY29uc3QgdHJhY2sgb2YgdGhpcy5zdHJlYW0uZ2V0VHJhY2tzKCkpIHtcbiAgICAgICAgdHJhY2suc3RvcCgpO1xuICAgICAgfVxuICAgICAgdGhpcy5zdHJlYW0gPSBudWxsO1xuICAgIH1cbiAgICB0aGlzLmFuYWx5c2VyID0gbnVsbDtcbiAgICB0aGlzLmF1ZGlvQ3R4ID0gbnVsbDtcbiAgICB0aGlzLnN0YXR1cyA9ICdpZGxlJztcbiAgfVxufVxuIiwgImltcG9ydCB7XG4gIEJpcmRTdGF0ZSxcbiAgQ2xvdWQsXG4gIEdhbWVTY3JlZW4sXG4gIGlzTmF0dXJhbE5vdGUsXG4gIG1pZGlUb05vdGVOYW1lLFxuICBtaWRpVG9QaXRjaENsYXNzLFxuICBPY3RhdmVSYW5nZSxcbiAgUGlwZSxcbn0gZnJvbSAnLi90eXBlcyc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgTGF5b3V0TWV0cmljcyB7XG4gIHdpZHRoOiBudW1iZXI7XG4gIGhlaWdodDogbnVtYmVyO1xuICBwbGF5VG9wOiBudW1iZXI7XG4gIHBsYXlCb3R0b206IG51bWJlcjtcbiAgcGxheUhlaWdodDogbnVtYmVyO1xuICBzZW1pdG9uZVN0ZXA6IG51bWJlcjtcbiAgYmlyZFg6IG51bWJlcjtcbiAgYmlyZEhpdFJhZGl1czogbnVtYmVyO1xuICBiaXJkVmlzdWFsU2NhbGU6IG51bWJlcjtcbiAgcGlwZVdpZHRoOiBudW1iZXI7XG4gIGdhcEhhbGZIZWlnaHQ6IG51bWJlcjtcbiAgcnVsZXJXaWR0aDogbnVtYmVyO1xuICBjb21wYWN0OiBib29sZWFuO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFJlbmRlckNvbnRleHRTdGF0ZSB7XG4gIHNjcmVlbjogR2FtZVNjcmVlbjtcbiAgbGF5b3V0OiBMYXlvdXRNZXRyaWNzO1xuICBvY3RhdmU6IE9jdGF2ZVJhbmdlO1xuICBiaXJkOiBCaXJkU3RhdGU7XG4gIHBpcGVzOiBQaXBlW107XG4gIGNsb3VkczogQ2xvdWRbXTtcbiAgc2NvcmU6IG51bWJlcjtcbiAgY291bnRkb3duVmFsdWU6IG51bWJlcjtcbiAgY291bnRkb3duRnJhYzogbnVtYmVyOyAvLyAwLi4xIHByb2dyZXNzIHdpdGhpbiBjdXJyZW50IGNvdW50ZG93biBiZWF0XG4gIGN1cnJlbnROb3RlOiBzdHJpbmc7XG4gIHRhcmdldFBpcGU6IFBpcGUgfCBudWxsO1xuICBzaG93Tm90ZVJhaWw6IGJvb2xlYW47XG4gIHRpbWU6IG51bWJlcjtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGNvbXB1dGVMYXlvdXQod2lkdGg6IG51bWJlciwgaGVpZ2h0OiBudW1iZXIpOiBMYXlvdXRNZXRyaWNzIHtcbiAgY29uc3QgY29tcGFjdCA9IGhlaWdodCA8IDUwMCB8fCB3aWR0aCA8IDUwMDtcbiAgY29uc3QgcGxheVRvcCA9IGhlaWdodCA8IDQ2MCA/IDU2IDogNzg7XG4gIGNvbnN0IHBsYXlCb3R0b20gPSBoZWlnaHQgLSAoaGVpZ2h0IDwgNDYwID8gNjQgOiA4NCk7XG4gIGNvbnN0IHBsYXlIZWlnaHQgPSBNYXRoLm1heCgxNjAsIHBsYXlCb3R0b20gLSBwbGF5VG9wKTtcbiAgY29uc3Qgc2VtaXRvbmVTdGVwID0gcGxheUhlaWdodCAvIDEyO1xuXG4gIGNvbnN0IHJ1bGVyV2lkdGggPSB3aWR0aCA8IDQ4MCA/IDQ4IDogNTg7XG4gIGNvbnN0IGJpcmRYID0gTWF0aC5tYXgocnVsZXJXaWR0aCArIDU0LCBNYXRoLm1pbih3aWR0aCAqIDAuMjgsIDI4MCkpO1xuXG4gIGNvbnN0IGJpcmRIaXRSYWRpdXMgPSBNYXRoLm1heCg3LjUsIE1hdGgubWluKDE4LCBzZW1pdG9uZVN0ZXAgKiAwLjI4KSk7XG4gIGNvbnN0IGJpcmRWaXN1YWxTY2FsZSA9IE1hdGgubWF4KDAuNjgsIE1hdGgubWluKDEuMjIsIHNlbWl0b25lU3RlcCAvIDM0KSk7XG4gIGNvbnN0IHBpcGVXaWR0aCA9IE1hdGgubWF4KDQ4LCBNYXRoLm1pbig3Miwgd2lkdGggKiAwLjA4NSkpO1xuICBjb25zdCBnYXBIYWxmSGVpZ2h0ID0gc2VtaXRvbmVTdGVwICogMC44NTtcblxuICByZXR1cm4ge1xuICAgIHdpZHRoLFxuICAgIGhlaWdodCxcbiAgICBwbGF5VG9wLFxuICAgIHBsYXlCb3R0b20sXG4gICAgcGxheUhlaWdodCxcbiAgICBzZW1pdG9uZVN0ZXAsXG4gICAgYmlyZFgsXG4gICAgYmlyZEhpdFJhZGl1cyxcbiAgICBiaXJkVmlzdWFsU2NhbGUsXG4gICAgcGlwZVdpZHRoLFxuICAgIGdhcEhhbGZIZWlnaHQsXG4gICAgcnVsZXJXaWR0aCxcbiAgICBjb21wYWN0LFxuICB9O1xufVxuXG5leHBvcnQgZnVuY3Rpb24gc2VtaXRvbmVUb1koc2VtaXRvbmU6IG51bWJlciwgbGF5b3V0OiBMYXlvdXRNZXRyaWNzKTogbnVtYmVyIHtcbiAgY29uc3QgY2xhbXBlZCA9IE1hdGgubWF4KC0wLjM1LCBNYXRoLm1pbigxMi4zNSwgc2VtaXRvbmUpKTtcbiAgcmV0dXJuIGxheW91dC5wbGF5Qm90dG9tIC0gY2xhbXBlZCAqIGxheW91dC5zZW1pdG9uZVN0ZXA7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiB5VG9TZW1pdG9uZSh5OiBudW1iZXIsIGxheW91dDogTGF5b3V0TWV0cmljcyk6IG51bWJlciB7XG4gIGNvbnN0IHJhdyA9IChsYXlvdXQucGxheUJvdHRvbSAtIHkpIC8gbGF5b3V0LnNlbWl0b25lU3RlcDtcbiAgcmV0dXJuIE1hdGgubWF4KDAsIE1hdGgubWluKDEyLCByYXcpKTtcbn1cblxuZXhwb3J0IGNsYXNzIEdhbWVSZW5kZXJlciB7XG4gIHByaXZhdGUgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQ7XG5cbiAgY29uc3RydWN0b3IoY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQpIHtcbiAgICB0aGlzLmN0eCA9IGN0eDtcbiAgfVxuXG4gIHB1YmxpYyByZW5kZXIoc3RhdGU6IFJlbmRlckNvbnRleHRTdGF0ZSk6IHZvaWQge1xuICAgIGNvbnN0IHsgY3R4IH0gPSB0aGlzO1xuICAgIGNvbnN0IHsgbGF5b3V0LCBzY3JlZW4gfSA9IHN0YXRlO1xuXG4gICAgY3R4LnNhdmUoKTtcbiAgICB0aGlzLmRyYXdTa3kobGF5b3V0KTtcbiAgICB0aGlzLmRyYXdDbG91ZHMoc3RhdGUuY2xvdWRzLCBsYXlvdXQpO1xuXG4gICAgaWYgKHN0YXRlLnNob3dOb3RlUmFpbCAmJiAoc2NyZWVuID09PSAnY291bnRkb3duJyB8fCBzY3JlZW4gPT09ICdwbGF5aW5nJyB8fCBzY3JlZW4gPT09ICdnYW1lb3ZlcicpKSB7XG4gICAgICB0aGlzLmRyYXdQaXRjaFJ1bGVyKHN0YXRlKTtcbiAgICB9XG5cbiAgICBpZiAoc2NyZWVuID09PSAncGxheWluZycgfHwgc2NyZWVuID09PSAnZ2FtZW92ZXInKSB7XG4gICAgICB0aGlzLmRyYXdQaXBlcyhzdGF0ZSk7XG4gICAgfVxuXG4gICAgdGhpcy5kcmF3Q2FyZGluYWwoc3RhdGUpO1xuXG4gICAgaWYgKHN0YXRlLnNob3dOb3RlUmFpbCAmJiAoc2NyZWVuID09PSAnY291bnRkb3duJyB8fCBzY3JlZW4gPT09ICdwbGF5aW5nJykpIHtcbiAgICAgIHRoaXMuZHJhd0JpcmROb3RlQmFkZ2Uoc3RhdGUpO1xuICAgIH1cblxuICAgIGlmIChzY3JlZW4gPT09ICdjb3VudGRvd24nKSB7XG4gICAgICB0aGlzLmRyYXdDb3VudGRvd24oc3RhdGUpO1xuICAgIH1cblxuICAgIGlmIChzY3JlZW4gPT09ICdjb3VudGRvd24nIHx8IHNjcmVlbiA9PT0gJ3BsYXlpbmcnKSB7XG4gICAgICB0aGlzLmRyYXdTY29yZUNvdW50ZXIoc3RhdGUpO1xuICAgIH1cblxuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdTa3kobGF5b3V0OiBMYXlvdXRNZXRyaWNzKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgY29uc3QgZ3JhZCA9IGN0eC5jcmVhdGVMaW5lYXJHcmFkaWVudCgwLCAwLCAwLCBsYXlvdXQuaGVpZ2h0KTtcbiAgICBncmFkLmFkZENvbG9yU3RvcCgwLCAnIzZCQzVGOCcpO1xuICAgIGdyYWQuYWRkQ29sb3JTdG9wKDAuNTIsICcjQTdERUZDJyk7XG4gICAgZ3JhZC5hZGRDb2xvclN0b3AoMSwgJyNERkY0RkYnKTtcbiAgICBjdHguZmlsbFN0eWxlID0gZ3JhZDtcbiAgICBjdHguZmlsbFJlY3QoMCwgMCwgbGF5b3V0LndpZHRoLCBsYXlvdXQuaGVpZ2h0KTtcblxuICAgIC8vIFN1YnRsZSBzb2Z0IGxvd2VyIGhvcml6b24gY2xvdWQgbWlzdFxuICAgIGNvbnN0IG1pc3RHcmFkID0gY3R4LmNyZWF0ZUxpbmVhckdyYWRpZW50KDAsIGxheW91dC5oZWlnaHQgLSA3MCwgMCwgbGF5b3V0LmhlaWdodCk7XG4gICAgbWlzdEdyYWQuYWRkQ29sb3JTdG9wKDAsICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDApJyk7XG4gICAgbWlzdEdyYWQuYWRkQ29sb3JTdG9wKDEsICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuNDUpJyk7XG4gICAgY3R4LmZpbGxTdHlsZSA9IG1pc3RHcmFkO1xuICAgIGN0eC5maWxsUmVjdCgwLCBsYXlvdXQuaGVpZ2h0IC0gNzAsIGxheW91dC53aWR0aCwgNzApO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3Q2xvdWRzKGNsb3VkczogQ2xvdWRbXSwgbGF5b3V0OiBMYXlvdXRNZXRyaWNzKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgZm9yIChjb25zdCBjbG91ZCBvZiBjbG91ZHMpIHtcbiAgICAgIGNvbnN0IGN4ID0gY2xvdWQueDtcbiAgICAgIGNvbnN0IGN5ID0gY2xvdWQueUZyYWMgKiBsYXlvdXQuaGVpZ2h0O1xuICAgICAgY29uc3QgcyA9IGNsb3VkLnNjYWxlO1xuXG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4LnRyYW5zbGF0ZShjeCwgY3kpO1xuICAgICAgY3R4LnNjYWxlKHMsIHMpO1xuICAgICAgY3R4Lmdsb2JhbEFscGhhID0gY2xvdWQub3BhY2l0eTtcblxuICAgICAgLy8gU29mdCBza3ktdGludGVkIHVuZGVyc2lkZSBzaGFkb3dcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAnI0Q3RUVGQSc7XG4gICAgICB0aGlzLnRyYWNlQ2xvdWRQYXRoKGN0eCwgY2xvdWQudmFyaWFudCwgMCwgNSk7XG4gICAgICBjdHguZmlsbCgpO1xuXG4gICAgICAvLyBGbHVmZnkgYnJpZ2h0IHdoaXRlIGNsb3VkIGJvZHlcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAnI0ZGRkZGRic7XG4gICAgICB0aGlzLnRyYWNlQ2xvdWRQYXRoKGN0eCwgY2xvdWQudmFyaWFudCwgMCwgMCk7XG4gICAgICBjdHguZmlsbCgpO1xuXG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgdHJhY2VDbG91ZFBhdGgoXG4gICAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gICAgdmFyaWFudDogbnVtYmVyLFxuICAgIG94OiBudW1iZXIsXG4gICAgb3k6IG51bWJlcixcbiAgKTogdm9pZCB7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGlmICh2YXJpYW50ICUgMiA9PT0gMCkge1xuICAgICAgY3R4LmFyYygtMzQgKyBveCwgOCArIG95LCAyMiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmFyYygtMTAgKyBveCwgLTYgKyBveSwgMjgsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5hcmMoMjAgKyBveCwgLTIgKyBveSwgMjQsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5hcmMoNDIgKyBveCwgMTAgKyBveSwgMTgsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5yZWN0KC0zNiArIG94LCA0ICsgb3ksIDc4LCAyNCk7XG4gICAgfSBlbHNlIHtcbiAgICAgIGN0eC5hcmMoLTI4ICsgb3gsIDEwICsgb3ksIDE5LCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguYXJjKC0yICsgb3gsIC00ICsgb3ksIDI1LCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguYXJjKDI0ICsgb3gsIDYgKyBveSwgMjAsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5yZWN0KC0yOCArIG94LCA2ICsgb3ksIDU0LCAyMSk7XG4gICAgfVxuICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd1BpdGNoUnVsZXIoc3RhdGU6IFJlbmRlckNvbnRleHRTdGF0ZSk6IHZvaWQge1xuICAgIGNvbnN0IHsgY3R4IH0gPSB0aGlzO1xuICAgIGNvbnN0IHsgbGF5b3V0LCBvY3RhdmUsIHRhcmdldFBpcGUsIGJpcmQgfSA9IHN0YXRlO1xuICAgIGNvbnN0IGFjdGl2ZVRhcmdldFNlbWkgPSB0YXJnZXRQaXBlID8gdGFyZ2V0UGlwZS50YXJnZXRTZW1pdG9uZSA6IDA7XG4gICAgY29uc3QgYmlyZE5lYXJlc3RTZW1pID0gTWF0aC5yb3VuZChiaXJkLnNlbWl0b25lKTtcblxuICAgIC8vIFN1YnRsZSB0cmFuc2x1Y2VudCBsZWZ0IHJhaWxcbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjI0KSc7XG4gICAgY3R4LmZpbGxSZWN0KDAsIGxheW91dC5wbGF5VG9wIC0gMTAsIGxheW91dC5ydWxlcldpZHRoLCBsYXlvdXQucGxheUhlaWdodCArIDIwKTtcblxuICAgIC8vIEhpZ2hsaWdodCBob3Jpem9udGFsIHRhcmdldCBndWlkZSBsaW5lIGFjcm9zcyBwbGF5ZmllbGRcbiAgICBpZiAodGFyZ2V0UGlwZSAmJiBzdGF0ZS5zY3JlZW4gPT09ICdwbGF5aW5nJykge1xuICAgICAgY29uc3QgdGFyZ2V0WSA9IHNlbWl0b25lVG9ZKGFjdGl2ZVRhcmdldFNlbWksIGxheW91dCk7XG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoMCwgMTQ5LCAxODIsIDAuMjIpJztcbiAgICAgIGN0eC5saW5lV2lkdGggPSAyO1xuICAgICAgY3R4LnNldExpbmVEYXNoKFs3LCA3XSk7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHgubW92ZVRvKGxheW91dC5ydWxlcldpZHRoLCB0YXJnZXRZKTtcbiAgICAgIGN0eC5saW5lVG8odGFyZ2V0UGlwZS54LCB0YXJnZXRZKTtcbiAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIGN0eC5yZXN0b3JlKCk7XG4gICAgfVxuXG4gICAgY29uc3QgZm9udFNpemUgPSBsYXlvdXQuY29tcGFjdCA/IDEwIDogMTE7XG4gICAgY3R4LmZvbnQgPSBgNzAwICR7Zm9udFNpemV9cHggXCJWYXJlbGEgUm91bmRcIiwgc2Fucy1zZXJpZmA7XG4gICAgY3R4LnRleHRBbGlnbiA9ICdyaWdodCc7XG4gICAgY3R4LnRleHRCYXNlbGluZSA9ICdtaWRkbGUnO1xuXG4gICAgZm9yIChsZXQgcyA9IDA7IHMgPD0gMTI7IHMrKykge1xuICAgICAgY29uc3QgeSA9IHNlbWl0b25lVG9ZKHMsIGxheW91dCk7XG4gICAgICBjb25zdCBtaWRpID0gb2N0YXZlLnJvb3RNaWRpICsgcztcbiAgICAgIGNvbnN0IG5hdHVyYWwgPSBpc05hdHVyYWxOb3RlKG1pZGkpO1xuICAgICAgY29uc3QgaXNUYXJnZXQgPSB0YXJnZXRQaXBlICE9PSBudWxsICYmIHMgPT09IGFjdGl2ZVRhcmdldFNlbWkgJiYgc3RhdGUuc2NyZWVuID09PSAncGxheWluZyc7XG4gICAgICBjb25zdCBpc0NvdW50ZG93blJlZiA9IHN0YXRlLnNjcmVlbiA9PT0gJ2NvdW50ZG93bicgJiYgcyA9PT0gMDtcbiAgICAgIGNvbnN0IGlzQ3VycmVudCA9IHMgPT09IGJpcmROZWFyZXN0U2VtaSAmJiBiaXJkLnNpbmdpbmc7XG5cbiAgICAgIC8vIFN1YnRsZSBmYWludCBndWlkZSBsaW5lIGZvciBuYXR1cmFsIG5vdGVzXG4gICAgICBpZiAobmF0dXJhbCB8fCBpc1RhcmdldCB8fCBpc0NvdW50ZG93blJlZikge1xuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPVxuICAgICAgICAgIGlzVGFyZ2V0IHx8IGlzQ291bnRkb3duUmVmXG4gICAgICAgICAgICA/ICdyZ2JhKDAsIDE0OSwgMTgyLCAwLjM1KSdcbiAgICAgICAgICAgIDogJ3JnYmEoMjU1LCAyNTUsIDI1NSwgMC4zNSknO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gaXNUYXJnZXQgfHwgaXNDb3VudGRvd25SZWYgPyAxLjUgOiAxO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8obGF5b3V0LnJ1bGVyV2lkdGggLSA2LCB5KTtcbiAgICAgICAgY3R4LmxpbmVUbyhsYXlvdXQucnVsZXJXaWR0aCwgeSk7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDE1LCA3NiwgMTE3LCAwLjIyKSc7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSAxO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8obGF5b3V0LnJ1bGVyV2lkdGggLSA0LCB5KTtcbiAgICAgICAgY3R4LmxpbmVUbyhsYXlvdXQucnVsZXJXaWR0aCwgeSk7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIH1cblxuICAgICAgLy8gU2hvdyBsYWJlbCBmb3IgbmF0dXJhbCBub3Rlcywgb3Igd2hlbmV2ZXIgaXQncyB0aGUgdGFyZ2V0L2N1cnJlbnQgc2hhcnAgbm90ZVxuICAgICAgY29uc3Qgc2hvd0xhYmVsID0gbmF0dXJhbCB8fCBpc1RhcmdldCB8fCBpc0N1cnJlbnQgfHwgaXNDb3VudGRvd25SZWY7XG4gICAgICBpZiAoc2hvd0xhYmVsKSB7XG4gICAgICAgIGNvbnN0IGxhYmVsID0gbWlkaVRvTm90ZU5hbWUobWlkaSk7XG4gICAgICAgIGlmIChpc1RhcmdldCB8fCBpc0NvdW50ZG93blJlZikge1xuICAgICAgICAgIGN0eC5maWxsU3R5bGUgPSAnIzAwNzc5OSc7XG4gICAgICAgICAgdGhpcy5yb3VuZFJlY3QoY3R4LCA0LCB5IC0gOSwgbGF5b3V0LnJ1bGVyV2lkdGggLSAxMCwgMTgsIDYpO1xuICAgICAgICAgIGN0eC5maWxsKCk7XG4gICAgICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjRkZGRkZGJztcbiAgICAgICAgICBjdHguZmlsbFRleHQobGFiZWwsIGxheW91dC5ydWxlcldpZHRoIC0gOSwgeSArIDAuNSk7XG4gICAgICAgIH0gZWxzZSBpZiAoaXNDdXJyZW50KSB7XG4gICAgICAgICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDIzOSwgMzUsIDYwLCAwLjkpJztcbiAgICAgICAgICBjdHguZmlsbFRleHQobGFiZWwsIGxheW91dC5ydWxlcldpZHRoIC0gOSwgeSArIDAuNSk7XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDEyLCA3NCwgMTEwLCAwLjcyKSc7XG4gICAgICAgICAgY3R4LmZpbGxUZXh0KGxhYmVsLCBsYXlvdXQucnVsZXJXaWR0aCAtIDksIHkgKyAwLjUpO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuXG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd1BpcGVzKHN0YXRlOiBSZW5kZXJDb250ZXh0U3RhdGUpOiB2b2lkIHtcbiAgICBjb25zdCB7IGN0eCB9ID0gdGhpcztcbiAgICBjb25zdCB7IHBpcGVzLCBsYXlvdXQsIG9jdGF2ZSwgdGFyZ2V0UGlwZSB9ID0gc3RhdGU7XG5cbiAgICBmb3IgKGNvbnN0IHBpcGUgb2YgcGlwZXMpIHtcbiAgICAgIGNvbnN0IGdhcENlbnRlclkgPSBzZW1pdG9uZVRvWShwaXBlLnRhcmdldFNlbWl0b25lLCBsYXlvdXQpO1xuICAgICAgY29uc3QgZ2FwVG9wID0gZ2FwQ2VudGVyWSAtIGxheW91dC5nYXBIYWxmSGVpZ2h0O1xuICAgICAgY29uc3QgZ2FwQm90dG9tID0gZ2FwQ2VudGVyWSArIGxheW91dC5nYXBIYWxmSGVpZ2h0O1xuXG4gICAgICBjb25zdCBwYWxldHRlID0gcGlwZS5jbGVhcmVkXG4gICAgICAgID8ge1xuICAgICAgICAgICAgYm9keTogJyMyMkM1NUUnLFxuICAgICAgICAgICAgaGlnaGxpZ2h0OiAnIzdDRThBNScsXG4gICAgICAgICAgICBzaGFkb3c6ICcjMTZBMzRBJyxcbiAgICAgICAgICAgIHN0cm9rZTogJyMxNDUzMkQnLFxuICAgICAgICAgIH1cbiAgICAgICAgOiB7XG4gICAgICAgICAgICBib2R5OiAnIzAwQzhFOCcsXG4gICAgICAgICAgICBoaWdobGlnaHQ6ICcjNkJGMEZGJyxcbiAgICAgICAgICAgIHNoYWRvdzogJyMwMDk2QjgnLFxuICAgICAgICAgICAgc3Ryb2tlOiAnIzAwNUY3NScsXG4gICAgICAgICAgfTtcblxuICAgICAgY29uc3QgY2FwSGVpZ2h0ID0gTWF0aC5tYXgoMTgsIE1hdGgubWluKDI2LCBsYXlvdXQucGlwZVdpZHRoICogMC40KSk7XG4gICAgICBjb25zdCBjYXBPdmVyaGFuZyA9IDU7XG5cbiAgICAgIC8vIFRvcCBwaXBlXG4gICAgICBpZiAoZ2FwVG9wID4gMCkge1xuICAgICAgICB0aGlzLmRyYXdQaXBlU2VnbWVudChcbiAgICAgICAgICBwaXBlLngsXG4gICAgICAgICAgLTQsXG4gICAgICAgICAgcGlwZS53aWR0aCxcbiAgICAgICAgICBnYXBUb3AgKyA0LFxuICAgICAgICAgIGNhcEhlaWdodCxcbiAgICAgICAgICBjYXBPdmVyaGFuZyxcbiAgICAgICAgICAndG9wJyxcbiAgICAgICAgICBwYWxldHRlLFxuICAgICAgICApO1xuICAgICAgfVxuXG4gICAgICAvLyBCb3R0b20gcGlwZVxuICAgICAgaWYgKGdhcEJvdHRvbSA8IGxheW91dC5oZWlnaHQpIHtcbiAgICAgICAgdGhpcy5kcmF3UGlwZVNlZ21lbnQoXG4gICAgICAgICAgcGlwZS54LFxuICAgICAgICAgIGdhcEJvdHRvbSxcbiAgICAgICAgICBwaXBlLndpZHRoLFxuICAgICAgICAgIGxheW91dC5oZWlnaHQgLSBnYXBCb3R0b20gKyA0LFxuICAgICAgICAgIGNhcEhlaWdodCxcbiAgICAgICAgICBjYXBPdmVyaGFuZyxcbiAgICAgICAgICAnYm90dG9tJyxcbiAgICAgICAgICBwYWxldHRlLFxuICAgICAgICApO1xuICAgICAgfVxuXG4gICAgICAvLyBUYXJnZXQgbm90ZSBiYWRnZSBvbiB1bmNsZWFyZWQgcGlwZXMgKHBpdGNoIGNsYXNzIG9ubHksIG5vIG9jdGF2ZSBudW1iZXIpXG4gICAgICBpZiAoIXBpcGUuY2xlYXJlZCkge1xuICAgICAgICBjb25zdCBub3RlTmFtZSA9IG1pZGlUb1BpdGNoQ2xhc3Mob2N0YXZlLnJvb3RNaWRpICsgcGlwZS50YXJnZXRTZW1pdG9uZSk7XG4gICAgICAgIGNvbnN0IGlzUHJpbWFyeSA9IHRhcmdldFBpcGU/LmlkID09PSBwaXBlLmlkO1xuICAgICAgICB0aGlzLmRyYXdQaXBlR29hbEJhZGdlKFxuICAgICAgICAgIHBpcGUueCArIHBpcGUud2lkdGggLyAyLFxuICAgICAgICAgIGdhcENlbnRlclksXG4gICAgICAgICAgbm90ZU5hbWUsXG4gICAgICAgICAgaXNQcmltYXJ5LFxuICAgICAgICAgIGxheW91dC5jb21wYWN0LFxuICAgICAgICApO1xuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgZHJhd1BpcGVTZWdtZW50KFxuICAgIHg6IG51bWJlcixcbiAgICB5OiBudW1iZXIsXG4gICAgdzogbnVtYmVyLFxuICAgIGg6IG51bWJlcixcbiAgICBjYXBIOiBudW1iZXIsXG4gICAgb3Zlcmhhbmc6IG51bWJlcixcbiAgICBzaWRlOiAndG9wJyB8ICdib3R0b20nLFxuICAgIHBhbGV0dGU6IHsgYm9keTogc3RyaW5nOyBoaWdobGlnaHQ6IHN0cmluZzsgc2hhZG93OiBzdHJpbmc7IHN0cm9rZTogc3RyaW5nIH0sXG4gICk6IHZvaWQge1xuICAgIGNvbnN0IHsgY3R4IH0gPSB0aGlzO1xuICAgIGlmIChoIDw9IDApIHJldHVybjtcblxuICAgIGNvbnN0IGFjdHVhbENhcEggPSBNYXRoLm1pbihjYXBILCBoKTtcbiAgICBjb25zdCBib2R5WCA9IHg7XG4gICAgY29uc3QgYm9keVcgPSB3O1xuXG4gICAgLy8gTWFpbiBzaGFmdFxuICAgIGN0eC5maWxsU3R5bGUgPSBwYWxldHRlLmJvZHk7XG4gICAgY3R4LmZpbGxSZWN0KGJvZHlYLCB5LCBib2R5VywgaCk7XG5cbiAgICAvLyBDbGVhbiB2ZWN0b3Igc3BlY3VsYXIgc3RyaXBlIChsZWZ0KSBhbmQgc2hhZGUgc3RyaXBlIChyaWdodClcbiAgICBjdHguZmlsbFN0eWxlID0gcGFsZXR0ZS5oaWdobGlnaHQ7XG4gICAgY3R4LmZpbGxSZWN0KGJvZHlYICsgYm9keVcgKiAwLjE0LCB5LCBib2R5VyAqIDAuMTgsIGgpO1xuICAgIGN0eC5maWxsU3R5bGUgPSBwYWxldHRlLnNoYWRvdztcbiAgICBjdHguZmlsbFJlY3QoYm9keVggKyBib2R5VyAqIDAuNzQsIHksIGJvZHlXICogMC4yMiwgaCk7XG5cbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBwYWxldHRlLnN0cm9rZTtcbiAgICBjdHgubGluZVdpZHRoID0gMi41O1xuICAgIGN0eC5zdHJva2VSZWN0KGJvZHlYLCB5LCBib2R5VywgaCk7XG5cbiAgICAvLyBGbGFuZ2VkIGxpcCBjYXBcbiAgICBjb25zdCBjYXBYID0geCAtIG92ZXJoYW5nO1xuICAgIGNvbnN0IGNhcFcgPSB3ICsgb3ZlcmhhbmcgKiAyO1xuICAgIGNvbnN0IGNhcFkgPSBzaWRlID09PSAndG9wJyA/IHkgKyBoIC0gYWN0dWFsQ2FwSCA6IHk7XG5cbiAgICBjdHguZmlsbFN0eWxlID0gcGFsZXR0ZS5ib2R5O1xuICAgIHRoaXMucm91bmRSZWN0KGN0eCwgY2FwWCwgY2FwWSwgY2FwVywgYWN0dWFsQ2FwSCwgNSk7XG4gICAgY3R4LmZpbGwoKTtcblxuICAgIGN0eC5zYXZlKCk7XG4gICAgdGhpcy5yb3VuZFJlY3QoY3R4LCBjYXBYLCBjYXBZLCBjYXBXLCBhY3R1YWxDYXBILCA1KTtcbiAgICBjdHguY2xpcCgpO1xuICAgIGN0eC5maWxsU3R5bGUgPSBwYWxldHRlLmhpZ2hsaWdodDtcbiAgICBjdHguZmlsbFJlY3QoY2FwWCArIGNhcFcgKiAwLjEyLCBjYXBZLCBjYXBXICogMC4xOCwgYWN0dWFsQ2FwSCk7XG4gICAgY3R4LmZpbGxTdHlsZSA9IHBhbGV0dGUuc2hhZG93O1xuICAgIGN0eC5maWxsUmVjdChjYXBYICsgY2FwVyAqIDAuNzYsIGNhcFksIGNhcFcgKiAwLjIsIGFjdHVhbENhcEgpO1xuICAgIGN0eC5yZXN0b3JlKCk7XG5cbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBwYWxldHRlLnN0cm9rZTtcbiAgICBjdHgubGluZVdpZHRoID0gMi41O1xuICAgIHRoaXMucm91bmRSZWN0KGN0eCwgY2FwWCwgY2FwWSwgY2FwVywgYWN0dWFsQ2FwSCwgNSk7XG4gICAgY3R4LnN0cm9rZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3UGlwZUdvYWxCYWRnZShcbiAgICBjeDogbnVtYmVyLFxuICAgIGN5OiBudW1iZXIsXG4gICAgbm90ZU5hbWU6IHN0cmluZyxcbiAgICBpc1ByaW1hcnk6IGJvb2xlYW4sXG4gICAgY29tcGFjdDogYm9vbGVhbixcbiAgKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgY3R4LnNhdmUoKTtcblxuICAgIGNvbnN0IGZvbnRTaXplID0gY29tcGFjdCA/IDEzIDogMTU7XG4gICAgY3R4LmZvbnQgPSBgNzAwICR7Zm9udFNpemV9cHggXCJWYXJlbGEgUm91bmRcIiwgc2Fucy1zZXJpZmA7XG4gICAgY29uc3QgdGV4dFcgPSBjdHgubWVhc3VyZVRleHQobm90ZU5hbWUpLndpZHRoO1xuICAgIGNvbnN0IHBpbGxXID0gTWF0aC5tYXgoY29tcGFjdCA/IDM2IDogNDIsIHRleHRXICsgMTQpO1xuICAgIGNvbnN0IHBpbGxIID0gY29tcGFjdCA/IDIyIDogMjU7XG5cbiAgICBjdHguZ2xvYmFsQWxwaGEgPSBpc1ByaW1hcnkgPyAwLjk2IDogMC43MjtcbiAgICBjdHguZmlsbFN0eWxlID0gaXNQcmltYXJ5ID8gJyMwQzRBNkUnIDogJ3JnYmEoMTIsIDc0LCAxMTAsIDAuNzUpJztcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIGN4IC0gcGlsbFcgLyAyLCBjeSAtIHBpbGxIIC8gMiwgcGlsbFcsIHBpbGxILCBwaWxsSCAvIDIpO1xuICAgIGN0eC5maWxsKCk7XG5cbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBpc1ByaW1hcnkgPyAnI0ZGRkZGRicgOiAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjYpJztcbiAgICBjdHgubGluZVdpZHRoID0gaXNQcmltYXJ5ID8gMiA6IDEuNTtcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIGN4IC0gcGlsbFcgLyAyLCBjeSAtIHBpbGxIIC8gMiwgcGlsbFcsIHBpbGxILCBwaWxsSCAvIDIpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIGN0eC5maWxsU3R5bGUgPSAnI0ZGRkZGRic7XG4gICAgY3R4LnRleHRBbGlnbiA9ICdjZW50ZXInO1xuICAgIGN0eC50ZXh0QmFzZWxpbmUgPSAnbWlkZGxlJztcbiAgICBjdHguZmlsbFRleHQobm90ZU5hbWUsIGN4LCBjeSArIDAuNSk7XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuICB9XG5cbiAgLyoqXG4gICAqIEN1dGUgcmVkIGNhcmRpbmFsIGJpcmQgdmVjdG9yIGFydCB3aXRoIGEgY3Jpc3AgY3Jvc3Mgc3ltYm9sIG9uIGl0cyB3aW5nLlxuICAgKi9cbiAgcHJpdmF0ZSBkcmF3Q2FyZGluYWwoc3RhdGU6IFJlbmRlckNvbnRleHRTdGF0ZSk6IHZvaWQge1xuICAgIGNvbnN0IHsgY3R4IH0gPSB0aGlzO1xuICAgIGNvbnN0IHsgYmlyZCwgbGF5b3V0IH0gPSBzdGF0ZTtcbiAgICBjb25zdCBzY2FsZSA9IGxheW91dC5iaXJkVmlzdWFsU2NhbGU7XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC50cmFuc2xhdGUoYmlyZC54LCBiaXJkLnkpO1xuICAgIGN0eC5yb3RhdGUoYmlyZC50aWx0KTtcbiAgICBjdHguc2NhbGUoc2NhbGUsIHNjYWxlKTtcblxuICAgIC8vIFRhaWwgZmVhdGhlcnMgKGxlZnQpXG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjQjkxQzFDJztcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAnIzdGMUQxRCc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDI7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oLTE4LCAtMik7XG4gICAgY3R4LmxpbmVUbygtMzQsIC05KTtcbiAgICBjdHgubGluZVRvKC0zMCwgMCk7XG4gICAgY3R4LmxpbmVUbygtMzUsIDgpO1xuICAgIGN0eC5saW5lVG8oLTE3LCA3KTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAvLyBQbHVtcCBjYXJkaW5hbCBib2R5XG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjRUYyMzNDJztcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAnIzdGMUQxRCc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDIuNDtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4LmVsbGlwc2UoMCwgMSwgMjEsIDE3LCAwLCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAvLyBTb2Z0IGJyaWdodCBiZWxseSBoaWdobGlnaHRcbiAgICBjdHguZmlsbFN0eWxlID0gJyNGRjZCN0EnO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguZWxsaXBzZSgyLCA2LCAxMiwgOCwgLTAuMSwgMCwgTWF0aC5QSSAqIDIpO1xuICAgIGN0eC5maWxsKCk7XG5cbiAgICAvLyBJY29uaWMgcG9pbnRlZCBjYXJkaW5hbCBjcmVzdFxuICAgIGN0eC5maWxsU3R5bGUgPSAnI0VGMjMzQyc7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gJyM3RjFEMUQnO1xuICAgIGN0eC5saW5lV2lkdGggPSAyLjI7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oLTgsIC0xNCk7XG4gICAgY3R4LnF1YWRyYXRpY0N1cnZlVG8oLTUsIC0yOCwgMywgLTI3KTtcbiAgICBjdHgucXVhZHJhdGljQ3VydmVUbygyLCAtMTksIDgsIC0xNSk7XG4gICAgY3R4LmNsb3NlUGF0aCgpO1xuICAgIGN0eC5maWxsKCk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgLy8gSWNvbmljIGJsYWNrIGNhcmRpbmFsIGZhY2UgbWFza1xuICAgIGN0eC5maWxsU3R5bGUgPSAnIzFFMUIxOCc7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oNiwgLTEwKTtcbiAgICBjdHgucXVhZHJhdGljQ3VydmVUbygxOCwgLTksIDIwLCAwKTtcbiAgICBjdHgucXVhZHJhdGljQ3VydmVUbygxOCwgOSwgOCwgOCk7XG4gICAgY3R4LnF1YWRyYXRpY0N1cnZlVG8oNCwgMiwgNiwgLTEwKTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgY3R4LmZpbGwoKTtcblxuICAgIC8vIFdhcm0gb3JhbmdlIGNhcmRpbmFsIGJlYWtcbiAgICBjdHguZmlsbFN0eWxlID0gJyNGRjlGMUMnO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjOUEzNDEyJztcbiAgICBjdHgubGluZVdpZHRoID0gMS44O1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHgubW92ZVRvKDE4LCAtNSk7XG4gICAgY3R4LmxpbmVUbygzMSwgMCk7XG4gICAgY3R4LmxpbmVUbygxOCwgNCk7XG4gICAgY3R4LmNsb3NlUGF0aCgpO1xuICAgIGN0eC5maWxsKCk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgLy8gTG93ZXIgYmVhayBhY2NlbnRcbiAgICBjdHguZmlsbFN0eWxlID0gJyNFMDdBMDAnO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHgubW92ZVRvKDE4LCAxKTtcbiAgICBjdHgubGluZVRvKDI3LCAxKTtcbiAgICBjdHgubGluZVRvKDE4LCA1KTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgY3R4LmZpbGwoKTtcblxuICAgIC8vIEV4cHJlc3NpdmUgZXllIHdpdGggY3Jpc3Agd2hpdGUgY2F0Y2hsaWdodFxuICAgIGN0eC5maWxsU3R5bGUgPSAnI0ZGRkZGRic7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5hcmMoMTEsIC00LCA0LjUsIDAsIE1hdGguUEkgKiAyKTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjMTExODI3JztcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4LmFyYygxMi4yLCAtNCwgMi41LCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LmZpbGwoKTtcblxuICAgIGN0eC5maWxsU3R5bGUgPSAnI0ZGRkZGRic7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5hcmMoMTMuMSwgLTUuMSwgMS4wLCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LmZpbGwoKTtcblxuICAgIC8vIEFuaW1hdGVkIHdpbmcgd2l0aCBjcmlzcCBjcm9zcyBzeW1ib2wgKCspXG4gICAgY29uc3QgZmxhcEFuZ2xlID0gTWF0aC5zaW4oYmlyZC53aW5nUGhhc2UpICogMC4zMjtcbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC50cmFuc2xhdGUoLTMsIDIpO1xuICAgIGN0eC5yb3RhdGUoZmxhcEFuZ2xlKTtcblxuICAgIGN0eC5maWxsU3R5bGUgPSAnI0M4MUUzMic7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gJyM3RjFEMUQnO1xuICAgIGN0eC5saW5lV2lkdGggPSAyO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguZWxsaXBzZSgtMywgMiwgMTMsIDkuNSwgLTAuMTgsIDAsIE1hdGguUEkgKiAyKTtcbiAgICBjdHguZmlsbCgpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIC8vIENyaXNwIHdoaXRlIGNyb3NzIHN5bWJvbCBvbiB0aGUgd2luZ1xuICAgIGN0eC5maWxsU3R5bGUgPSAnI0ZGRkZGRic7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gJyM3RjFEMUQnO1xuICAgIGN0eC5saW5lV2lkdGggPSAwLjg7XG4gICAgY29uc3QgY3Jvc3NDeCA9IC0zLjU7XG4gICAgY29uc3QgY3Jvc3NDeSA9IDIuMjtcbiAgICBjb25zdCBhcm1MZW4gPSA1LjY7XG4gICAgY29uc3QgYXJtVGhpY2sgPSAyLjY7XG5cbiAgICAvLyBEcmF3IHVuaWZpZWQgY3Jvc3Mgc2lsaG91ZXR0ZVxuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHgubW92ZVRvKGNyb3NzQ3ggLSBhcm1UaGljayAvIDIsIGNyb3NzQ3kgLSBhcm1MZW4pO1xuICAgIGN0eC5saW5lVG8oY3Jvc3NDeCArIGFybVRoaWNrIC8gMiwgY3Jvc3NDeSAtIGFybUxlbik7XG4gICAgY3R4LmxpbmVUbyhjcm9zc0N4ICsgYXJtVGhpY2sgLyAyLCBjcm9zc0N5IC0gYXJtVGhpY2sgLyAyKTtcbiAgICBjdHgubGluZVRvKGNyb3NzQ3ggKyBhcm1MZW4sIGNyb3NzQ3kgLSBhcm1UaGljayAvIDIpO1xuICAgIGN0eC5saW5lVG8oY3Jvc3NDeCArIGFybUxlbiwgY3Jvc3NDeSArIGFybVRoaWNrIC8gMik7XG4gICAgY3R4LmxpbmVUbyhjcm9zc0N4ICsgYXJtVGhpY2sgLyAyLCBjcm9zc0N5ICsgYXJtVGhpY2sgLyAyKTtcbiAgICBjdHgubGluZVRvKGNyb3NzQ3ggKyBhcm1UaGljayAvIDIsIGNyb3NzQ3kgKyBhcm1MZW4pO1xuICAgIGN0eC5saW5lVG8oY3Jvc3NDeCAtIGFybVRoaWNrIC8gMiwgY3Jvc3NDeSArIGFybUxlbik7XG4gICAgY3R4LmxpbmVUbyhjcm9zc0N4IC0gYXJtVGhpY2sgLyAyLCBjcm9zc0N5ICsgYXJtVGhpY2sgLyAyKTtcbiAgICBjdHgubGluZVRvKGNyb3NzQ3ggLSBhcm1MZW4sIGNyb3NzQ3kgKyBhcm1UaGljayAvIDIpO1xuICAgIGN0eC5saW5lVG8oY3Jvc3NDeCAtIGFybUxlbiwgY3Jvc3NDeSAtIGFybVRoaWNrIC8gMik7XG4gICAgY3R4LmxpbmVUbyhjcm9zc0N4IC0gYXJtVGhpY2sgLyAyLCBjcm9zc0N5IC0gYXJtVGhpY2sgLyAyKTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdCaXJkTm90ZUJhZGdlKHN0YXRlOiBSZW5kZXJDb250ZXh0U3RhdGUpOiB2b2lkIHtcbiAgICBjb25zdCB7IGN0eCB9ID0gdGhpcztcbiAgICBjb25zdCB7IGJpcmQsIGN1cnJlbnROb3RlLCB0YXJnZXRQaXBlLCBsYXlvdXQgfSA9IHN0YXRlO1xuICAgIGlmICghY3VycmVudE5vdGUpIHJldHVybjtcblxuICAgIGNvbnN0IGlzTWF0Y2hlZCA9XG4gICAgICB0YXJnZXRQaXBlICE9PSBudWxsICYmIE1hdGguYWJzKGJpcmQuc2VtaXRvbmUgLSB0YXJnZXRQaXBlLnRhcmdldFNlbWl0b25lKSA8PSAwLjQ4O1xuXG4gICAgY29uc3QgYmFkZ2VYID0gYmlyZC54O1xuICAgIGNvbnN0IGJhZGdlWSA9IE1hdGgubWF4KGxheW91dC5wbGF5VG9wIC0gNCwgYmlyZC55IC0gMzAgKiBsYXlvdXQuYmlyZFZpc3VhbFNjYWxlIC0gMTApO1xuXG4gICAgY3R4LnNhdmUoKTtcbiAgICBjb25zdCBmb250U2l6ZSA9IGxheW91dC5jb21wYWN0ID8gMTIgOiAxMztcbiAgICBjdHguZm9udCA9IGA3MDAgJHtmb250U2l6ZX1weCBcIlZhcmVsYSBSb3VuZFwiLCBzYW5zLXNlcmlmYDtcbiAgICBjb25zdCB0ZXh0VyA9IGN0eC5tZWFzdXJlVGV4dChjdXJyZW50Tm90ZSkud2lkdGg7XG4gICAgY29uc3QgcGlsbFcgPSBNYXRoLm1heCgzNiwgdGV4dFcgKyAxNCk7XG4gICAgY29uc3QgcGlsbEggPSAyMTtcblxuICAgIGN0eC5maWxsU3R5bGUgPSBpc01hdGNoZWQgPyAnIzE2QTM0QScgOiAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjkyKSc7XG4gICAgdGhpcy5yb3VuZFJlY3QoY3R4LCBiYWRnZVggLSBwaWxsVyAvIDIsIGJhZGdlWSAtIHBpbGxIIC8gMiwgcGlsbFcsIHBpbGxILCAxMC41KTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgY3R4LnN0cm9rZVN0eWxlID0gaXNNYXRjaGVkID8gJyMxNDUzMkQnIDogJyMwMzY5QTEnO1xuICAgIGN0eC5saW5lV2lkdGggPSAxLjg7XG4gICAgdGhpcy5yb3VuZFJlY3QoY3R4LCBiYWRnZVggLSBwaWxsVyAvIDIsIGJhZGdlWSAtIHBpbGxIIC8gMiwgcGlsbFcsIHBpbGxILCAxMC41KTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICBjdHguZmlsbFN0eWxlID0gaXNNYXRjaGVkID8gJyNGRkZGRkYnIDogJyMwQzRBNkUnO1xuICAgIGN0eC50ZXh0QWxpZ24gPSAnY2VudGVyJztcbiAgICBjdHgudGV4dEJhc2VsaW5lID0gJ21pZGRsZSc7XG4gICAgY3R4LmZpbGxUZXh0KGN1cnJlbnROb3RlLCBiYWRnZVgsIGJhZGdlWSArIDAuNSk7XG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd0NvdW50ZG93bihzdGF0ZTogUmVuZGVyQ29udGV4dFN0YXRlKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgY29uc3QgeyBsYXlvdXQsIGNvdW50ZG93blZhbHVlLCBjb3VudGRvd25GcmFjLCBvY3RhdmUgfSA9IHN0YXRlO1xuICAgIGlmIChjb3VudGRvd25WYWx1ZSA8PSAwKSByZXR1cm47XG5cbiAgICBjb25zdCBjeCA9IGxheW91dC53aWR0aCAvIDI7XG4gICAgY29uc3QgY3kgPSBsYXlvdXQuaGVpZ2h0ICogMC40NDtcbiAgICBjb25zdCBwdWxzZSA9IDEgKyAoMSAtIE1hdGgubWluKDEsIGNvdW50ZG93bkZyYWMgKiAyLjUpKSAqIDAuMjI7XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC50cmFuc2xhdGUoY3gsIGN5KTtcbiAgICBjdHguc2NhbGUocHVsc2UsIHB1bHNlKTtcblxuICAgIGNvbnN0IG51bVNpemUgPSBsYXlvdXQuY29tcGFjdCA/IDg0IDogMTEyO1xuICAgIGN0eC5mb250ID0gYDQwMCAke251bVNpemV9cHggXCJMaWxpdGEgT25lXCIsIHNhbnMtc2VyaWZgO1xuICAgIGN0eC50ZXh0QWxpZ24gPSAnY2VudGVyJztcbiAgICBjdHgudGV4dEJhc2VsaW5lID0gJ21pZGRsZSc7XG5cbiAgICBjdHgubGluZVdpZHRoID0gMTA7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gJyMwQzRBNkUnO1xuICAgIGN0eC5saW5lSm9pbiA9ICdyb3VuZCc7XG4gICAgY3R4LnN0cm9rZVRleHQoU3RyaW5nKGNvdW50ZG93blZhbHVlKSwgMCwgMCk7XG5cbiAgICBjdHguZmlsbFN0eWxlID0gJyNGRkZGRkYnO1xuICAgIGN0eC5maWxsVGV4dChTdHJpbmcoY291bnRkb3duVmFsdWUpLCAwLCAwKTtcbiAgICBjdHgucmVzdG9yZSgpO1xuXG4gICAgLy8gUmVmZXJlbmNlIHBpdGNoIGNhcHRpb24gdW5kZXJuZWF0aFxuICAgIGNvbnN0IHJlZk5vdGUgPSBtaWRpVG9Ob3RlTmFtZShvY3RhdmUucm9vdE1pZGkpO1xuICAgIGNvbnN0IGxhYmVsID0gYFJlZmVyZW5jZSBQaXRjaDogJHtyZWZOb3RlfWA7XG4gICAgY3R4LnNhdmUoKTtcbiAgICBjdHguZm9udCA9IGA3MDAgJHtsYXlvdXQuY29tcGFjdCA/IDE0IDogMTZ9cHggXCJWYXJlbGEgUm91bmRcIiwgc2Fucy1zZXJpZmA7XG4gICAgY29uc3QgdyA9IGN0eC5tZWFzdXJlVGV4dChsYWJlbCkud2lkdGggKyAyODtcbiAgICBjb25zdCBoID0gMzQ7XG4gICAgY29uc3QgcHkgPSBjeSArIChsYXlvdXQuY29tcGFjdCA/IDY0IDogODQpO1xuXG4gICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDEyLCA3NCwgMTEwLCAwLjg1KSc7XG4gICAgdGhpcy5yb3VuZFJlY3QoY3R4LCBjeCAtIHcgLyAyLCBweSAtIGggLyAyLCB3LCBoLCAxNyk7XG4gICAgY3R4LmZpbGwoKTtcblxuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuNzUpJztcbiAgICBjdHgubGluZVdpZHRoID0gMjtcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIGN4IC0gdyAvIDIsIHB5IC0gaCAvIDIsIHcsIGgsIDE3KTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICBjdHguZmlsbFN0eWxlID0gJyNGRkZGRkYnO1xuICAgIGN0eC50ZXh0QWxpZ24gPSAnY2VudGVyJztcbiAgICBjdHgudGV4dEJhc2VsaW5lID0gJ21pZGRsZSc7XG4gICAgY3R4LmZpbGxUZXh0KGxhYmVsLCBjeCwgcHkgKyAwLjUpO1xuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdTY29yZUNvdW50ZXIoc3RhdGU6IFJlbmRlckNvbnRleHRTdGF0ZSk6IHZvaWQge1xuICAgIGNvbnN0IHsgY3R4IH0gPSB0aGlzO1xuICAgIGNvbnN0IHsgbGF5b3V0LCBzY29yZSB9ID0gc3RhdGU7XG5cbiAgICBjb25zdCB0ZXh0ID0gU3RyaW5nKHNjb3JlKTtcbiAgICBjdHguc2F2ZSgpO1xuICAgIGNvbnN0IGZvbnRTaXplID0gbGF5b3V0LmNvbXBhY3QgPyAyOCA6IDM0O1xuICAgIGN0eC5mb250ID0gYDQwMCAke2ZvbnRTaXplfXB4IFwiTGlsaXRhIE9uZVwiLCBzYW5zLXNlcmlmYDtcbiAgICBjb25zdCB0ZXh0VyA9IGN0eC5tZWFzdXJlVGV4dCh0ZXh0KS53aWR0aDtcblxuICAgIGNvbnN0IHBpbGxXID0gTWF0aC5tYXgobGF5b3V0LmNvbXBhY3QgPyA1OCA6IDcwLCB0ZXh0VyArIDMwKTtcbiAgICBjb25zdCBwaWxsSCA9IGxheW91dC5jb21wYWN0ID8gNDIgOiA0ODtcbiAgICBjb25zdCByaWdodE1hcmdpbiA9IGxheW91dC5jb21wYWN0ID8gMTQgOiAyMDtcbiAgICBjb25zdCB0b3BNYXJnaW4gPSBsYXlvdXQuY29tcGFjdCA/IDEyIDogMTY7XG4gICAgY29uc3QgeCA9IGxheW91dC53aWR0aCAtIHJpZ2h0TWFyZ2luIC0gcGlsbFc7XG4gICAgY29uc3QgeSA9IHRvcE1hcmdpbjtcblxuICAgIC8vIENsZWFuIGZyb3N0ZWQgd2hpdGUgYmFja2luZyBmb3IgY3Jpc3AgcmVhZGFiaWxpdHkgb3ZlciBza3kgYW5kIGNsb3Vkc1xuICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjkpJztcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIHgsIHksIHBpbGxXLCBwaWxsSCwgMTQpO1xuICAgIGN0eC5maWxsKCk7XG5cbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAnIzAzNjlBMSc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDIuNTtcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIHgsIHksIHBpbGxXLCBwaWxsSCwgMTQpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIGN0eC5maWxsU3R5bGUgPSAnIzBDNEE2RSc7XG4gICAgY3R4LnRleHRBbGlnbiA9ICdjZW50ZXInO1xuICAgIGN0eC50ZXh0QmFzZWxpbmUgPSAnbWlkZGxlJztcbiAgICBjdHguZmlsbFRleHQodGV4dCwgeCArIHBpbGxXIC8gMiwgeSArIHBpbGxIIC8gMiArIDEpO1xuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICBwcml2YXRlIHJvdW5kUmVjdChcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICB4OiBudW1iZXIsXG4gICAgeTogbnVtYmVyLFxuICAgIHc6IG51bWJlcixcbiAgICBoOiBudW1iZXIsXG4gICAgcjogbnVtYmVyLFxuICApOiB2b2lkIHtcbiAgICBjb25zdCByYWRpdXMgPSBNYXRoLm1pbihyLCB3IC8gMiwgaCAvIDIpO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHgubW92ZVRvKHggKyByYWRpdXMsIHkpO1xuICAgIGN0eC5hcmNUbyh4ICsgdywgeSwgeCArIHcsIHkgKyBoLCByYWRpdXMpO1xuICAgIGN0eC5hcmNUbyh4ICsgdywgeSArIGgsIHgsIHkgKyBoLCByYWRpdXMpO1xuICAgIGN0eC5hcmNUbyh4LCB5ICsgaCwgeCwgeSwgcmFkaXVzKTtcbiAgICBjdHguYXJjVG8oeCwgeSwgeCArIHcsIHksIHJhZGl1cyk7XG4gICAgY3R4LmNsb3NlUGF0aCgpO1xuICB9XG59XG4iLCAiaW1wb3J0IHsgbG9hZFN0YXRlLCByZWdpc3RlckF1dG9TYXZlLCBzYXZlU3RhdGUgfSBmcm9tICdAcGlsbG93Zm9ydC93ZWIta2l0L3BsYXRmb3JtJztcbmltcG9ydCB7IFBpdGNoRGV0ZWN0b3IgfSBmcm9tICcuL3BpdGNoRGV0ZWN0b3InO1xuaW1wb3J0IHsgY29tcHV0ZUxheW91dCwgR2FtZVJlbmRlcmVyLCBMYXlvdXRNZXRyaWNzLCBzZW1pdG9uZVRvWSwgeVRvU2VtaXRvbmUgfSBmcm9tICcuL3JlbmRlcmVyJztcbmltcG9ydCB7IFNvdW5kTWFuYWdlciB9IGZyb20gJy4vc291bmQnO1xuaW1wb3J0IHtcbiAgQmlyZFN0YXRlLFxuICBDbG91ZCxcbiAgREVGQVVMVF9TQVZFRF9EQVRBLFxuICBHYW1lUHVibGljU3RhdGUsXG4gIEdhbWVTY3JlZW4sXG4gIGdldE9jdGF2ZUJ5SWQsXG4gIE1pY1N0YXR1cyxcbiAgbWlkaVRvTm90ZU5hbWUsXG4gIE9jdGF2ZVJhbmdlLFxuICBQaXBlLFxuICBTYXZlZERhdGEsXG59IGZyb20gJy4vdHlwZXMnO1xuXG5leHBvcnQgaW50ZXJmYWNlIEdhbWVVaUNhbGxiYWNrcyB7XG4gIG9uU3RhdGVDaGFuZ2Uoc3RhdGU6IEdhbWVQdWJsaWNTdGF0ZSk6IHZvaWQ7XG59XG5cbmV4cG9ydCBjbGFzcyBQaXRjaFdpbmdHYW1lIHtcbiAgcHJpdmF0ZSBjYW52YXM6IEhUTUxDYW52YXNFbGVtZW50O1xuICBwcml2YXRlIGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJEO1xuICBwcml2YXRlIHJlbmRlcmVyOiBHYW1lUmVuZGVyZXI7XG4gIHByaXZhdGUgc291bmQ6IFNvdW5kTWFuYWdlcjtcbiAgcHJpdmF0ZSBwaXRjaERldGVjdG9yOiBQaXRjaERldGVjdG9yO1xuICBwcml2YXRlIGNhbGxiYWNrczogR2FtZVVpQ2FsbGJhY2tzO1xuXG4gIHByaXZhdGUgbGF5b3V0OiBMYXlvdXRNZXRyaWNzO1xuICBwcml2YXRlIHNjcmVlbjogR2FtZVNjcmVlbiA9ICd0aXRsZSc7XG4gIHByaXZhdGUgb2N0YXZlOiBPY3RhdmVSYW5nZSA9IGdldE9jdGF2ZUJ5SWQoREVGQVVMVF9TQVZFRF9EQVRBLnNlbGVjdGVkT2N0YXZlSWQpO1xuICBwcml2YXRlIHNjb3JlID0gMDtcbiAgcHJpdmF0ZSBoaWdoU2NvcmUgPSAwO1xuICBwcml2YXRlIHNob3dOb3RlUmFpbCA9IERFRkFVTFRfU0FWRURfREFUQS5zaG93Tm90ZVJhaWw7XG4gIHByaXZhdGUgY2xpY2tUb0RyYWcgPSBERUZBVUxUX1NBVkVEX0RBVEEuY2xpY2tUb0RyYWc7XG4gIHByaXZhdGUgcGF1c2VkID0gZmFsc2U7XG4gIHByaXZhdGUgdGltZSA9IDA7XG5cbiAgcHJpdmF0ZSBjb3VudGRvd25UaW1lciA9IDA7XG4gIHByaXZhdGUgbGFzdENvdW50ZG93bkJlYXQgPSAwO1xuXG4gIHByaXZhdGUgYmlyZDogQmlyZFN0YXRlO1xuICBwcml2YXRlIHBpcGVzOiBQaXBlW10gPSBbXTtcbiAgcHJpdmF0ZSBjbG91ZHM6IENsb3VkW10gPSBbXTtcbiAgcHJpdmF0ZSBuZXh0UGlwZUlkID0gMTtcbiAgcHJpdmF0ZSBsYXN0UGlwZVNlbWl0b25lID0gMDtcbiAgcHJpdmF0ZSBwaXBlU3Bhd25BY2N1bSA9IDA7XG5cbiAgcHJpdmF0ZSByYWZJZDogbnVtYmVyIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgbGFzdEZyYW1lTXMgPSAwO1xuICBwcml2YXRlIHVuc3Vic2NyaWJlQXV0b1NhdmU6ICgoKSA9PiB2b2lkKSB8IG51bGwgPSBudWxsO1xuXG4gIHByaXZhdGUgbGFzdE1pY1ZvaWNlVGltZSA9IC0xMDtcbiAgcHJpdmF0ZSBjdXJyZW50Tm90ZUxhYmVsID0gJyc7XG4gIHByaXZhdGUgcG9pbnRlckRyYWdnaW5nID0gZmFsc2U7XG4gIHByaXZhdGUgYWN0aXZlUG9pbnRlcklkOiBudW1iZXIgfCBudWxsID0gbnVsbDtcblxuICBjb25zdHJ1Y3RvcihjYW52YXM6IEhUTUxDYW52YXNFbGVtZW50LCBjYWxsYmFja3M6IEdhbWVVaUNhbGxiYWNrcykge1xuICAgIHRoaXMuY2FudmFzID0gY2FudmFzO1xuICAgIGNvbnN0IGN0eCA9IGNhbnZhcy5nZXRDb250ZXh0KCcyZCcpO1xuICAgIGlmICghY3R4KSB7XG4gICAgICB0aHJvdyBuZXcgRXJyb3IoJ0NvdWxkIG5vdCBpbml0aWFsaXplIDJEIGNhbnZhcyBjb250ZXh0Jyk7XG4gICAgfVxuICAgIHRoaXMuY3R4ID0gY3R4O1xuICAgIHRoaXMucmVuZGVyZXIgPSBuZXcgR2FtZVJlbmRlcmVyKGN0eCk7XG4gICAgdGhpcy5zb3VuZCA9IG5ldyBTb3VuZE1hbmFnZXIoKTtcbiAgICB0aGlzLnBpdGNoRGV0ZWN0b3IgPSBuZXcgUGl0Y2hEZXRlY3RvcigpO1xuICAgIHRoaXMuY2FsbGJhY2tzID0gY2FsbGJhY2tzO1xuXG4gICAgdGhpcy5sYXlvdXQgPSBjb21wdXRlTGF5b3V0KHdpbmRvdy5pbm5lcldpZHRoIHx8IDgwMCwgd2luZG93LmlubmVySGVpZ2h0IHx8IDYwMCk7XG4gICAgdGhpcy5iaXJkID0gdGhpcy5jcmVhdGVJbml0aWFsQmlyZCgpO1xuICAgIHRoaXMuaW5pdENsb3VkcygpO1xuICAgIHRoaXMucmVzaXplKCk7XG4gICAgdGhpcy5iaW5kSW5wdXRzKCk7XG4gICAgdGhpcy5yZWdpc3RlcldpbmRvd0hhbmRsZSgpO1xuICB9XG5cbiAgcHVibGljIGFzeW5jIGluaXQoKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgLy8gSHlkcmF0ZSBwZXJzaXN0ZWQgc3RhdGUgY2xlYW5seSB2aWEgQHBpbGxvd2ZvcnQvd2ViLWtpdC9wbGF0Zm9ybVxuICAgIGNvbnN0IHNhdmVkID0gYXdhaXQgbG9hZFN0YXRlPFBhcnRpYWw8U2F2ZWREYXRhPj4oJ3BpdGNoX3dpbmdfc2F2ZScsIERFRkFVTFRfU0FWRURfREFUQSk7XG4gICAgY29uc3QgbWVyZ2VkOiBTYXZlZERhdGEgPSB7XG4gICAgICAuLi5ERUZBVUxUX1NBVkVEX0RBVEEsXG4gICAgICAuLi4oc2F2ZWQgJiYgdHlwZW9mIHNhdmVkID09PSAnb2JqZWN0JyA/IHNhdmVkIDoge30pLFxuICAgIH07XG4gICAgdGhpcy5oaWdoU2NvcmUgPSBOdW1iZXIuaXNGaW5pdGUobWVyZ2VkLmhpZ2hTY29yZSkgJiYgbWVyZ2VkLmhpZ2hTY29yZSA+PSAwID8gbWVyZ2VkLmhpZ2hTY29yZSA6IDA7XG4gICAgdGhpcy5vY3RhdmUgPSBnZXRPY3RhdmVCeUlkKG1lcmdlZC5zZWxlY3RlZE9jdGF2ZUlkKTtcbiAgICB0aGlzLnNob3dOb3RlUmFpbCA9IHR5cGVvZiBtZXJnZWQuc2hvd05vdGVSYWlsID09PSAnYm9vbGVhbicgPyBtZXJnZWQuc2hvd05vdGVSYWlsIDogZmFsc2U7XG4gICAgdGhpcy5jbGlja1RvRHJhZyA9IHR5cGVvZiBtZXJnZWQuY2xpY2tUb0RyYWcgPT09ICdib29sZWFuJyA/IG1lcmdlZC5jbGlja1RvRHJhZyA6IGZhbHNlO1xuXG4gICAgdGhpcy51bnN1YnNjcmliZUF1dG9TYXZlID0gcmVnaXN0ZXJBdXRvU2F2ZShcbiAgICAgICgpID0+ICh7XG4gICAgICAgIHBpdGNoX3dpbmdfc2F2ZToge1xuICAgICAgICAgIHNjaGVtYVZlcnNpb246IDEsXG4gICAgICAgICAgaGlnaFNjb3JlOiB0aGlzLmhpZ2hTY29yZSxcbiAgICAgICAgICBzZWxlY3RlZE9jdGF2ZUlkOiB0aGlzLm9jdGF2ZS5pZCxcbiAgICAgICAgICBzaG93Tm90ZVJhaWw6IHRoaXMuc2hvd05vdGVSYWlsLFxuICAgICAgICAgIGNsaWNrVG9EcmFnOiB0aGlzLmNsaWNrVG9EcmFnLFxuICAgICAgICB9IHNhdGlzZmllcyBTYXZlZERhdGEsXG4gICAgICB9KSxcbiAgICAgIHsgaW50ZXJ2YWxNczogMTAwMDAgfSxcbiAgICApO1xuXG4gICAgdGhpcy5waXRjaERldGVjdG9yLmNoZWNrQXZhaWxhYmlsaXR5KCk7XG4gICAgdGhpcy5jdXJyZW50Tm90ZUxhYmVsID0gbWlkaVRvTm90ZU5hbWUodGhpcy5vY3RhdmUucm9vdE1pZGkpO1xuICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gICAgdGhpcy5zdGFydExvb3AoKTtcbiAgfVxuXG4gIHByaXZhdGUgY2FuU3RhcnRSdW4oKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMuY2xpY2tUb0RyYWcgfHwgdGhpcy5waXRjaERldGVjdG9yLmlzQWN0aXZlKCk7XG4gIH1cblxuICBwcml2YXRlIGhhbmRsZU1pY1N0YXR1c0NoYW5nZSgpOiB2b2lkIHtcbiAgICBpZiAoXG4gICAgICAhdGhpcy5jbGlja1RvRHJhZyAmJlxuICAgICAgIXRoaXMucGl0Y2hEZXRlY3Rvci5pc0FjdGl2ZSgpICYmXG4gICAgICAodGhpcy5zY3JlZW4gPT09ICdjb3VudGRvd24nIHx8IHRoaXMuc2NyZWVuID09PSAncGxheWluZycpXG4gICAgKSB7XG4gICAgICB0aGlzLnNjcmVlbiA9ICd0aXRsZSc7XG4gICAgICB0aGlzLnBpcGVzID0gW107XG4gICAgICB0aGlzLmJpcmQudGFyZ2V0U2VtaXRvbmUgPSA0O1xuICAgIH1cbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBjcmVhdGVJbml0aWFsQmlyZCgpOiBCaXJkU3RhdGUge1xuICAgIGNvbnN0IHN0YXJ0U2VtaSA9IDQ7IC8vIFBsZWFzYW50IG1pZC1sb3dlciBzdGFydGluZyBoZWlnaHQgb24gdGl0bGVcbiAgICByZXR1cm4ge1xuICAgICAgeDogdGhpcy5sYXlvdXQuYmlyZFgsXG4gICAgICB5OiBzZW1pdG9uZVRvWShzdGFydFNlbWksIHRoaXMubGF5b3V0KSxcbiAgICAgIHNlbWl0b25lOiBzdGFydFNlbWksXG4gICAgICB0YXJnZXRTZW1pdG9uZTogc3RhcnRTZW1pLFxuICAgICAgdmVsb2NpdHlZOiAwLFxuICAgICAgd2luZ1BoYXNlOiAwLFxuICAgICAgdGlsdDogMCxcbiAgICAgIHNpbmdpbmc6IGZhbHNlLFxuICAgIH07XG4gIH1cblxuICBwcml2YXRlIGluaXRDbG91ZHMoKTogdm9pZCB7XG4gICAgdGhpcy5jbG91ZHMgPSBbXG4gICAgICB7IHg6IHRoaXMubGF5b3V0LndpZHRoICogMC4xNCwgeUZyYWM6IDAuMTgsIHNjYWxlOiAxLjA1LCBzcGVlZDogMTQsIG9wYWNpdHk6IDAuODgsIHZhcmlhbnQ6IDAgfSxcbiAgICAgIHsgeDogdGhpcy5sYXlvdXQud2lkdGggKiAwLjQ4LCB5RnJhYzogMC4yOCwgc2NhbGU6IDAuODIsIHNwZWVkOiAxMCwgb3BhY2l0eTogMC43OCwgdmFyaWFudDogMSB9LFxuICAgICAgeyB4OiB0aGlzLmxheW91dC53aWR0aCAqIDAuODIsIHlGcmFjOiAwLjE1LCBzY2FsZTogMS4xOCwgc3BlZWQ6IDE2LCBvcGFjaXR5OiAwLjksIHZhcmlhbnQ6IDAgfSxcbiAgICAgIHsgeDogdGhpcy5sYXlvdXQud2lkdGggKiAwLjI4LCB5RnJhYzogMC42Miwgc2NhbGU6IDAuNzIsIHNwZWVkOiA4LCBvcGFjaXR5OiAwLjU4LCB2YXJpYW50OiAxIH0sXG4gICAgICB7IHg6IHRoaXMubGF5b3V0LndpZHRoICogMC43NCwgeUZyYWM6IDAuNzIsIHNjYWxlOiAwLjkyLCBzcGVlZDogMTIsIG9wYWNpdHk6IDAuNjUsIHZhcmlhbnQ6IDAgfSxcbiAgICBdO1xuICB9XG5cbiAgcHVibGljIHJlc2l6ZSgpOiB2b2lkIHtcbiAgICBjb25zdCB3aWR0aCA9IE1hdGgubWF4KDMyMCwgd2luZG93LmlubmVyV2lkdGgpO1xuICAgIGNvbnN0IGhlaWdodCA9IE1hdGgubWF4KDI0MCwgd2luZG93LmlubmVySGVpZ2h0KTtcbiAgICBjb25zdCBkcHIgPSBNYXRoLm1pbih3aW5kb3cuZGV2aWNlUGl4ZWxSYXRpbyB8fCAxLCAyKTtcblxuICAgIHRoaXMuY2FudmFzLndpZHRoID0gTWF0aC5yb3VuZCh3aWR0aCAqIGRwcik7XG4gICAgdGhpcy5jYW52YXMuaGVpZ2h0ID0gTWF0aC5yb3VuZChoZWlnaHQgKiBkcHIpO1xuICAgIHRoaXMuY2FudmFzLnN0eWxlLndpZHRoID0gYCR7d2lkdGh9cHhgO1xuICAgIHRoaXMuY2FudmFzLnN0eWxlLmhlaWdodCA9IGAke2hlaWdodH1weGA7XG4gICAgdGhpcy5jdHguc2V0VHJhbnNmb3JtKGRwciwgMCwgMCwgZHByLCAwLCAwKTtcblxuICAgIHRoaXMubGF5b3V0ID0gY29tcHV0ZUxheW91dCh3aWR0aCwgaGVpZ2h0KTtcbiAgICB0aGlzLmJpcmQueCA9IHRoaXMubGF5b3V0LmJpcmRYO1xuICAgIHRoaXMuYmlyZC55ID0gc2VtaXRvbmVUb1kodGhpcy5iaXJkLnNlbWl0b25lLCB0aGlzLmxheW91dCk7XG4gIH1cblxuICBwdWJsaWMgc2VsZWN0T2N0YXZlKG9jdGF2ZUlkOiBzdHJpbmcpOiB2b2lkIHtcbiAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgIHRoaXMub2N0YXZlID0gZ2V0T2N0YXZlQnlJZChvY3RhdmVJZCk7XG4gICAgdGhpcy5jdXJyZW50Tm90ZUxhYmVsID0gbWlkaVRvTm90ZU5hbWUodGhpcy5vY3RhdmUucm9vdE1pZGkpO1xuICAgIHRoaXMuc291bmQucGxheVJlZmVyZW5jZVBpdGNoKHRoaXMub2N0YXZlLnJvb3RNaWRpLCAwLjMyLCAwLjMpO1xuICAgIHRoaXMucGVyc2lzdFN0YXRlKCk7XG4gICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgfVxuXG4gIHB1YmxpYyB0b2dnbGVTaG93Tm90ZVJhaWwoKTogdm9pZCB7XG4gICAgdGhpcy5zb3VuZC51bmxvY2soKTtcbiAgICB0aGlzLnNob3dOb3RlUmFpbCA9ICF0aGlzLnNob3dOb3RlUmFpbDtcbiAgICB0aGlzLnNvdW5kLnBsYXlVaVRhcCgpO1xuICAgIHRoaXMucGVyc2lzdFN0YXRlKCk7XG4gICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICB0aGlzLnJlbmRlcigpO1xuICB9XG5cbiAgcHVibGljIHRvZ2dsZUNsaWNrVG9EcmFnKCk6IHZvaWQge1xuICAgIHRoaXMuc2V0Q2xpY2tUb0RyYWcoIXRoaXMuY2xpY2tUb0RyYWcsIHRydWUpO1xuICB9XG5cbiAgcHVibGljIHNldENsaWNrVG9EcmFnKGVuYWJsZWQ6IGJvb2xlYW4sIHBsYXlTb3VuZCA9IGZhbHNlKTogdm9pZCB7XG4gICAgaWYgKHBsYXlTb3VuZCkge1xuICAgICAgdGhpcy5zb3VuZC51bmxvY2soKTtcbiAgICAgIHRoaXMuc291bmQucGxheVVpVGFwKCk7XG4gICAgfVxuICAgIHRoaXMuY2xpY2tUb0RyYWcgPSBCb29sZWFuKGVuYWJsZWQpO1xuICAgIHRoaXMucG9pbnRlckRyYWdnaW5nID0gZmFsc2U7XG4gICAgdGhpcy5hY3RpdmVQb2ludGVySWQgPSBudWxsO1xuICAgIGlmIChcbiAgICAgICF0aGlzLmNsaWNrVG9EcmFnICYmXG4gICAgICAhdGhpcy5waXRjaERldGVjdG9yLmlzQWN0aXZlKCkgJiZcbiAgICAgICh0aGlzLnNjcmVlbiA9PT0gJ2NvdW50ZG93bicgfHwgdGhpcy5zY3JlZW4gPT09ICdwbGF5aW5nJylcbiAgICApIHtcbiAgICAgIHRoaXMuc2NyZWVuID0gJ3RpdGxlJztcbiAgICAgIHRoaXMucGlwZXMgPSBbXTtcbiAgICAgIHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSA9IDQ7XG4gICAgfVxuICAgIHRoaXMucGVyc2lzdFN0YXRlKCk7XG4gICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICB0aGlzLnJlbmRlcigpO1xuICB9XG5cbiAgcHVibGljIGVuYWJsZU1pYygpOiBQcm9taXNlPE1pY1N0YXR1cz4ge1xuICAgIC8vIERvIE5PVCBjcmVhdGUvcmVzdW1lIGFuIG91dHB1dC1vbmx5IEF1ZGlvQ29udGV4dCBiZWZvcmUgZ2V0VXNlck1lZGlhIChicmVha3MgaU9TIEF1ZGlvU2Vzc2lvbilcbiAgICByZXR1cm4gdGhpcy5waXRjaERldGVjdG9yLnJlcXVlc3RNaWMoXG4gICAgICAoKSA9PiB0aGlzLnNvdW5kLnVubG9jaygpLFxuICAgICAgKCkgPT4gdGhpcy5oYW5kbGVNaWNTdGF0dXNDaGFuZ2UoKSxcbiAgICAgICgpID0+IHRoaXMuc291bmQuc3VzcGVuZCgpLFxuICAgICAgKCkgPT4gdGhpcy5zb3VuZC5yZXNldENvbnRleHQoKSxcbiAgICApO1xuICB9XG5cbiAgcHVibGljIGdldFBpdGNoRGV0ZWN0b3IoKTogUGl0Y2hEZXRlY3RvciB7XG4gICAgcmV0dXJuIHRoaXMucGl0Y2hEZXRlY3RvcjtcbiAgfVxuXG4gIHB1YmxpYyBhc3luYyByZXRyeU1pYygpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICBhd2FpdCB0aGlzLmVuYWJsZU1pYygpO1xuICB9XG5cbiAgcHVibGljIGFzeW5jIHN0YXJ0UnVuKCk6IFByb21pc2U8dm9pZD4ge1xuICAgIC8vIEdhdGUgZ2FtZXBsYXkgb24gYW4gYWN0aXZlIG1pY3JvcGhvbmUgdW5sZXNzIENsaWNrIHRvIERyYWcgZGVidWcgbW9kZSBvdmVycmlkZXMgaXRcbiAgICBpZiAoIXRoaXMuY2FuU3RhcnRSdW4oKSkge1xuICAgICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgIGlmICghdGhpcy5jbGlja1RvRHJhZykge1xuICAgICAgdGhpcy5waXRjaERldGVjdG9yLnJlc3VtZUNvbnRleHQoKTtcbiAgICB9XG5cbiAgICAvLyBSZXNldCBydW4gc3RhdGUgaW1tZWRpYXRlbHkgc28gU3RhcnQgQ1RBIGRpc21pc3NlcyB0aGUgdGl0bGUgb3ZlcmxheSBjbGVhbmx5IG9uIGZpcnN0IHRhcFxuICAgIHRoaXMuc2NvcmUgPSAwO1xuICAgIHRoaXMucGlwZXMgPSBbXTtcbiAgICB0aGlzLnBpcGVTcGF3bkFjY3VtID0gMDtcbiAgICB0aGlzLmxhc3RQaXBlU2VtaXRvbmUgPSAwO1xuICAgIHRoaXMuY291bnRkb3duVGltZXIgPSAzLjA7XG4gICAgdGhpcy5sYXN0Q291bnRkb3duQmVhdCA9IDM7XG4gICAgdGhpcy5zY3JlZW4gPSAnY291bnRkb3duJztcbiAgICB0aGlzLnBvaW50ZXJEcmFnZ2luZyA9IGZhbHNlO1xuICAgIHRoaXMuYWN0aXZlUG9pbnRlcklkID0gbnVsbDtcbiAgICB0aGlzLmJpcmQuc2VtaXRvbmUgPSAwO1xuICAgIHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSA9IDA7XG4gICAgdGhpcy5iaXJkLnkgPSBzZW1pdG9uZVRvWSgwLCB0aGlzLmxheW91dCk7XG4gICAgdGhpcy5iaXJkLnRpbHQgPSAwO1xuICAgIHRoaXMuYmlyZC5zaW5naW5nID0gZmFsc2U7XG4gICAgdGhpcy5jdXJyZW50Tm90ZUxhYmVsID0gbWlkaVRvTm90ZU5hbWUodGhpcy5vY3RhdmUucm9vdE1pZGkpO1xuXG4gICAgLy8gUGxheSBiZWF0IDMgcmVmZXJlbmNlIHBpdGNoIGltbWVkaWF0ZWx5IG9uIHN0YXJ0XG4gICAgdGhpcy5zb3VuZC5wbGF5UmVmZXJlbmNlUGl0Y2godGhpcy5vY3RhdmUucm9vdE1pZGksIDAuNSwgMC40NCk7XG4gICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgfVxuXG4gIHB1YmxpYyBnb1RvVGl0bGUoKTogdm9pZCB7XG4gICAgdGhpcy5zb3VuZC51bmxvY2soKTtcbiAgICB0aGlzLnNvdW5kLnBsYXlVaVRhcCgpO1xuICAgIHRoaXMuc2NyZWVuID0gJ3RpdGxlJztcbiAgICB0aGlzLnBpcGVzID0gW107XG4gICAgdGhpcy5wb2ludGVyRHJhZ2dpbmcgPSBmYWxzZTtcbiAgICB0aGlzLmFjdGl2ZVBvaW50ZXJJZCA9IG51bGw7XG4gICAgdGhpcy5iaXJkLnRhcmdldFNlbWl0b25lID0gNDtcbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICB9XG5cbiAgcHVibGljIHNldFBpdGNoU2VtaXRvbmUoc2VtaXRvbmU6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IGNsYW1wZWQgPSBNYXRoLm1heCgwLCBNYXRoLm1pbigxMiwgc2VtaXRvbmUpKTtcbiAgICB0aGlzLmJpcmQudGFyZ2V0U2VtaXRvbmUgPSBjbGFtcGVkO1xuICAgIHRoaXMuYmlyZC5zaW5naW5nID0gdHJ1ZTtcbiAgICB0aGlzLmN1cnJlbnROb3RlTGFiZWwgPSBtaWRpVG9Ob3RlTmFtZSh0aGlzLm9jdGF2ZS5yb290TWlkaSArIE1hdGgucm91bmQoY2xhbXBlZCkpO1xuICB9XG5cbiAgcHVibGljIGdldFB1YmxpY1N0YXRlKCk6IEdhbWVQdWJsaWNTdGF0ZSB7XG4gICAgY29uc3QgdGFyZ2V0UGlwZSA9IHRoaXMuZ2V0TmV4dFRhcmdldFBpcGUoKTtcbiAgICBjb25zdCBjb3VudGRvd25WYWx1ZSA9IHRoaXMuc2NyZWVuID09PSAnY291bnRkb3duJyA/IE1hdGgubWF4KDEsIE1hdGguY2VpbCh0aGlzLmNvdW50ZG93blRpbWVyKSkgOiAwO1xuICAgIHJldHVybiB7XG4gICAgICBzY3JlZW46IHRoaXMuc2NyZWVuLFxuICAgICAgc2NvcmU6IHRoaXMuc2NvcmUsXG4gICAgICBoaWdoU2NvcmU6IHRoaXMuaGlnaFNjb3JlLFxuICAgICAgbGl2ZXM6IHRoaXMuc2NyZWVuID09PSAnZ2FtZW92ZXInID8gMCA6IDEsXG4gICAgICBvY3RhdmVJZDogdGhpcy5vY3RhdmUuaWQsXG4gICAgICBjb3VudGRvd25WYWx1ZSxcbiAgICAgIGN1cnJlbnROb3RlOiB0aGlzLmN1cnJlbnROb3RlTGFiZWwgfHwgbWlkaVRvTm90ZU5hbWUodGhpcy5vY3RhdmUucm9vdE1pZGkgKyBNYXRoLnJvdW5kKHRoaXMuYmlyZC5zZW1pdG9uZSkpLFxuICAgICAgdGFyZ2V0Tm90ZTogdGFyZ2V0UGlwZVxuICAgICAgICA/IG1pZGlUb05vdGVOYW1lKHRoaXMub2N0YXZlLnJvb3RNaWRpICsgdGFyZ2V0UGlwZS50YXJnZXRTZW1pdG9uZSlcbiAgICAgICAgOiBtaWRpVG9Ob3RlTmFtZSh0aGlzLm9jdGF2ZS5yb290TWlkaSksXG4gICAgICBtaWNTdGF0dXM6IHRoaXMucGl0Y2hEZXRlY3Rvci5nZXRTdGF0dXMoKSxcbiAgICAgIG1pY0Vycm9yOiB0aGlzLnBpdGNoRGV0ZWN0b3IuZ2V0RXJyb3IoKSxcbiAgICAgIG1pY0Jsb2NrUmVhc29uOiB0aGlzLnBpdGNoRGV0ZWN0b3IuZ2V0QmxvY2tSZWFzb24oKSxcbiAgICAgIG1pY0xldmVsOiB0aGlzLnBpdGNoRGV0ZWN0b3IuZ2V0TGV2ZWwoKSxcbiAgICAgIHNob3dOb3RlUmFpbDogdGhpcy5zaG93Tm90ZVJhaWwsXG4gICAgICBjbGlja1RvRHJhZzogdGhpcy5jbGlja1RvRHJhZyxcbiAgICAgIHBsYXllcjoge1xuICAgICAgICB4OiBNYXRoLnJvdW5kKHRoaXMuYmlyZC54KSxcbiAgICAgICAgeTogTWF0aC5yb3VuZCh0aGlzLmJpcmQueSksXG4gICAgICAgIHNlbWl0b25lOiBNYXRoLnJvdW5kKHRoaXMuYmlyZC5zZW1pdG9uZSAqIDEwMCkgLyAxMDAsXG4gICAgICB9LFxuICAgIH07XG4gIH1cblxuICBwdWJsaWMgc2ltKHNlY29uZHM6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IHN0ZXBzID0gTWF0aC5tYXgoMSwgTWF0aC5yb3VuZChzZWNvbmRzICogNjApKTtcbiAgICBjb25zdCBkdCA9IHNlY29uZHMgLyBzdGVwcztcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IHN0ZXBzOyBpKyspIHtcbiAgICAgIHRoaXMudXBkYXRlKGR0KTtcbiAgICB9XG4gICAgdGhpcy5yZW5kZXIoKTtcbiAgfVxuXG4gIHB1YmxpYyBwYXVzZSgpOiB2b2lkIHtcbiAgICB0aGlzLnBhdXNlZCA9IHRydWU7XG4gIH1cblxuICBwdWJsaWMgcmVzdW1lKCk6IHZvaWQge1xuICAgIHRoaXMucGF1c2VkID0gZmFsc2U7XG4gICAgdGhpcy5sYXN0RnJhbWVNcyA9IHBlcmZvcm1hbmNlLm5vdygpO1xuICB9XG5cbiAgcHJpdmF0ZSBnZXROZXh0VGFyZ2V0UGlwZSgpOiBQaXBlIHwgbnVsbCB7XG4gICAgZm9yIChjb25zdCBwaXBlIG9mIHRoaXMucGlwZXMpIHtcbiAgICAgIGlmICghcGlwZS5jbGVhcmVkKSByZXR1cm4gcGlwZTtcbiAgICB9XG4gICAgcmV0dXJuIG51bGw7XG4gIH1cblxuICBwcml2YXRlIGdldFBpcGVTcGVlZCgpOiBudW1iZXIge1xuICAgIC8vIENvbnN0YW50IGNvbWZvcnRhYmxlIHNjcm9sbGluZyByYXRlLCBwcm9wb3J0aW9uYWwgdG8gdmlld3BvcnQgc28gcGxheWVycyBhbHdheXMgZ2V0IH4zLjJzIHBlciBwaXBlXG4gICAgcmV0dXJuIE1hdGgubWF4KDExNSwgTWF0aC5taW4oMTg1LCB0aGlzLmxheW91dC53aWR0aCAqIDAuMjIpKTtcbiAgfVxuXG4gIHByaXZhdGUgZ2V0UGlwZVNwYWNpbmcoKTogbnVtYmVyIHtcbiAgICByZXR1cm4gTWF0aC5tYXgoMjkwLCBNYXRoLm1pbig0NDAsIHRoaXMubGF5b3V0LndpZHRoICogMC42MikpO1xuICB9XG5cbiAgcHJpdmF0ZSBzcGF3blBpcGUoeFBvczogbnVtYmVyKTogdm9pZCB7XG4gICAgbGV0IHRhcmdldFNlbWk6IG51bWJlcjtcbiAgICBpZiAodGhpcy5waXBlcy5sZW5ndGggPT09IDAgJiYgdGhpcy5zY29yZSA9PT0gMCkge1xuICAgICAgLy8gRmlyc3QgcGlwZSBzdGFydHMgZ2VudGx5IG5lYXIgdGhlIGJvdHRvbSB0aGlyZCAocm9vdCwgMm5kLCAzcmQsIG9yIDR0aClcbiAgICAgIGNvbnN0IG9wZW5lcnMgPSBbMCwgMiwgNCwgNV07XG4gICAgICB0YXJnZXRTZW1pID0gb3BlbmVyc1tNYXRoLmZsb29yKE1hdGgucmFuZG9tKCkgKiBvcGVuZXJzLmxlbmd0aCldO1xuICAgIH0gZWxzZSB7XG4gICAgICAvLyBQaWNrIGEgbXVzaWNhbCBzZW1pdG9uZSBhY3Jvc3MgMC4uMTIgdGhhdCBkaWZmZXJzIGZyb20gdGhlIHByZXZpb3VzIHBpcGVcbiAgICAgIC8vIHdoaWxlIGF2b2lkaW5nIGV4dHJlbWUgMTEtMTIgc2VtaXRvbmUganVtcHMgcmlnaHQgYXdheVxuICAgICAgY29uc3QgbWF4SnVtcCA9IHRoaXMuc2NvcmUgPCAzID8gNiA6IDEwO1xuICAgICAgY29uc3QgY2FuZGlkYXRlczogbnVtYmVyW10gPSBbXTtcbiAgICAgIGZvciAobGV0IHMgPSAwOyBzIDw9IDEyOyBzKyspIHtcbiAgICAgICAgY29uc3QgZGlmZiA9IE1hdGguYWJzKHMgLSB0aGlzLmxhc3RQaXBlU2VtaXRvbmUpO1xuICAgICAgICBpZiAoZGlmZiA+PSAxICYmIGRpZmYgPD0gbWF4SnVtcCkge1xuICAgICAgICAgIGNhbmRpZGF0ZXMucHVzaChzKTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgICAgdGFyZ2V0U2VtaSA9XG4gICAgICAgIGNhbmRpZGF0ZXMubGVuZ3RoID4gMFxuICAgICAgICAgID8gY2FuZGlkYXRlc1tNYXRoLmZsb29yKE1hdGgucmFuZG9tKCkgKiBjYW5kaWRhdGVzLmxlbmd0aCldXG4gICAgICAgICAgOiBNYXRoLmZsb29yKE1hdGgucmFuZG9tKCkgKiAxMyk7XG4gICAgfVxuXG4gICAgdGhpcy5sYXN0UGlwZVNlbWl0b25lID0gdGFyZ2V0U2VtaTtcbiAgICB0aGlzLnBpcGVzLnB1c2goe1xuICAgICAgaWQ6IHRoaXMubmV4dFBpcGVJZCsrLFxuICAgICAgeDogeFBvcyxcbiAgICAgIHdpZHRoOiB0aGlzLmxheW91dC5waXBlV2lkdGgsXG4gICAgICB0YXJnZXRTZW1pdG9uZTogdGFyZ2V0U2VtaSxcbiAgICAgIGNsZWFyZWQ6IGZhbHNlLFxuICAgIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGUoZHQ6IG51bWJlcik6IHZvaWQge1xuICAgIHRoaXMudGltZSArPSBkdDtcblxuICAgIC8vIDEuIEFsd2F5cyBkcmlmdCBjbG91ZHMgZ2VudGx5XG4gICAgZm9yIChjb25zdCBjbG91ZCBvZiB0aGlzLmNsb3Vkcykge1xuICAgICAgY2xvdWQueCAtPSBjbG91ZC5zcGVlZCAqIGR0O1xuICAgICAgaWYgKGNsb3VkLnggPCAtMTEwKSB7XG4gICAgICAgIGNsb3VkLnggPSB0aGlzLmxheW91dC53aWR0aCArIDExMDtcbiAgICAgICAgY2xvdWQueUZyYWMgPSAwLjEgKyBNYXRoLnJhbmRvbSgpICogMC43MjtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyAyLiBUaXRsZSBpZGxlIGFuaW1hdGlvblxuICAgIGlmICh0aGlzLnNjcmVlbiA9PT0gJ3RpdGxlJykge1xuICAgICAgdGhpcy5iaXJkLndpbmdQaGFzZSArPSBkdCAqIDcuNTtcbiAgICAgIHRoaXMuYmlyZC5zZW1pdG9uZSA9IDUuNSArIE1hdGguc2luKHRoaXMudGltZSAqIDIuMSkgKiAwLjQ1O1xuICAgICAgdGhpcy5iaXJkLnkgPSBzZW1pdG9uZVRvWSh0aGlzLmJpcmQuc2VtaXRvbmUsIHRoaXMubGF5b3V0KTtcbiAgICAgIHRoaXMuYmlyZC50aWx0ID0gTWF0aC5jb3ModGhpcy50aW1lICogMi4xKSAqIDAuMDg7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuc2NyZWVuID09PSAnZ2FtZW92ZXInKSB7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgLy8gMy4gUHJvY2VzcyB2b2NhbCBwaXRjaCBkZXRlY3Rpb24gKHNraXBwZWQgd2hlbiBDbGljayB0byBEcmFnIGRlYnVnIG92ZXJyaWRlIGlzIGFjdGl2ZSlcbiAgICBpZiAoIXRoaXMuY2xpY2tUb0RyYWcpIHtcbiAgICAgIGNvbnN0IHJlYWRpbmcgPSB0aGlzLnBpdGNoRGV0ZWN0b3IuZGV0ZWN0KHRoaXMub2N0YXZlLCB0aGlzLnRpbWUpO1xuICAgICAgaWYgKHJlYWRpbmcpIHtcbiAgICAgICAgY29uc3QgY2xhbXBlZFNlbWkgPSBNYXRoLm1heCgwLCBNYXRoLm1pbigxMiwgcmVhZGluZy5zZW1pdG9uZSkpO1xuICAgICAgICB0aGlzLmJpcmQudGFyZ2V0U2VtaXRvbmUgPSBjbGFtcGVkU2VtaTtcbiAgICAgICAgdGhpcy5iaXJkLnNpbmdpbmcgPSB0cnVlO1xuICAgICAgICB0aGlzLmxhc3RNaWNWb2ljZVRpbWUgPSB0aGlzLnRpbWU7XG4gICAgICAgIHRoaXMuY3VycmVudE5vdGVMYWJlbCA9IG1pZGlUb05vdGVOYW1lKHRoaXMub2N0YXZlLnJvb3RNaWRpICsgTWF0aC5yb3VuZChjbGFtcGVkU2VtaSkpO1xuICAgICAgfSBlbHNlIGlmICh0aGlzLnRpbWUgLSB0aGlzLmxhc3RNaWNWb2ljZVRpbWUgPiAwLjI1KSB7XG4gICAgICAgIHRoaXMuYmlyZC5zaW5naW5nID0gZmFsc2U7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gU21vb3RoIGJpcmQgdmVydGljYWwgZ2xpZGUgdG93YXJkIHRhcmdldCBzZW1pdG9uZVxuICAgIGNvbnN0IHByZXZZID0gdGhpcy5iaXJkLnk7XG4gICAgY29uc3QgbGVycFJhdGUgPSAxIC0gTWF0aC5leHAoLTEyLjUgKiBkdCk7XG4gICAgdGhpcy5iaXJkLnNlbWl0b25lICs9ICh0aGlzLmJpcmQudGFyZ2V0U2VtaXRvbmUgLSB0aGlzLmJpcmQuc2VtaXRvbmUpICogbGVycFJhdGU7XG4gICAgY29uc3QgaWRsZUJvYiA9IHRoaXMuYmlyZC5zaW5naW5nID8gMCA6IE1hdGguc2luKHRoaXMudGltZSAqIDQuMikgKiAyLjU7XG4gICAgdGhpcy5iaXJkLnkgPSBzZW1pdG9uZVRvWSh0aGlzLmJpcmQuc2VtaXRvbmUsIHRoaXMubGF5b3V0KSArIGlkbGVCb2I7XG4gICAgdGhpcy5iaXJkLnZlbG9jaXR5WSA9ICh0aGlzLmJpcmQueSAtIHByZXZZKSAvIE1hdGgubWF4KGR0LCAwLjAwMSk7XG4gICAgdGhpcy5iaXJkLnRpbHQgPSBNYXRoLm1heCgtMC4zOCwgTWF0aC5taW4oMC4zOCwgdGhpcy5iaXJkLnZlbG9jaXR5WSAqIDAuMDAxNCkpO1xuICAgIHRoaXMuYmlyZC53aW5nUGhhc2UgKz0gZHQgKiAodGhpcy5iaXJkLnNpbmdpbmcgPyAxMi41IDogOC41KTtcblxuICAgIC8vIDQuIENvdW50ZG93biBwaGFzZSAoMyAtPiAyIC0+IDEgLT4gcGxheWluZylcbiAgICBpZiAodGhpcy5zY3JlZW4gPT09ICdjb3VudGRvd24nKSB7XG4gICAgICB0aGlzLmNvdW50ZG93blRpbWVyIC09IGR0O1xuICAgICAgY29uc3QgYmVhdCA9IE1hdGguY2VpbCh0aGlzLmNvdW50ZG93blRpbWVyKTtcbiAgICAgIGlmIChiZWF0IDwgdGhpcy5sYXN0Q291bnRkb3duQmVhdCAmJiBiZWF0ID49IDEpIHtcbiAgICAgICAgdGhpcy5sYXN0Q291bnRkb3duQmVhdCA9IGJlYXQ7XG4gICAgICAgIHRoaXMuc291bmQucGxheVJlZmVyZW5jZVBpdGNoKHRoaXMub2N0YXZlLnJvb3RNaWRpLCAwLjUsIDAuNDQpO1xuICAgICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgICAgfVxuXG4gICAgICBpZiAodGhpcy5jb3VudGRvd25UaW1lciA8PSAwKSB7XG4gICAgICAgIHRoaXMuc2NyZWVuID0gJ3BsYXlpbmcnO1xuICAgICAgICB0aGlzLmNvdW50ZG93blRpbWVyID0gMDtcbiAgICAgICAgdGhpcy5zcGF3blBpcGUodGhpcy5sYXlvdXQud2lkdGggKyA2MCk7XG4gICAgICAgIHRoaXMucGlwZVNwYXduQWNjdW0gPSAwO1xuICAgICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIDUuIFBsYXlpbmcgcGhhc2U6IHNjcm9sbCBwaXBlcywgY2hlY2sgY29sbGlzaW9ucyAmIGNsZWFyc1xuICAgIGNvbnN0IHNwZWVkID0gdGhpcy5nZXRQaXBlU3BlZWQoKTtcbiAgICBjb25zdCBzcGFjaW5nID0gdGhpcy5nZXRQaXBlU3BhY2luZygpO1xuXG4gICAgdGhpcy5waXBlU3Bhd25BY2N1bSArPSBzcGVlZCAqIGR0O1xuICAgIGlmICh0aGlzLnBpcGVTcGF3bkFjY3VtID49IHNwYWNpbmcpIHtcbiAgICAgIHRoaXMucGlwZVNwYXduQWNjdW0gLT0gc3BhY2luZztcbiAgICAgIHRoaXMuc3Bhd25QaXBlKHRoaXMubGF5b3V0LndpZHRoICsgNDApO1xuICAgIH1cblxuICAgIGxldCBzdGF0ZUNoYW5nZWQgPSBmYWxzZTtcbiAgICBjb25zdCBiaXJkUiA9IHRoaXMubGF5b3V0LmJpcmRIaXRSYWRpdXM7XG5cbiAgICBmb3IgKGNvbnN0IHBpcGUgb2YgdGhpcy5waXBlcykge1xuICAgICAgcGlwZS54IC09IHNwZWVkICogZHQ7XG5cbiAgICAgIGNvbnN0IGdhcENlbnRlclkgPSBzZW1pdG9uZVRvWShwaXBlLnRhcmdldFNlbWl0b25lLCB0aGlzLmxheW91dCk7XG4gICAgICBjb25zdCBnYXBUb3AgPSBnYXBDZW50ZXJZIC0gdGhpcy5sYXlvdXQuZ2FwSGFsZkhlaWdodDtcbiAgICAgIGNvbnN0IGdhcEJvdHRvbSA9IGdhcENlbnRlclkgKyB0aGlzLmxheW91dC5nYXBIYWxmSGVpZ2h0O1xuXG4gICAgICAvLyBDaXJjbGUgdnMgdG9wL2JvdHRvbSBwaXBlIEFBQkIgY29sbGlzaW9uIGNoZWNrXG4gICAgICBjb25zdCBob3Jpek92ZXJsYXAgPVxuICAgICAgICB0aGlzLmJpcmQueCArIGJpcmRSID4gcGlwZS54ICYmIHRoaXMuYmlyZC54IC0gYmlyZFIgPCBwaXBlLnggKyBwaXBlLndpZHRoO1xuXG4gICAgICBpZiAoaG9yaXpPdmVybGFwKSB7XG4gICAgICAgIGlmICh0aGlzLmJpcmQueSAtIGJpcmRSIDwgZ2FwVG9wIHx8IHRoaXMuYmlyZC55ICsgYmlyZFIgPiBnYXBCb3R0b20pIHtcbiAgICAgICAgICB0aGlzLnRyaWdnZXJHYW1lT3ZlcigpO1xuICAgICAgICAgIHJldHVybjtcbiAgICAgICAgfVxuICAgICAgfVxuXG4gICAgICAvLyBDbGVhbiBwaXBlIGNsZWFyOiBiaXJkIGNlbnRlciBwYXNzZXMgcGlwZSByaWdodCBlZGdlIC0+IHR1cm4gZ3JlZW4gJiBpbmNyZW1lbnQgc2NvcmUgYnkgMVxuICAgICAgLy8gUGVyIHNwZWM6IG5vIGV4dHJhIGF1ZGlvIG9yIHZpc3VhbCBmbG91cmlzaGVzIG9uIHBpcGUgY2xlYXJcbiAgICAgIGlmICghcGlwZS5jbGVhcmVkICYmIHRoaXMuYmlyZC54IC0gYmlyZFIgPiBwaXBlLnggKyBwaXBlLndpZHRoKSB7XG4gICAgICAgIHBpcGUuY2xlYXJlZCA9IHRydWU7XG4gICAgICAgIHRoaXMuc2NvcmUgKz0gMTtcbiAgICAgICAgaWYgKHRoaXMuc2NvcmUgPiB0aGlzLmhpZ2hTY29yZSkge1xuICAgICAgICAgIHRoaXMuaGlnaFNjb3JlID0gdGhpcy5zY29yZTtcbiAgICAgICAgICB0aGlzLnBlcnNpc3RTdGF0ZSgpO1xuICAgICAgICB9XG4gICAgICAgIHN0YXRlQ2hhbmdlZCA9IHRydWU7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gQ3VsbCBvZmYtc2NyZWVuIHBpcGVzXG4gICAgaWYgKHRoaXMucGlwZXMubGVuZ3RoID4gMCAmJiB0aGlzLnBpcGVzWzBdLnggKyB0aGlzLnBpcGVzWzBdLndpZHRoIDwgLTQwKSB7XG4gICAgICB0aGlzLnBpcGVzLnNoaWZ0KCk7XG4gICAgfVxuXG4gICAgaWYgKHN0YXRlQ2hhbmdlZCkge1xuICAgICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHRyaWdnZXJHYW1lT3ZlcigpOiB2b2lkIHtcbiAgICB0aGlzLnNjcmVlbiA9ICdnYW1lb3Zlcic7XG4gICAgdGhpcy5wb2ludGVyRHJhZ2dpbmcgPSBmYWxzZTtcbiAgICB0aGlzLmFjdGl2ZVBvaW50ZXJJZCA9IG51bGw7XG4gICAgdGhpcy5iaXJkLnNpbmdpbmcgPSBmYWxzZTtcbiAgICB0aGlzLnNvdW5kLnBsYXlHYW1lT3ZlcigpO1xuICAgIGlmICh0aGlzLnNjb3JlID4gdGhpcy5oaWdoU2NvcmUpIHtcbiAgICAgIHRoaXMuaGlnaFNjb3JlID0gdGhpcy5zY29yZTtcbiAgICB9XG4gICAgdGhpcy5wZXJzaXN0U3RhdGUoKTtcbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBwZXJzaXN0U3RhdGUoKTogdm9pZCB7XG4gICAgdm9pZCBzYXZlU3RhdGU8U2F2ZWREYXRhPigncGl0Y2hfd2luZ19zYXZlJywge1xuICAgICAgc2NoZW1hVmVyc2lvbjogMSxcbiAgICAgIGhpZ2hTY29yZTogdGhpcy5oaWdoU2NvcmUsXG4gICAgICBzZWxlY3RlZE9jdGF2ZUlkOiB0aGlzLm9jdGF2ZS5pZCxcbiAgICAgIHNob3dOb3RlUmFpbDogdGhpcy5zaG93Tm90ZVJhaWwsXG4gICAgICBjbGlja1RvRHJhZzogdGhpcy5jbGlja1RvRHJhZyxcbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyKCk6IHZvaWQge1xuICAgIGNvbnN0IGNvdW50ZG93blZhbHVlID0gdGhpcy5zY3JlZW4gPT09ICdjb3VudGRvd24nID8gTWF0aC5tYXgoMSwgTWF0aC5jZWlsKHRoaXMuY291bnRkb3duVGltZXIpKSA6IDA7XG4gICAgY29uc3QgY291bnRkb3duRnJhYyA9XG4gICAgICB0aGlzLnNjcmVlbiA9PT0gJ2NvdW50ZG93bicgPyAxIC0gKHRoaXMuY291bnRkb3duVGltZXIgLSBNYXRoLmZsb29yKHRoaXMuY291bnRkb3duVGltZXIpKSA6IDA7XG5cbiAgICB0aGlzLnJlbmRlcmVyLnJlbmRlcih7XG4gICAgICBzY3JlZW46IHRoaXMuc2NyZWVuLFxuICAgICAgbGF5b3V0OiB0aGlzLmxheW91dCxcbiAgICAgIG9jdGF2ZTogdGhpcy5vY3RhdmUsXG4gICAgICBiaXJkOiB0aGlzLmJpcmQsXG4gICAgICBwaXBlczogdGhpcy5waXBlcyxcbiAgICAgIGNsb3VkczogdGhpcy5jbG91ZHMsXG4gICAgICBzY29yZTogdGhpcy5zY29yZSxcbiAgICAgIGNvdW50ZG93blZhbHVlLFxuICAgICAgY291bnRkb3duRnJhYyxcbiAgICAgIGN1cnJlbnROb3RlOiB0aGlzLmN1cnJlbnROb3RlTGFiZWwsXG4gICAgICB0YXJnZXRQaXBlOiB0aGlzLmdldE5leHRUYXJnZXRQaXBlKCksXG4gICAgICBzaG93Tm90ZVJhaWw6IHRoaXMuc2hvd05vdGVSYWlsLFxuICAgICAgdGltZTogdGhpcy50aW1lLFxuICAgIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSBzdGFydExvb3AoKTogdm9pZCB7XG4gICAgdGhpcy5sYXN0RnJhbWVNcyA9IHBlcmZvcm1hbmNlLm5vdygpO1xuICAgIGNvbnN0IHRpY2sgPSAobm93TXM6IG51bWJlcikgPT4ge1xuICAgICAgdGhpcy5yYWZJZCA9IHJlcXVlc3RBbmltYXRpb25GcmFtZSh0aWNrKTtcbiAgICAgIGlmICh0aGlzLnBhdXNlZCkgcmV0dXJuO1xuICAgICAgY29uc3QgZHQgPSBNYXRoLm1pbigwLjA1LCBNYXRoLm1heCgwLjAwMSwgKG5vd01zIC0gdGhpcy5sYXN0RnJhbWVNcykgLyAxMDAwKSk7XG4gICAgICB0aGlzLmxhc3RGcmFtZU1zID0gbm93TXM7XG4gICAgICB0aGlzLnVwZGF0ZShkdCk7XG4gICAgICB0aGlzLnJlbmRlcigpO1xuICAgIH07XG4gICAgdGhpcy5yYWZJZCA9IHJlcXVlc3RBbmltYXRpb25GcmFtZSh0aWNrKTtcbiAgfVxuXG4gIHByaXZhdGUgYXBwbHlQb2ludGVyRHJhZ1koY2xpZW50WTogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3QgcmVjdCA9IHRoaXMuY2FudmFzLmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpO1xuICAgIGNvbnN0IGxvY2FsWSA9IGNsaWVudFkgLSByZWN0LnRvcDtcbiAgICBjb25zdCBzZW1pID0geVRvU2VtaXRvbmUobG9jYWxZLCB0aGlzLmxheW91dCk7XG4gICAgdGhpcy5iaXJkLnRhcmdldFNlbWl0b25lID0gc2VtaTtcbiAgICB0aGlzLmJpcmQuc2luZ2luZyA9IHRydWU7XG4gICAgdGhpcy5jdXJyZW50Tm90ZUxhYmVsID0gbWlkaVRvTm90ZU5hbWUodGhpcy5vY3RhdmUucm9vdE1pZGkgKyBNYXRoLnJvdW5kKHNlbWkpKTtcbiAgfVxuXG4gIHByaXZhdGUgYmluZElucHV0cygpOiB2b2lkIHtcbiAgICAvLyBBbGxvdyBTcGFjZS9FbnRlciB0byBzdGFydCBvciByZXN0YXJ0IHdoZW4gbWljIGlzIGFjdGl2ZSBvciBDbGljayB0byBEcmFnIG92ZXJyaWRlIGlzIE9OXG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ2tleWRvd24nLCAoZSkgPT4ge1xuICAgICAgaWYgKGUuY29kZSA9PT0gJ1NwYWNlJyB8fCBlLmNvZGUgPT09ICdFbnRlcicpIHtcbiAgICAgICAgaWYgKCh0aGlzLnNjcmVlbiA9PT0gJ3RpdGxlJyB8fCB0aGlzLnNjcmVlbiA9PT0gJ2dhbWVvdmVyJykgJiYgdGhpcy5jYW5TdGFydFJ1bigpKSB7XG4gICAgICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgICAgIHZvaWQgdGhpcy5zdGFydFJ1bigpO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfSk7XG5cbiAgICAvLyBDbGljay90b3VjaCBhbmQgZHJhZyB2ZXJ0aWNhbGx5IG9uIGNhbnZhcyB3aGVuIENsaWNrIHRvIERyYWcgZGVidWcgbW9kZSBpcyBPTlxuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJkb3duJywgKGUpID0+IHtcbiAgICAgIGlmICghdGhpcy5jbGlja1RvRHJhZyB8fCB0aGlzLnBhdXNlZCkgcmV0dXJuO1xuICAgICAgaWYgKHRoaXMuc2NyZWVuICE9PSAnY291bnRkb3duJyAmJiB0aGlzLnNjcmVlbiAhPT0gJ3BsYXlpbmcnKSByZXR1cm47XG4gICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICB0aGlzLnBvaW50ZXJEcmFnZ2luZyA9IHRydWU7XG4gICAgICB0aGlzLmFjdGl2ZVBvaW50ZXJJZCA9IGUucG9pbnRlcklkO1xuICAgICAgdHJ5IHtcbiAgICAgICAgdGhpcy5jYW52YXMuc2V0UG9pbnRlckNhcHR1cmUoZS5wb2ludGVySWQpO1xuICAgICAgfSBjYXRjaCB7fVxuICAgICAgdGhpcy5hcHBseVBvaW50ZXJEcmFnWShlLmNsaWVudFkpO1xuICAgIH0pO1xuXG4gICAgdGhpcy5jYW52YXMuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcm1vdmUnLCAoZSkgPT4ge1xuICAgICAgaWYgKCF0aGlzLmNsaWNrVG9EcmFnIHx8ICF0aGlzLnBvaW50ZXJEcmFnZ2luZyB8fCB0aGlzLnBhdXNlZCkgcmV0dXJuO1xuICAgICAgaWYgKHRoaXMuYWN0aXZlUG9pbnRlcklkICE9PSBudWxsICYmIGUucG9pbnRlcklkICE9PSB0aGlzLmFjdGl2ZVBvaW50ZXJJZCkgcmV0dXJuO1xuICAgICAgaWYgKHRoaXMuc2NyZWVuICE9PSAnY291bnRkb3duJyAmJiB0aGlzLnNjcmVlbiAhPT0gJ3BsYXlpbmcnKSByZXR1cm47XG4gICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICB0aGlzLmFwcGx5UG9pbnRlckRyYWdZKGUuY2xpZW50WSk7XG4gICAgfSk7XG5cbiAgICBjb25zdCBlbmREcmFnID0gKGU6IFBvaW50ZXJFdmVudCkgPT4ge1xuICAgICAgaWYgKHRoaXMuYWN0aXZlUG9pbnRlcklkICE9PSBudWxsICYmIGUucG9pbnRlcklkICE9PSB0aGlzLmFjdGl2ZVBvaW50ZXJJZCkgcmV0dXJuO1xuICAgICAgdGhpcy5wb2ludGVyRHJhZ2dpbmcgPSBmYWxzZTtcbiAgICAgIHRoaXMuYWN0aXZlUG9pbnRlcklkID0gbnVsbDtcbiAgICAgIGlmICh0aGlzLmNsaWNrVG9EcmFnKSB7XG4gICAgICAgIHRoaXMuYmlyZC5zaW5naW5nID0gZmFsc2U7XG4gICAgICB9XG4gICAgfTtcblxuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJ1cCcsIGVuZERyYWcpO1xuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJjYW5jZWwnLCBlbmREcmFnKTtcblxuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdyZXNpemUnLCAoKSA9PiB0aGlzLnJlc2l6ZSgpKTtcbiAgfVxuXG4gIHByaXZhdGUgZW1pdFN0YXRlKCk6IHZvaWQge1xuICAgIHRoaXMuY2FsbGJhY2tzLm9uU3RhdGVDaGFuZ2UodGhpcy5nZXRQdWJsaWNTdGF0ZSgpKTtcbiAgfVxuXG4gIHByaXZhdGUgcmVnaXN0ZXJXaW5kb3dIYW5kbGUoKTogdm9pZCB7XG4gICAgY29uc3Qgc2VsZiA9IHRoaXM7XG4gICAgd2luZG93LmdhbWUgPSB7XG4gICAgICBnZXQgc3RhdGUoKSB7XG4gICAgICAgIHJldHVybiBzZWxmLmdldFB1YmxpY1N0YXRlKCk7XG4gICAgICB9LFxuICAgICAgc2ltKHNlY29uZHM6IG51bWJlcikge1xuICAgICAgICBzZWxmLnNpbShzZWNvbmRzKTtcbiAgICAgIH0sXG4gICAgICBzZXRQaXRjaFNlbWl0b25lKHNlbWl0b25lOiBudW1iZXIpIHtcbiAgICAgICAgc2VsZi5zZXRQaXRjaFNlbWl0b25lKHNlbWl0b25lKTtcbiAgICAgIH0sXG4gICAgICBzZXRDbGlja1RvRHJhZyhlbmFibGVkOiBib29sZWFuKSB7XG4gICAgICAgIHNlbGYuc2V0Q2xpY2tUb0RyYWcoZW5hYmxlZCk7XG4gICAgICB9LFxuICAgICAgc3RhcnRHYW1lKCkge1xuICAgICAgICB2b2lkIHNlbGYuc3RhcnRSdW4oKTtcbiAgICAgIH0sXG4gICAgICBwYXVzZSgpIHtcbiAgICAgICAgc2VsZi5wYXVzZSgpO1xuICAgICAgfSxcbiAgICAgIHJlc3VtZSgpIHtcbiAgICAgICAgc2VsZi5yZXN1bWUoKTtcbiAgICAgIH0sXG4gICAgfTtcbiAgfVxuXG4gIHB1YmxpYyBkaXNwb3NlKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnJhZklkICE9PSBudWxsKSB7XG4gICAgICBjYW5jZWxBbmltYXRpb25GcmFtZSh0aGlzLnJhZklkKTtcbiAgICAgIHRoaXMucmFmSWQgPSBudWxsO1xuICAgIH1cbiAgICB0aGlzLnVuc3Vic2NyaWJlQXV0b1NhdmU/LigpO1xuICAgIHRoaXMucGl0Y2hEZXRlY3Rvci5kaXNwb3NlKCk7XG4gICAgdGhpcy5zb3VuZC5kaXNwb3NlKCk7XG4gIH1cbn1cbiIsICJpbXBvcnQgeyBQaXRjaERldGVjdG9yIH0gZnJvbSAnLi9waXRjaERldGVjdG9yJztcbmltcG9ydCB7IG1pZGlUb05vdGVOYW1lLCBPY3RhdmVSYW5nZSwgUGl0Y2hSZWFkaW5nIH0gZnJvbSAnLi90eXBlcyc7XG5cbi8vIFdpZGUgZGV0ZWN0aW9uIHJhbmdlIChDMlx1MjAxM0M2KS4gVGhlIGdhbWUgaXMgYSBuYXJyb3dlciBzcGVjaWFsIGNhc2Ugb2YgdGhpcy5cbmNvbnN0IFRFU1RfUkFOR0U6IE9jdGF2ZVJhbmdlID0ge1xuICBpZDogJ3Rlc3QnLFxuICBsYWJlbDogJ0MyXHUyMDEzQzYnLFxuICByb290TWlkaTogMzYsXG4gIHRvcE1pZGk6IDg0LFxuICB2b2ljZUhpbnQ6ICdUZXN0Jyxcbn07XG5cbmNvbnN0IFRSQUNFX1NFQ09ORFMgPSA2O1xuLy8gVHJhY2Ugb3BhY2l0eSByZWFjaGVzIDEgb25jZSBjbGFyaXR5IGhhcyBzdGF5ZWQgPj0gQ0xBUklUWV9ISUdIIGZvciBTVVNUQUlOX1NFQy5cbmNvbnN0IENMQVJJVFlfSElHSCA9IDAuOTtcbmNvbnN0IFNVU1RBSU5fU0VDID0gMC4wNTtcbmNvbnN0IE1JTl9PUEFDSVRZID0gMC4yO1xuY29uc3QgTUFSR0lOX1BYID0gMzQ7IC8vIHJpZ2h0IG1hcmdpbiByZXNlcnZlZCBmb3IgdGhlIGJpcmQgZG90XG5cbi8vIE1pcnJvcnMgUGl0Y2hXaW5nR2FtZS51cGRhdGUoKSAoZ2xpZGUsIGhvbGQsIHNpbmdpbmcgc3RhdGUpIG9uIGFic29sdXRlIHBpdGNoLCB3aXRoIG5vIG9jdGF2ZSBjbGFtcC5cbmNvbnN0IEJJUkRfTEVSUF9SQVRFID0gMTIuNTtcbmNvbnN0IEJJUkRfU0lOR0lOR19IT0xEX1NFQyA9IDAuMjU7XG5jb25zdCBCSVJEX01JTl9EVCA9IDAuMDAxO1xuY29uc3QgQklSRF9NQVhfRFQgPSAwLjA1O1xuY29uc3QgVFJBQ0VfTE9XID0gNDg7IC8vIEMzXG5jb25zdCBUUkFDRV9ISUdIID0gODE7IC8vIEE1XG5cbmludGVyZmFjZSBUcmFjZVNhbXBsZSB7XG4gIHQ6IG51bWJlcjtcbiAgbWlkaTogbnVtYmVyIHwgbnVsbDtcbiAgb3BhY2l0eTogbnVtYmVyO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFBpdGNoVGVzdGVyRWxlbWVudHMge1xuICBub3RlRWw6IEhUTUxFbGVtZW50O1xuICBoekVsOiBIVE1MRWxlbWVudDtcbiAgbGV2ZWxGaWxsOiBIVE1MRWxlbWVudDtcbiAgY2xhcml0eUZpbGw6IEhUTUxFbGVtZW50O1xuICB0dW5lTmVlZGxlOiBIVE1MRWxlbWVudDtcbiAgY2FudmFzOiBIVE1MQ2FudmFzRWxlbWVudDtcbn1cblxuLyoqIExpdmUgcmVhZG91dCBvZiB3aGF0IHRoZSBwaXRjaCBkZXRlY3RvciBoZWFyczogbm90ZSwgSHosIGNlbnRzLCBjbGFyaXR5LCBsZXZlbCBhbmQgYSB0cmFjZS4gKi9cbmV4cG9ydCBjbGFzcyBQaXRjaFRlc3RlciB7XG4gIHByaXZhdGUgcmFmID0gMDtcbiAgcHJpdmF0ZSBzYW1wbGVzOiBUcmFjZVNhbXBsZVtdID0gW107XG4gIHByaXZhdGUgaGlnaFNpbmNlOiBudW1iZXIgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsYXN0RnJhbWVUID0gMDtcbiAgcHJpdmF0ZSBiaXJkOiB7IG1pZGk6IG51bWJlciB8IG51bGw7IHRhcmdldDogbnVtYmVyOyBzaW5naW5nOiBib29sZWFuOyBsYXN0Vm9pY2VUOiBudW1iZXIgfSA9IHtcbiAgICBtaWRpOiBudWxsLFxuICAgIHRhcmdldDogMCxcbiAgICBzaW5naW5nOiBmYWxzZSxcbiAgICBsYXN0Vm9pY2VUOiAtMTAsXG4gIH07XG5cbiAgLy8gTm90ZSBuYW1lIGlzIHNwbGl0IGludG8gZml4ZWQtd2lkdGggc2xvdHMgKGxldHRlciwgYWNjaWRlbnRhbCwgb2N0YXZlKSBzbyB0aGUgbGF5b3V0IG5ldmVyIHNoaWZ0cy5cbiAgcHJpdmF0ZSByZWFkb25seSBsZXR0ZXJFbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTtcbiAgcHJpdmF0ZSByZWFkb25seSBhY2NpZGVudGFsRWwgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7XG4gIHByaXZhdGUgcmVhZG9ubHkgb2N0YXZlRWwgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7XG5cbiAgY29uc3RydWN0b3IoXG4gICAgcHJpdmF0ZSByZWFkb25seSBkZXRlY3RvcjogUGl0Y2hEZXRlY3RvcixcbiAgICBwcml2YXRlIHJlYWRvbmx5IGVsczogUGl0Y2hUZXN0ZXJFbGVtZW50cyxcbiAgKSB7XG4gICAgZm9yIChjb25zdCBbZWwsIGNsc10gb2YgW1xuICAgICAgW3RoaXMubGV0dGVyRWwsICdwdC1zbG90IHB0LXNsb3QtbGV0dGVyJ10sXG4gICAgICBbdGhpcy5hY2NpZGVudGFsRWwsICdwdC1zbG90IHB0LXNsb3QtYWNjJ10sXG4gICAgICBbdGhpcy5vY3RhdmVFbCwgJ3B0LXNsb3QgcHQtc2xvdC1vY3QnXSxcbiAgICBdIGFzIGNvbnN0KSB7XG4gICAgICBlbC5jbGFzc05hbWUgPSBjbHM7XG4gICAgICBlbHMubm90ZUVsLmFwcGVuZENoaWxkKGVsKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHNldE5vdGUobWlkaTogbnVtYmVyIHwgbnVsbCk6IHZvaWQge1xuICAgIGNvbnN0IG0gPSBtaWRpID09PSBudWxsID8gbnVsbCA6IC9eKFtBLUddKSgjPykoLT9cXGQrKSQvLmV4ZWMobWlkaVRvTm90ZU5hbWUobWlkaSkpO1xuICAgIHRoaXMubGV0dGVyRWwudGV4dENvbnRlbnQgPSBtID8gbVsxXSA6ICdcdTIwMTMnO1xuICAgIHRoaXMuYWNjaWRlbnRhbEVsLnRleHRDb250ZW50ID0gbSA/IG1bMl0gOiAnJztcbiAgICB0aGlzLm9jdGF2ZUVsLnRleHRDb250ZW50ID0gbSA/IG1bM10gOiAnJztcbiAgfVxuXG4gIC8vIEZpeGVkLXdpZHRoIFwiMTA0Ni41IEh6XCIgKHJpZ2h0LWFsaWduZWQgaW4gYSBtb25vc3BhY2UgZm9udCkgc28gZGlnaXRzIGRvbid0IGp1bXAgYXJvdW5kLlxuICBwcml2YXRlIHNldEh6KGh6OiBudW1iZXIgfCBudWxsKTogdm9pZCB7XG4gICAgdGhpcy5lbHMuaHpFbC50ZXh0Q29udGVudCA9IGAkeyhoeiA9PT0gbnVsbCA/ICdcdTIwMTMnIDogaHoudG9GaXhlZCgxKSkucGFkU3RhcnQoNil9IEh6YDtcbiAgfVxuXG4gIHB1YmxpYyBpc1J1bm5pbmcoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMucmFmICE9PSAwO1xuICB9XG5cbiAgcHVibGljIHN0YXJ0KCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnJhZikgcmV0dXJuO1xuICAgIHRoaXMuc2FtcGxlcyA9IFtdO1xuICAgIHRoaXMuaGlnaFNpbmNlID0gbnVsbDtcbiAgICB0aGlzLmxhc3RGcmFtZVQgPSBwZXJmb3JtYW5jZS5ub3coKSAvIDEwMDA7XG4gICAgdGhpcy5iaXJkID0geyBtaWRpOiBudWxsLCB0YXJnZXQ6IDAsIHNpbmdpbmc6IGZhbHNlLCBsYXN0Vm9pY2VUOiAtMTAgfTtcbiAgICBjb25zdCB0aWNrID0gKCkgPT4ge1xuICAgICAgdGhpcy5yYWYgPSByZXF1ZXN0QW5pbWF0aW9uRnJhbWUodGljayk7XG4gICAgICB0aGlzLmZyYW1lKHBlcmZvcm1hbmNlLm5vdygpIC8gMTAwMCk7XG4gICAgfTtcbiAgICB0aGlzLnJhZiA9IHJlcXVlc3RBbmltYXRpb25GcmFtZSh0aWNrKTtcbiAgfVxuXG4gIHB1YmxpYyBzdG9wKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnJhZikgY2FuY2VsQW5pbWF0aW9uRnJhbWUodGhpcy5yYWYpO1xuICAgIHRoaXMucmFmID0gMDtcbiAgICB0aGlzLnNhbXBsZXMgPSBbXTtcbiAgICB0aGlzLmhpZ2hTaW5jZSA9IG51bGw7XG4gICAgdGhpcy5zaG93SWRsZSgpO1xuICAgIHRoaXMuZHJhd1RyYWNlKDApO1xuICB9XG5cbiAgcHVibGljIHNob3dJZGxlKCk6IHZvaWQge1xuICAgIHRoaXMuc2V0Tm90ZShudWxsKTtcbiAgICB0aGlzLnNldEh6KG51bGwpO1xuICAgIHRoaXMuZWxzLmxldmVsRmlsbC5zdHlsZS53aWR0aCA9ICcwJSc7XG4gICAgdGhpcy5lbHMuY2xhcml0eUZpbGwuc3R5bGUud2lkdGggPSAnMCUnO1xuICAgIHRoaXMuZWxzLnR1bmVOZWVkbGUuc3R5bGUubGVmdCA9ICc1MCUnO1xuICB9XG5cbiAgcHJpdmF0ZSBzdGVwQmlyZChyZWFkaW5nOiBQaXRjaFJlYWRpbmcgfCBudWxsLCBub3c6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IGR0ID0gTWF0aC5taW4oQklSRF9NQVhfRFQsIE1hdGgubWF4KEJJUkRfTUlOX0RULCBub3cgLSB0aGlzLmxhc3RGcmFtZVQpKTtcbiAgICB0aGlzLmxhc3RGcmFtZVQgPSBub3c7XG4gICAgY29uc3QgYiA9IHRoaXMuYmlyZDtcbiAgICBpZiAocmVhZGluZykge1xuICAgICAgYi50YXJnZXQgPSByZWFkaW5nLm1pZGk7XG4gICAgICBpZiAoYi5taWRpID09PSBudWxsKSBiLm1pZGkgPSByZWFkaW5nLm1pZGk7XG4gICAgICBiLnNpbmdpbmcgPSB0cnVlO1xuICAgICAgYi5sYXN0Vm9pY2VUID0gbm93O1xuICAgIH0gZWxzZSBpZiAobm93IC0gYi5sYXN0Vm9pY2VUID4gQklSRF9TSU5HSU5HX0hPTERfU0VDKSB7XG4gICAgICBiLnNpbmdpbmcgPSBmYWxzZTtcbiAgICB9XG4gICAgaWYgKGIubWlkaSAhPT0gbnVsbCkgYi5taWRpICs9IChiLnRhcmdldCAtIGIubWlkaSkgKiAoMSAtIE1hdGguZXhwKC1CSVJEX0xFUlBfUkFURSAqIGR0KSk7XG4gIH1cblxuICBwcml2YXRlIGZyYW1lKG5vdzogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3QgcmVhZGluZyA9IHRoaXMuZGV0ZWN0b3IuZGV0ZWN0KFRFU1RfUkFOR0UsIG5vdyk7XG4gICAgdGhpcy5zdGVwQmlyZChyZWFkaW5nLCBub3cpO1xuICAgIGNvbnN0IGxldmVsID0gdGhpcy5kZXRlY3Rvci5nZXRMZXZlbCgpO1xuICAgIHRoaXMuZWxzLmxldmVsRmlsbC5zdHlsZS53aWR0aCA9IGAke01hdGgucm91bmQobGV2ZWwgKiAxMDApfSVgO1xuXG4gICAgaWYgKHJlYWRpbmcgJiYgcmVhZGluZy5jbGFyaXR5ID49IENMQVJJVFlfSElHSCkge1xuICAgICAgaWYgKHRoaXMuaGlnaFNpbmNlID09PSBudWxsKSB0aGlzLmhpZ2hTaW5jZSA9IG5vdztcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5oaWdoU2luY2UgPSBudWxsO1xuICAgIH1cbiAgICBjb25zdCBoZWxkID0gdGhpcy5oaWdoU2luY2UgPT09IG51bGwgPyAwIDogbm93IC0gdGhpcy5oaWdoU2luY2U7XG4gICAgY29uc3Qgb3BhY2l0eSA9IE1JTl9PUEFDSVRZICsgKDEgLSBNSU5fT1BBQ0lUWSkgKiBNYXRoLm1pbigxLCBoZWxkIC8gU1VTVEFJTl9TRUMpO1xuXG4gICAgdGhpcy5zYW1wbGVzLnB1c2goeyB0OiBub3csIG1pZGk6IHJlYWRpbmcgPyByZWFkaW5nLm1pZGkgOiBudWxsLCBvcGFjaXR5IH0pO1xuICAgIHdoaWxlICh0aGlzLnNhbXBsZXMubGVuZ3RoICYmIG5vdyAtIHRoaXMuc2FtcGxlc1swXS50ID4gVFJBQ0VfU0VDT05EUykgdGhpcy5zYW1wbGVzLnNoaWZ0KCk7XG5cbiAgICBpZiAocmVhZGluZykge1xuICAgICAgY29uc3Qgcm91bmRlZCA9IE1hdGgucm91bmQocmVhZGluZy5taWRpKTtcbiAgICAgIGNvbnN0IGNlbnRzID0gTWF0aC5yb3VuZCgocmVhZGluZy5taWRpIC0gcm91bmRlZCkgKiAxMDApO1xuICAgICAgdGhpcy5zZXROb3RlKHJlYWRpbmcubWlkaSk7XG4gICAgICB0aGlzLnNldEh6KHJlYWRpbmcuZnJlcXVlbmN5KTtcbiAgICAgIHRoaXMuZWxzLmNsYXJpdHlGaWxsLnN0eWxlLndpZHRoID0gYCR7TWF0aC5yb3VuZChyZWFkaW5nLmNsYXJpdHkgKiAxMDApfSVgO1xuICAgICAgdGhpcy5lbHMudHVuZU5lZWRsZS5zdHlsZS5sZWZ0ID0gYCR7NTAgKyBNYXRoLm1heCgtNTAsIE1hdGgubWluKDUwLCBjZW50cykpfSVgO1xuICAgIH0gZWxzZSB7XG4gICAgICB0aGlzLnNldE5vdGUobnVsbCk7XG4gICAgICB0aGlzLnNldEh6KG51bGwpO1xuICAgICAgdGhpcy5lbHMuY2xhcml0eUZpbGwuc3R5bGUud2lkdGggPSAnMCUnO1xuICAgICAgdGhpcy5lbHMudHVuZU5lZWRsZS5zdHlsZS5sZWZ0ID0gJzUwJSc7XG4gICAgfVxuICAgIHRoaXMuZHJhd1RyYWNlKG5vdyk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdUcmFjZShub3c6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IGNhbnZhcyA9IHRoaXMuZWxzLmNhbnZhcztcbiAgICBjb25zdCBkcHIgPSB3aW5kb3cuZGV2aWNlUGl4ZWxSYXRpbyB8fCAxO1xuICAgIGNvbnN0IHcgPSBNYXRoLm1heCgxLCBNYXRoLnJvdW5kKGNhbnZhcy5jbGllbnRXaWR0aCAqIGRwcikpO1xuICAgIGNvbnN0IGggPSBNYXRoLm1heCgxLCBNYXRoLnJvdW5kKGNhbnZhcy5jbGllbnRIZWlnaHQgKiBkcHIpKTtcbiAgICBpZiAoY2FudmFzLndpZHRoICE9PSB3IHx8IGNhbnZhcy5oZWlnaHQgIT09IGgpIHtcbiAgICAgIGNhbnZhcy53aWR0aCA9IHc7XG4gICAgICBjYW52YXMuaGVpZ2h0ID0gaDtcbiAgICB9XG4gICAgY29uc3QgY3R4ID0gY2FudmFzLmdldENvbnRleHQoJzJkJyk7XG4gICAgaWYgKCFjdHgpIHJldHVybjtcbiAgICBjdHguY2xlYXJSZWN0KDAsIDAsIHcsIGgpO1xuXG4gICAgLy8gRml4ZWQgc2NhbGU6IHNlbWl0b25lIGxpbmVzLCB0aGlja2VyIGxpbmUgKyBsYWJlbCBhdCBlYWNoIEMgKHdoZXJlIHRoZSBvY3RhdmUgbnVtYmVyIGNoYW5nZXMpLlxuICAgIGNvbnN0IHkgPSAobWlkaTogbnVtYmVyKSA9PiBoIC0gKChtaWRpIC0gKFRSQUNFX0xPVyAtIDAuNSkpIC8gKFRSQUNFX0hJR0ggLSBUUkFDRV9MT1cgKyAxKSkgKiBoO1xuICAgIGN0eC5mb250ID0gYGJvbGQgJHtNYXRoLnJvdW5kKDEyICogZHByKX1weCBzeXN0ZW0tdWksIHNhbnMtc2VyaWZgO1xuICAgIGN0eC50ZXh0QmFzZWxpbmUgPSAnYm90dG9tJztcbiAgICBmb3IgKGxldCBtID0gVFJBQ0VfTE9XOyBtIDw9IFRSQUNFX0hJR0g7IG0rKykge1xuICAgICAgY29uc3QgaXNDID0gbSAlIDEyID09PSAwO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gaXNDID8gJyM3REQzRkMnIDogJyNFMEYyRkUnO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IChpc0MgPyAyIDogMSkgKiBkcHI7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHgubW92ZVRvKDAsIHkobSkpO1xuICAgICAgY3R4LmxpbmVUbyh3LCB5KG0pKTtcbiAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIGlmIChpc0MpIHtcbiAgICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjMDM2OUExJztcbiAgICAgICAgY3R4LmZpbGxUZXh0KG1pZGlUb05vdGVOYW1lKG0pLCA2ICogZHByLCB5KG0pIC0gMyAqIGRwcik7XG4gICAgICB9XG4gICAgfVxuXG4gICAgY29uc3QgcGxvdFJpZ2h0ID0gdyAtIE1BUkdJTl9QWCAqIGRwcjtcbiAgICBjb25zdCB4T2YgPSAodDogbnVtYmVyKSA9PiBwbG90UmlnaHQgLSAoKG5vdyAtIHQpIC8gVFJBQ0VfU0VDT05EUykgKiBwbG90UmlnaHQ7XG4gICAgY29uc3QgY2xhbXBZID0gKHY6IG51bWJlcikgPT4gTWF0aC5tYXgoMCwgTWF0aC5taW4oaCwgdikpO1xuXG4gICAgLy8gVHJhY2U6IG9wYWNpdHkgcmFtcHMgdG8gMSBhZnRlciBjbGFyaXR5IHN0YXlzIGhpZ2ggZm9yIFNVU1RBSU5fU0VDLCBzbyBzaGFreSBkZXRlY3Rpb25zIGxvb2sgZmFpbnQuXG4gICAgY3R4LmxpbmVXaWR0aCA9IDIuNSAqIGRwcjtcbiAgICBjdHgubGluZUpvaW4gPSAncm91bmQnO1xuICAgIGN0eC5saW5lQ2FwID0gJ3JvdW5kJztcbiAgICBmb3IgKGxldCBpID0gMTsgaSA8IHRoaXMuc2FtcGxlcy5sZW5ndGg7IGkrKykge1xuICAgICAgY29uc3QgcHJldiA9IHRoaXMuc2FtcGxlc1tpIC0gMV07XG4gICAgICBjb25zdCBjdXIgPSB0aGlzLnNhbXBsZXNbaV07XG4gICAgICBpZiAocHJldi5taWRpID09PSBudWxsIHx8IGN1ci5taWRpID09PSBudWxsKSBjb250aW51ZTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9IGByZ2JhKDIsIDEzMiwgMTk5LCAke2N1ci5vcGFjaXR5LnRvRml4ZWQoMil9KWA7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHgubW92ZVRvKHhPZihwcmV2LnQpLCBjbGFtcFkoeShwcmV2Lm1pZGkpKSk7XG4gICAgICBjdHgubGluZVRvKHhPZihjdXIudCksIGNsYW1wWSh5KGN1ci5taWRpKSkpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuICAgIH1cblxuICAgIC8vIEJpcmQgZG90IGluIHRoZSByaWdodCBtYXJnaW46IHdoZXJlIHRoZSBiaXJkIHdvdWxkIGJlLCBmaWxsZWQgd2hpbGUgXCJzaW5naW5nXCIsIGhvbGxvdyB3aGVuIGlkbGUuXG4gICAgaWYgKHRoaXMucmFmICE9PSAwICYmIHRoaXMuYmlyZC5taWRpICE9PSBudWxsKSB7XG4gICAgICBjb25zdCBiaXJkTWlkaSA9IHRoaXMuYmlyZC5taWRpO1xuICAgICAgY29uc3QgY3ggPSBwbG90UmlnaHQgKyAoTUFSR0lOX1BYICogZHByKSAvIDI7XG4gICAgICBjb25zdCBjeSA9IGNsYW1wWSh5KGJpcmRNaWRpKSk7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguYXJjKGN4LCBjeSwgNyAqIGRwciwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgaWYgKHRoaXMuYmlyZC5zaW5naW5nKSB7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSAnI0Y5NzMxNic7XG4gICAgICAgIGN0eC5maWxsKCk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBjdHgubGluZVdpZHRoID0gMi41ICogZHByO1xuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSAnI0Y5NzMxNic7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgfVxufVxuIiwgImltcG9ydCB7IFBpdGNoV2luZ0dhbWUgfSBmcm9tICcuL2dhbWUnO1xuaW1wb3J0IHsgUGl0Y2hUZXN0ZXIgfSBmcm9tICcuL3BpdGNoVGVzdGVyJztcbmltcG9ydCB7IGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24gfSBmcm9tICcuL3NvdW5kJztcbmltcG9ydCB7IEdhbWVQdWJsaWNTdGF0ZSwgTWljQmxvY2tSZWFzb24sIE1pY1N0YXR1cywgT0NUQVZFX1JBTkdFUyB9IGZyb20gJy4vdHlwZXMnO1xuXG5mdW5jdGlvbiBieUlkPFQgZXh0ZW5kcyBIVE1MRWxlbWVudD4oaWQ6IHN0cmluZyk6IFQge1xuICBjb25zdCBlbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKGlkKTtcbiAgaWYgKCFlbCkge1xuICAgIHRocm93IG5ldyBFcnJvcihgTWlzc2luZyByZXF1aXJlZCBET00gZWxlbWVudCAjJHtpZH1gKTtcbiAgfVxuICByZXR1cm4gZWwgYXMgVDtcbn1cblxuZnVuY3Rpb24gZm9ybWF0TWljU3RhdHVzKFxuICBzdGF0dXM6IE1pY1N0YXR1cyxcbiAgbWljRXJyb3I6IHN0cmluZyxcbiAgcmVhc29uOiBNaWNCbG9ja1JlYXNvbixcbik6IHsgaHVkVGV4dDogc3RyaW5nOyB0aXRsZVRleHQ6IHN0cmluZzsgaGVscFRleHQ6IHN0cmluZzsgdG9uZTogc3RyaW5nIH0ge1xuICBzd2l0Y2ggKHN0YXR1cykge1xuICAgIGNhc2UgJ2FjdGl2ZSc6XG4gICAgICByZXR1cm4ge1xuICAgICAgICBodWRUZXh0OiAnTWljOiBMaXN0ZW5pbmcnLFxuICAgICAgICB0aXRsZVRleHQ6ICdNaWM6IEFjdGl2ZSBcdTIwMTQgcmVhZHkgdG8gc2luZyEnLFxuICAgICAgICBoZWxwVGV4dDogJycsXG4gICAgICAgIHRvbmU6ICdhY3RpdmUnLFxuICAgICAgfTtcbiAgICBjYXNlICdyZXF1ZXN0aW5nJzpcbiAgICAgIHJldHVybiB7XG4gICAgICAgIGh1ZFRleHQ6ICdNaWM6IFdhaXRpbmcgZm9yIHBlcm1pc3Npb24uLi4nLFxuICAgICAgICB0aXRsZVRleHQ6ICdNaWM6IFdhaXRpbmcgZm9yIHBlcm1pc3Npb24uLi4nLFxuICAgICAgICBoZWxwVGV4dDogJycsXG4gICAgICAgIHRvbmU6ICdwZW5kaW5nJyxcbiAgICAgIH07XG4gICAgY2FzZSAnZGVuaWVkJzpcbiAgICBjYXNlICd1bmF2YWlsYWJsZSc6IHtcbiAgICAgIHN3aXRjaCAocmVhc29uKSB7XG4gICAgICAgIGNhc2UgJ29wYXF1ZV9vcmlnaW4nOlxuICAgICAgICAgIHJldHVybiB7XG4gICAgICAgICAgICBodWRUZXh0OiAnTWljOiBCbG9ja2VkIGJ5IGZyYW1lJyxcbiAgICAgICAgICAgIHRpdGxlVGV4dDogJ01pYzogQmxvY2tlZCBieSBzYW5kYm94ZWQgZnJhbWUnLFxuICAgICAgICAgICAgaGVscFRleHQ6XG4gICAgICAgICAgICAgICdDaHJvbWUgYmxvY2tzIG1pY3JvcGhvbmUgYWNjZXNzIGluc2lkZSBhIHNhbmRib3hlZC9vcGFxdWUgZnJhbWUgZXZlbiB3aGVuIG1pYyBpcyBhbGxvd2VkIGluIGJyb3dzZXIgc2V0dGluZ3MuIE9wZW4gb24gYSBzdGFuZGFsb25lIEhUVFBTIG9yIGxvY2FsaG9zdCBwYWdlIHRvIHNpbmcsIG9yIHVzZSBEZWJ1ZyBcdTIxOTIgQ2xpY2sgdG8gRHJhZyBpbiBTZXR0aW5ncy4nLFxuICAgICAgICAgICAgdG9uZTogJ3dhcm4nLFxuICAgICAgICAgIH07XG4gICAgICAgIGNhc2UgJ2luc2VjdXJlX2NvbnRleHQnOlxuICAgICAgICAgIHJldHVybiB7XG4gICAgICAgICAgICBodWRUZXh0OiAnTWljOiBIVFRQUyByZXF1aXJlZCcsXG4gICAgICAgICAgICB0aXRsZVRleHQ6ICdNaWM6IEhUVFBTIHJlcXVpcmVkJyxcbiAgICAgICAgICAgIGhlbHBUZXh0OlxuICAgICAgICAgICAgICAnWW91ciBicm93c2VyIHJlcXVpcmVzIGEgc2VjdXJlIEhUVFBTIChvciBsb2NhbGhvc3QpIHBhZ2UgZm9yIG1pY3JvcGhvbmUgYWNjZXNzLiBPcGVuIG92ZXIgSFRUUFMgdG8gc2luZywgb3IgdXNlIERlYnVnIFx1MjE5MiBDbGljayB0byBEcmFnIGluIFNldHRpbmdzLicsXG4gICAgICAgICAgICB0b25lOiAnd2FybicsXG4gICAgICAgICAgfTtcbiAgICAgICAgY2FzZSAncGVybWlzc2lvbnNfcG9saWN5JzpcbiAgICAgICAgICByZXR1cm4ge1xuICAgICAgICAgICAgaHVkVGV4dDogJ01pYzogQmxvY2tlZCBieSBmcmFtZScsXG4gICAgICAgICAgICB0aXRsZVRleHQ6ICdNaWM6IEJsb2NrZWQgYnkgaG9zdCBmcmFtZSBwb2xpY3knLFxuICAgICAgICAgICAgaGVscFRleHQ6XG4gICAgICAgICAgICAgICdUaGUgZW1iZWRkaW5nIHBhZ2UgZG9lcyBub3QgYWxsb3cgbWljcm9waG9uZSBhY2Nlc3MgaW4gdGhpcyBmcmFtZS4gT3BlbiB0aGUgZ2FtZSBzdGFuZGFsb25lIHRvIHNpbmcsIG9yIHVzZSBEZWJ1ZyBcdTIxOTIgQ2xpY2sgdG8gRHJhZyBpbiBTZXR0aW5ncy4nLFxuICAgICAgICAgICAgdG9uZTogJ3dhcm4nLFxuICAgICAgICAgIH07XG4gICAgICAgIGNhc2UgJ2F1ZGlvX3Nlc3Npb24nOlxuICAgICAgICAgIHJldHVybiB7XG4gICAgICAgICAgICBodWRUZXh0OiAnTWljOiBBdWRpbyBzZXNzaW9uIGJsb2NrZWQnLFxuICAgICAgICAgICAgdGl0bGVUZXh0OiAnTWljOiBCbG9ja2VkIGJ5IG1vYmlsZSBhdWRpbyBzZXNzaW9uJyxcbiAgICAgICAgICAgIGhlbHBUZXh0OlxuICAgICAgICAgICAgICAnVGhpcyBtb2JpbGUgYnJvd3NlciBvciBhcHAgYXVkaW8gc2Vzc2lvbiBibG9ja3MgbWljcm9waG9uZSBjYXB0dXJlIGluc2lkZSB0aGlzIHZpZXcuIE9wZW4gZGlyZWN0bHkgaW4gU2FmYXJpL0Nocm9tZSB0byBzaW5nLCBvciB1c2UgRGVidWcgXHUyMTkyIENsaWNrIHRvIERyYWcgaW4gU2V0dGluZ3MuJyxcbiAgICAgICAgICAgIHRvbmU6ICd3YXJuJyxcbiAgICAgICAgICB9O1xuICAgICAgICBjYXNlICdwZXJtaXNzaW9uX2RlbmllZCc6XG4gICAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICAgIGh1ZFRleHQ6ICdNaWM6IFBlcm1pc3Npb24gYmxvY2tlZCcsXG4gICAgICAgICAgICB0aXRsZVRleHQ6ICdNaWM6IFBlcm1pc3Npb24gYmxvY2tlZCBcdTIwMTQgdGFwIHRvIHJldHJ5JyxcbiAgICAgICAgICAgIGhlbHBUZXh0OlxuICAgICAgICAgICAgICAnQWxsb3cgbWljcm9waG9uZSBhY2Nlc3MgaW4geW91ciBicm93c2VyIHNpdGUgc2V0dGluZ3MgYW5kIHRhcCBhYm92ZSB0byByZXRyeSwgb3IgdXNlIERlYnVnIFx1MjE5MiBDbGljayB0byBEcmFnIGluIFNldHRpbmdzLicsXG4gICAgICAgICAgICB0b25lOiAnd2FybicsXG4gICAgICAgICAgfTtcbiAgICAgICAgY2FzZSAnbm90X2ZvdW5kJzpcbiAgICAgICAgICByZXR1cm4ge1xuICAgICAgICAgICAgaHVkVGV4dDogJ01pYzogTm90IGZvdW5kJyxcbiAgICAgICAgICAgIHRpdGxlVGV4dDogJ01pYzogTm8gbWljcm9waG9uZSBmb3VuZCBcdTIwMTQgdGFwIHRvIHJldHJ5JyxcbiAgICAgICAgICAgIGhlbHBUZXh0OlxuICAgICAgICAgICAgICAnQ29ubmVjdCBhIG1pY3JvcGhvbmUgYW5kIHRhcCBhYm92ZSB0byByZXRyeSwgb3IgdXNlIERlYnVnIFx1MjE5MiBDbGljayB0byBEcmFnIGluIFNldHRpbmdzLicsXG4gICAgICAgICAgICB0b25lOiAnd2FybicsXG4gICAgICAgICAgfTtcbiAgICAgICAgY2FzZSAnYnVzeSc6XG4gICAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICAgIGh1ZFRleHQ6ICdNaWM6IEJ1c3knLFxuICAgICAgICAgICAgdGl0bGVUZXh0OiAnTWljOiBCdXN5IGluIGFub3RoZXIgYXBwIFx1MjAxNCB0YXAgdG8gcmV0cnknLFxuICAgICAgICAgICAgaGVscFRleHQ6XG4gICAgICAgICAgICAgICdDbG9zZSBvdGhlciBhcHBzIHVzaW5nIHlvdXIgbWljcm9waG9uZSBhbmQgdGFwIGFib3ZlIHRvIHJldHJ5LCBvciB1c2UgRGVidWcgXHUyMTkyIENsaWNrIHRvIERyYWcgaW4gU2V0dGluZ3MuJyxcbiAgICAgICAgICAgIHRvbmU6ICd3YXJuJyxcbiAgICAgICAgICB9O1xuICAgICAgICBkZWZhdWx0OiB7XG4gICAgICAgICAgY29uc3QgZGV0YWlsID0gbWljRXJyb3IgPyBgICgke21pY0Vycm9yfSlgIDogJyc7XG4gICAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICAgIGh1ZFRleHQ6IGBNaWM6IFVuYXZhaWxhYmxlJHtkZXRhaWx9YCxcbiAgICAgICAgICAgIHRpdGxlVGV4dDogYE1pYzogVW5hdmFpbGFibGUke2RldGFpbH0gXHUyMDE0IHRhcCB0byByZXRyeWAsXG4gICAgICAgICAgICBoZWxwVGV4dDpcbiAgICAgICAgICAgICAgJ01pY3JvcGhvbmUgY2FwdHVyZSBpcyB1bmF2YWlsYWJsZSBpbiB0aGlzIGJyb3dzZXIgY29udGV4dC4gWW91IGNhbiBzdGlsbCBwbGF5IHVzaW5nIERlYnVnIFx1MjE5MiBDbGljayB0byBEcmFnIGluIFNldHRpbmdzLicsXG4gICAgICAgICAgICB0b25lOiAnd2FybicsXG4gICAgICAgICAgfTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH1cbiAgICBkZWZhdWx0OiB7XG4gICAgICBjb25zdCBkZXRhaWwgPSBtaWNFcnJvciA/IGAgKCR7bWljRXJyb3J9KWAgOiAnJztcbiAgICAgIHJldHVybiB7XG4gICAgICAgIGh1ZFRleHQ6ICdNaWM6IE9mZicsXG4gICAgICAgIHRpdGxlVGV4dDogZGV0YWlsID8gYE1pYzogT2ZmJHtkZXRhaWx9IFx1MjAxNCB0YXAgdG8gZW5hYmxlYCA6ICdUYXAgdG8gRW5hYmxlIE1pY3JvcGhvbmUnLFxuICAgICAgICBoZWxwVGV4dDogJycsXG4gICAgICAgIHRvbmU6IGRldGFpbCA/ICd3YXJuJyA6ICdpZGxlJyxcbiAgICAgIH07XG4gICAgfVxuICB9XG59XG5cbmFzeW5jIGZ1bmN0aW9uIGJvb3RzdHJhcCgpOiBQcm9taXNlPHZvaWQ+IHtcbiAgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpO1xuICBpZiAoZG9jdW1lbnQuZm9udHMgJiYgZG9jdW1lbnQuZm9udHMucmVhZHkpIHtcbiAgICBhd2FpdCBkb2N1bWVudC5mb250cy5yZWFkeS5jYXRjaCgoKSA9PiB7fSk7XG4gIH1cblxuICBjb25zdCBjYW52YXMgPSBieUlkPEhUTUxDYW52YXNFbGVtZW50PignZ2FtZS1jYW52YXMnKTtcbiAgY29uc3QgdGl0bGVPdmVybGF5ID0gYnlJZDxIVE1MRGl2RWxlbWVudD4oJ3RpdGxlLW92ZXJsYXknKTtcbiAgY29uc3QgZ2FtZW92ZXJPdmVybGF5ID0gYnlJZDxIVE1MRGl2RWxlbWVudD4oJ2dhbWVvdmVyLW92ZXJsYXknKTtcbiAgY29uc3Qgc2V0dGluZ3NPdmVybGF5ID0gYnlJZDxIVE1MRGl2RWxlbWVudD4oJ3NldHRpbmdzLW92ZXJsYXknKTtcbiAgY29uc3QgaHVkQmFyID0gYnlJZDxIVE1MRGl2RWxlbWVudD4oJ2h1ZC1iYXInKTtcbiAgY29uc3Qgb2N0YXZlR3JpZCA9IGJ5SWQ8SFRNTERpdkVsZW1lbnQ+KCdvY3RhdmUtZ3JpZCcpO1xuICBjb25zdCB0aXRsZU1pY0J0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCd0aXRsZS1taWMtYnRuJyk7XG4gIGNvbnN0IHRpdGxlTWljVGV4dCA9IGJ5SWQ8SFRNTFNwYW5FbGVtZW50PigndGl0bGUtbWljLXRleHQnKTtcbiAgY29uc3QgbWljSGVscEJveCA9IGJ5SWQ8SFRNTERpdkVsZW1lbnQ+KCdtaWMtaGVscC1ib3gnKTtcbiAgY29uc3QgbWljSGVscFRleHQgPSBieUlkPEhUTUxQYXJhZ3JhcGhFbGVtZW50PignbWljLWhlbHAtdGV4dCcpO1xuICBjb25zdCBtaWNIZWxwRHJhZ0J0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdtaWMtaGVscC1kcmFnLWJ0bicpO1xuICBjb25zdCBtaWNIZWxwU2V0dGluZ3NCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PignbWljLWhlbHAtc2V0dGluZ3MtYnRuJyk7XG4gIGNvbnN0IHRpdGxlU2V0dGluZ3NCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PigndGl0bGUtc2V0dGluZ3MtYnRuJyk7XG4gIGNvbnN0IGh1ZFNldHRpbmdzQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ2h1ZC1zZXR0aW5ncy1idG4nKTtcbiAgY29uc3QgdG9nZ2xlTm90ZVJhaWxCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PigndG9nZ2xlLW5vdGUtcmFpbC1idG4nKTtcbiAgY29uc3QgdG9nZ2xlQ2xpY2tEcmFnQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ3RvZ2dsZS1jbGljay1kcmFnLWJ0bicpO1xuICBjb25zdCBzZXR0aW5nc0Nsb3NlQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ3NldHRpbmdzLWNsb3NlLWJ0bicpO1xuICBjb25zdCBzdGFydEJ0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdzdGFydC1idG4nKTtcbiAgY29uc3QgcmVzdGFydEJ0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdyZXN0YXJ0LWJ0bicpO1xuICBjb25zdCBjaGFuZ2VPY3RhdmVCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PignY2hhbmdlLW9jdGF2ZS1idG4nKTtcbiAgY29uc3QgbWljQmFkZ2UgPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PignbWljLWJhZGdlJyk7XG4gIGNvbnN0IG1pY0JhZGdlVGV4dCA9IGJ5SWQ8SFRNTFNwYW5FbGVtZW50PignbWljLWJhZGdlLXRleHQnKTtcbiAgY29uc3QgdGl0bGVCZXN0ID0gYnlJZDxIVE1MRGl2RWxlbWVudD4oJ3RpdGxlLWJlc3QnKTtcbiAgY29uc3QgZmluYWxTY29yZUVsID0gYnlJZDxIVE1MU3BhbkVsZW1lbnQ+KCdmaW5hbC1zY29yZScpO1xuICBjb25zdCBiZXN0U2NvcmVFbCA9IGJ5SWQ8SFRNTFNwYW5FbGVtZW50PignYmVzdC1zY29yZScpO1xuICBjb25zdCBnYW1lb3Zlck9jdGF2ZUVsID0gYnlJZDxIVE1MU3BhbkVsZW1lbnQ+KCdnYW1lb3Zlci1vY3RhdmUnKTtcblxuICBjb25zdCBwdFRvZ2dsZUJ0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdwdC10b2dnbGUtYnRuJyk7XG4gIGNvbnN0IHB0QmFja0J0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdwdC1iYWNrLWJ0bicpO1xuICBjb25zdCBvcGVuUGl0Y2hUZXN0QnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ29wZW4tcGl0Y2gtdGVzdC1idG4nKTtcbiAgY29uc3QgcGl0Y2hUZXN0T3ZlcmxheSA9IGJ5SWQ8SFRNTERpdkVsZW1lbnQ+KCdwaXRjaHRlc3Qtb3ZlcmxheScpO1xuXG4gIGNvbnN0IG9jdGF2ZUJ1dHRvbnMgPSBuZXcgTWFwPHN0cmluZywgSFRNTEJ1dHRvbkVsZW1lbnQ+KCk7XG4gIGxldCBzZXR0aW5nc09wZW4gPSBmYWxzZTtcbiAgbGV0IHBpdGNoVGVzdE9wZW4gPSBmYWxzZTtcbiAgbGV0IHBhdXNlZEZvclNldHRpbmdzID0gZmFsc2U7XG5cbiAgLy8gQnVpbGQgcXVpY2stdGFwIG9jdGF2ZSBzZWxlY3RvciBwaWxsc1xuICBmb3IgKGNvbnN0IG9jdCBvZiBPQ1RBVkVfUkFOR0VTKSB7XG4gICAgY29uc3QgYnRuID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7XG4gICAgYnRuLnR5cGUgPSAnYnV0dG9uJztcbiAgICBidG4uY2xhc3NOYW1lID0gJ29jdGF2ZS1waWxsJztcbiAgICBidG4uZGF0YXNldC5vY3RhdmVJZCA9IG9jdC5pZDtcbiAgICBidG4uaW5uZXJIVE1MID0gYDxzcGFuIGNsYXNzPVwib2N0YXZlLW5vdGVzXCI+JHtvY3QubGFiZWx9PC9zcGFuPjxzcGFuIGNsYXNzPVwib2N0YXZlLWhpbnRcIj4ke29jdC52b2ljZUhpbnR9PC9zcGFuPmA7XG4gICAgb2N0YXZlR3JpZC5hcHBlbmRDaGlsZChidG4pO1xuICAgIG9jdGF2ZUJ1dHRvbnMuc2V0KG9jdC5pZCwgYnRuKTtcbiAgfVxuXG4gIGNvbnN0IHVwZGF0ZVVpID0gKHN0YXRlOiBHYW1lUHVibGljU3RhdGUpID0+IHtcblxuICAgIHRpdGxlT3ZlcmxheS5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCBzdGF0ZS5zY3JlZW4gIT09ICd0aXRsZScgfHwgc2V0dGluZ3NPcGVuKTtcbiAgICBnYW1lb3Zlck92ZXJsYXkuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgc3RhdGUuc2NyZWVuICE9PSAnZ2FtZW92ZXInIHx8IHNldHRpbmdzT3Blbik7XG4gICAgc2V0dGluZ3NPdmVybGF5LmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsICFzZXR0aW5nc09wZW4gfHwgcGl0Y2hUZXN0T3Blbik7XG4gICAgcGl0Y2hUZXN0T3ZlcmxheS5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCAhc2V0dGluZ3NPcGVuIHx8ICFwaXRjaFRlc3RPcGVuKTtcbiAgICBodWRCYXIuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgc3RhdGUuc2NyZWVuID09PSAndGl0bGUnKTtcblxuICAgIC8vIFN5bmMgYWN0aXZlIG9jdGF2ZSBwaWxsXG4gICAgZm9yIChjb25zdCBbaWQsIGJ0bl0gb2Ygb2N0YXZlQnV0dG9ucykge1xuICAgICAgY29uc3QgYWN0aXZlID0gaWQgPT09IHN0YXRlLm9jdGF2ZUlkO1xuICAgICAgYnRuLmNsYXNzTGlzdC50b2dnbGUoJ3NlbGVjdGVkJywgYWN0aXZlKTtcbiAgICAgIGJ0bi5zZXRBdHRyaWJ1dGUoJ2FyaWEtcHJlc3NlZCcsIGFjdGl2ZSA/ICd0cnVlJyA6ICdmYWxzZScpO1xuICAgIH1cblxuICAgIC8vIEJlc3Qgc2NvcmUgYmFkZ2Ugb24gdGl0bGVcbiAgICBpZiAoc3RhdGUuaGlnaFNjb3JlID4gMCkge1xuICAgICAgdGl0bGVCZXN0LnRleHRDb250ZW50ID0gYEJlc3QgU2NvcmU6ICR7c3RhdGUuaGlnaFNjb3JlfWA7XG4gICAgICB0aXRsZUJlc3QuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRpdGxlQmVzdC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICB9XG5cbiAgICAvLyBHYW1lIG92ZXIgc3RhdHNcbiAgICBmaW5hbFNjb3JlRWwudGV4dENvbnRlbnQgPSBTdHJpbmcoc3RhdGUuc2NvcmUpO1xuICAgIGJlc3RTY29yZUVsLnRleHRDb250ZW50ID0gU3RyaW5nKHN0YXRlLmhpZ2hTY29yZSk7XG4gICAgZ2FtZW92ZXJPY3RhdmVFbC50ZXh0Q29udGVudCA9IHN0YXRlLm9jdGF2ZUlkLnJlcGxhY2UoJy0nLCAnXHUyMDEzJyk7XG5cbiAgICAvLyBTZXR0aW5ncyB0b2dnbGVzXG4gICAgdG9nZ2xlTm90ZVJhaWxCdG4udGV4dENvbnRlbnQgPSBzdGF0ZS5zaG93Tm90ZVJhaWwgPyAnT04nIDogJ09GRic7XG4gICAgdG9nZ2xlTm90ZVJhaWxCdG4uc2V0QXR0cmlidXRlKCdhcmlhLXByZXNzZWQnLCBzdGF0ZS5zaG93Tm90ZVJhaWwgPyAndHJ1ZScgOiAnZmFsc2UnKTtcblxuICAgIHRvZ2dsZUNsaWNrRHJhZ0J0bi50ZXh0Q29udGVudCA9IHN0YXRlLmNsaWNrVG9EcmFnID8gJ09OJyA6ICdPRkYnO1xuICAgIHRvZ2dsZUNsaWNrRHJhZ0J0bi5zZXRBdHRyaWJ1dGUoJ2FyaWEtcHJlc3NlZCcsIHN0YXRlLmNsaWNrVG9EcmFnID8gJ3RydWUnIDogJ2ZhbHNlJyk7XG5cbiAgICAvLyBNaWMgc3RhdHVzIGJ1dHRvbiAodGl0bGUpIGFuZCBIVUQgYmFkZ2VcbiAgICBjb25zdCBtaWNSZWFkeSA9IHN0YXRlLm1pY1N0YXR1cyA9PT0gJ2FjdGl2ZSc7XG4gICAgY29uc3QgY2FuU3RhcnQgPSBzdGF0ZS5jbGlja1RvRHJhZyB8fCBtaWNSZWFkeTtcblxuICAgIGlmIChzdGF0ZS5jbGlja1RvRHJhZykge1xuICAgICAgdGl0bGVNaWNUZXh0LnRleHRDb250ZW50ID0gJ0RlYnVnOiBDbGljayB0byBEcmFnIChNaWMgT3ZlcnJpZGRlbiknO1xuICAgICAgdGl0bGVNaWNCdG4uZGF0YXNldC50b25lID0gJ2FjdGl2ZSc7XG4gICAgICBtaWNCYWRnZVRleHQudGV4dENvbnRlbnQgPSAnRGVidWc6IENsaWNrIHRvIERyYWcnO1xuICAgICAgbWljQmFkZ2UuZGF0YXNldC50b25lID0gJ2FjdGl2ZSc7XG4gICAgICBtaWNIZWxwQm94LmNsYXNzTGlzdC5hZGQoJ2hpZGRlbicpO1xuICAgIH0gZWxzZSB7XG4gICAgICBjb25zdCBpbmZvID0gZm9ybWF0TWljU3RhdHVzKHN0YXRlLm1pY1N0YXR1cywgc3RhdGUubWljRXJyb3IsIHN0YXRlLm1pY0Jsb2NrUmVhc29uKTtcbiAgICAgIHRpdGxlTWljVGV4dC50ZXh0Q29udGVudCA9IGluZm8udGl0bGVUZXh0O1xuICAgICAgdGl0bGVNaWNCdG4uZGF0YXNldC50b25lID0gaW5mby50b25lO1xuICAgICAgbWljQmFkZ2VUZXh0LnRleHRDb250ZW50ID0gaW5mby5odWRUZXh0O1xuICAgICAgbWljQmFkZ2UuZGF0YXNldC50b25lID0gaW5mby50b25lO1xuICAgICAgaWYgKGluZm8uaGVscFRleHQpIHtcbiAgICAgICAgbWljSGVscFRleHQudGV4dENvbnRlbnQgPSBpbmZvLmhlbHBUZXh0O1xuICAgICAgICBtaWNIZWxwQm94LmNsYXNzTGlzdC5yZW1vdmUoJ2hpZGRlbicpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgbWljSGVscEJveC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBHYXRlIFN0YXJ0ICYgUmVzdGFydCBvbiBhY3RpdmUgbWljIHVubGVzcyBDbGljayB0byBEcmFnIGRlYnVnIG1vZGUgb3ZlcnJpZGVzIGl0XG4gICAgc3RhcnRCdG4uZGlzYWJsZWQgPSAhY2FuU3RhcnQ7XG4gICAgc3RhcnRCdG4udGV4dENvbnRlbnQgPSAnU1RBUlQnO1xuICAgIHJlc3RhcnRCdG4uZGlzYWJsZWQgPSAhY2FuU3RhcnQ7XG4gIH07XG5cbiAgY29uc3QgZ2FtZSA9IG5ldyBQaXRjaFdpbmdHYW1lKGNhbnZhcywgeyBvblN0YXRlQ2hhbmdlOiB1cGRhdGVVaSB9KTtcblxuICBjb25zdCBwaXRjaFRlc3RlciA9IG5ldyBQaXRjaFRlc3RlcihnYW1lLmdldFBpdGNoRGV0ZWN0b3IoKSwge1xuICAgIG5vdGVFbDogYnlJZDxIVE1MRWxlbWVudD4oJ3B0LW5vdGUnKSxcbiAgICBoekVsOiBieUlkPEhUTUxFbGVtZW50PigncHQtaHonKSxcbiAgICBsZXZlbEZpbGw6IGJ5SWQ8SFRNTEVsZW1lbnQ+KCdwdC1sZXZlbCcpLFxuICAgIGNsYXJpdHlGaWxsOiBieUlkPEhUTUxFbGVtZW50PigncHQtY2xhcml0eScpLFxuICAgIHR1bmVOZWVkbGU6IGJ5SWQ8SFRNTEVsZW1lbnQ+KCdwdC1uZWVkbGUnKSxcbiAgICBjYW52YXM6IGJ5SWQ8SFRNTENhbnZhc0VsZW1lbnQ+KCdwdC1jYW52YXMnKSxcbiAgfSk7XG5cbiAgY29uc3Qgc2V0VGVzdEJ1dHRvbiA9IChydW5uaW5nOiBib29sZWFuLCBsYWJlbD86IHN0cmluZykgPT4ge1xuICAgIHB0VG9nZ2xlQnRuLnRleHRDb250ZW50ID0gbGFiZWwgPz8gKHJ1bm5pbmcgPyAnU1RPUCBURVNUJyA6ICdTVEFSVCBURVNUJyk7XG4gICAgcHRUb2dnbGVCdG4uc2V0QXR0cmlidXRlKCdhcmlhLXByZXNzZWQnLCBydW5uaW5nID8gJ3RydWUnIDogJ2ZhbHNlJyk7XG4gIH07XG5cbiAgY29uc3Qgc3RvcFBpdGNoVGVzdCA9ICgpID0+IHtcbiAgICBwaXRjaFRlc3Rlci5zdG9wKCk7XG4gICAgc2V0VGVzdEJ1dHRvbihmYWxzZSk7XG4gIH07XG5cbiAgb3BlblBpdGNoVGVzdEJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICBwaXRjaFRlc3RPcGVuID0gdHJ1ZTtcbiAgICB1cGRhdGVVaShnYW1lLmdldFB1YmxpY1N0YXRlKCkpO1xuICB9KTtcblxuICBwdEJhY2tCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgcGl0Y2hUZXN0T3BlbiA9IGZhbHNlO1xuICAgIHN0b3BQaXRjaFRlc3QoKTtcbiAgICB1cGRhdGVVaShnYW1lLmdldFB1YmxpY1N0YXRlKCkpO1xuICB9KTtcblxuICBwdFRvZ2dsZUJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICBpZiAocGl0Y2hUZXN0ZXIuaXNSdW5uaW5nKCkpIHtcbiAgICAgIHN0b3BQaXRjaFRlc3QoKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgcGl0Y2hUZXN0ZXIuc2hvd0lkbGUoKTtcbiAgICBzZXRUZXN0QnV0dG9uKGZhbHNlLCAnUkVRVUVTVElORyBNSUNcdTIwMjYnKTtcbiAgICB2b2lkIGdhbWUuZW5hYmxlTWljKCkudGhlbigoc3RhdHVzKSA9PiB7XG4gICAgICBpZiAoc3RhdHVzID09PSAnYWN0aXZlJykge1xuICAgICAgICBwaXRjaFRlc3Rlci5zdGFydCgpO1xuICAgICAgICBzZXRUZXN0QnV0dG9uKHRydWUpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgY29uc3Qgc3QgPSBnYW1lLmdldFB1YmxpY1N0YXRlKCk7XG4gICAgICAgIHNldFRlc3RCdXR0b24oZmFsc2UsIGBNSUMgVU5BVkFJTEFCTEUgKCR7c3QubWljRXJyb3IgfHwgc3RhdHVzfSkgXHUyMDEzIFJFVFJZYCk7XG4gICAgICB9XG4gICAgfSk7XG4gIH0pO1xuXG4gIGNvbnN0IG9wZW5TZXR0aW5ncyA9ICgpID0+IHtcbiAgICBzZXR0aW5nc09wZW4gPSB0cnVlO1xuICAgIGNvbnN0IHN0ID0gZ2FtZS5nZXRQdWJsaWNTdGF0ZSgpO1xuICAgIGlmIChzdC5zY3JlZW4gPT09ICdjb3VudGRvd24nIHx8IHN0LnNjcmVlbiA9PT0gJ3BsYXlpbmcnKSB7XG4gICAgICBnYW1lLnBhdXNlKCk7XG4gICAgICBwYXVzZWRGb3JTZXR0aW5ncyA9IHRydWU7XG4gICAgfVxuICAgIHVwZGF0ZVVpKHN0KTtcbiAgfTtcblxuICBjb25zdCBjbG9zZVNldHRpbmdzID0gKCkgPT4ge1xuICAgIGlmICghc2V0dGluZ3NPcGVuKSByZXR1cm47XG4gICAgc2V0dGluZ3NPcGVuID0gZmFsc2U7XG4gICAgcGl0Y2hUZXN0T3BlbiA9IGZhbHNlO1xuICAgIHN0b3BQaXRjaFRlc3QoKTtcbiAgICBpZiAocGF1c2VkRm9yU2V0dGluZ3MpIHtcbiAgICAgIHBhdXNlZEZvclNldHRpbmdzID0gZmFsc2U7XG4gICAgICBnYW1lLnJlc3VtZSgpO1xuICAgIH1cbiAgICB1cGRhdGVVaShnYW1lLmdldFB1YmxpY1N0YXRlKCkpO1xuICB9O1xuXG4gIGZvciAoY29uc3QgW2lkLCBidG5dIG9mIG9jdGF2ZUJ1dHRvbnMpIHtcbiAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiBnYW1lLnNlbGVjdE9jdGF2ZShpZCkpO1xuICB9XG5cbiAgdGl0bGVNaWNCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgaWYgKGdhbWUuZ2V0UHVibGljU3RhdGUoKS5jbGlja1RvRHJhZykgcmV0dXJuO1xuICAgIHZvaWQgZ2FtZS5lbmFibGVNaWMoKTtcbiAgfSk7XG5cbiAgbWljSGVscERyYWdCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgZ2FtZS5zZXRDbGlja1RvRHJhZyh0cnVlLCB0cnVlKTtcbiAgfSk7XG5cbiAgbWljSGVscFNldHRpbmdzQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgb3BlblNldHRpbmdzKTtcbiAgdGl0bGVTZXR0aW5nc0J0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIG9wZW5TZXR0aW5ncyk7XG4gIGh1ZFNldHRpbmdzQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgb3BlblNldHRpbmdzKTtcbiAgc2V0dGluZ3NDbG9zZUJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIGNsb3NlU2V0dGluZ3MpO1xuXG4gIHRvZ2dsZU5vdGVSYWlsQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgIGdhbWUudG9nZ2xlU2hvd05vdGVSYWlsKCk7XG4gIH0pO1xuXG4gIHRvZ2dsZUNsaWNrRHJhZ0J0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICBnYW1lLnRvZ2dsZUNsaWNrVG9EcmFnKCk7XG4gIH0pO1xuXG4gIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdrZXlkb3duJywgKGUpID0+IHtcbiAgICBpZiAoZS5jb2RlID09PSAnRXNjYXBlJyAmJiBzZXR0aW5nc09wZW4pIHtcbiAgICAgIGUucHJldmVudERlZmF1bHQoKTtcbiAgICAgIGlmIChwaXRjaFRlc3RPcGVuKSB7XG4gICAgICAgIHB0QmFja0J0bi5jbGljaygpO1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG4gICAgICBjbG9zZVNldHRpbmdzKCk7XG4gICAgfVxuICB9KTtcblxuICBzdGFydEJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICBpZiAoc3RhcnRCdG4uZGlzYWJsZWQpIHJldHVybjtcbiAgICBzZXR0aW5nc09wZW4gPSBmYWxzZTtcbiAgICBwYXVzZWRGb3JTZXR0aW5ncyA9IGZhbHNlO1xuICAgIHZvaWQgZ2FtZS5zdGFydFJ1bigpO1xuICB9KTtcblxuICByZXN0YXJ0QnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgIGlmIChyZXN0YXJ0QnRuLmRpc2FibGVkKSByZXR1cm47XG4gICAgc2V0dGluZ3NPcGVuID0gZmFsc2U7XG4gICAgcGF1c2VkRm9yU2V0dGluZ3MgPSBmYWxzZTtcbiAgICB2b2lkIGdhbWUuc3RhcnRSdW4oKTtcbiAgfSk7XG5cbiAgY2hhbmdlT2N0YXZlQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgIHNldHRpbmdzT3BlbiA9IGZhbHNlO1xuICAgIHBhdXNlZEZvclNldHRpbmdzID0gZmFsc2U7XG4gICAgZ2FtZS5nb1RvVGl0bGUoKTtcbiAgfSk7XG5cbiAgbWljQmFkZ2UuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgaWYgKGdhbWUuZ2V0UHVibGljU3RhdGUoKS5jbGlja1RvRHJhZykgcmV0dXJuO1xuICAgIHZvaWQgZ2FtZS5yZXRyeU1pYygpO1xuICB9KTtcblxuICBhd2FpdCBnYW1lLmluaXQoKTtcbn1cblxudm9pZCBib290c3RyYXAoKTtcbiJdLAogICJtYXBwaW5ncyI6ICI7O0FBQUEsTUFBSSwwQkFBMEI7QUFDOUIsTUFBSSxtQkFBbUMsb0JBQUksUUFBUTtBQUNuRCxXQUFTLGdCQUFnQjtBQUN2QixXQUFPLFdBQVc7QUFBQSxFQUNwQjtBQUNBLFdBQVMsZ0JBQWdCLFNBQVMsSUFBSTtBQUNwQyxRQUFJLGlCQUFpQixJQUFJLE9BQU8sR0FBRztBQUNqQyxhQUFPLFFBQVEsT0FBTyxJQUFJLE1BQU0sd0JBQXdCLENBQUM7QUFBQSxJQUMzRDtBQUNBLFdBQU8sSUFBSSxRQUFRLENBQUMsU0FBUyxXQUFXO0FBQ3RDLFVBQUksVUFBVTtBQUNkLFlBQU0sUUFBUSxXQUFXLE1BQU07QUFDN0IsWUFBSSxRQUFTO0FBQ2Isa0JBQVU7QUFDVix5QkFBaUIsSUFBSSxPQUFPO0FBQzVCLGdCQUFRO0FBQUEsVUFDTjtBQUFBLFFBQ0Y7QUFDQSxlQUFPLElBQUksTUFBTSx3QkFBd0IsQ0FBQztBQUFBLE1BQzVDLEdBQUcsdUJBQXVCO0FBQzFCLGNBQVEsUUFBUSxFQUFFLEtBQUssRUFBRSxFQUFFO0FBQUEsUUFDekIsQ0FBQyxVQUFVO0FBQ1QsdUJBQWEsS0FBSztBQUNsQixjQUFJLENBQUMsU0FBUztBQUNaLHNCQUFVO0FBQ1Ysb0JBQVEsS0FBSztBQUFBLFVBQ2Y7QUFBQSxRQUNGO0FBQUEsUUFDQSxDQUFDLFFBQVE7QUFDUCx1QkFBYSxLQUFLO0FBQ2xCLGNBQUksQ0FBQyxTQUFTO0FBQ1osc0JBQVU7QUFDVixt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
