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

  // src/birdControl.ts
  var BIRD_SMOOTHING_RATE = 9;
  var SNAP_HYSTERESIS = 0.62;
  function snapTarget(currentTarget, pitch) {
    return Math.abs(pitch - currentTarget) > SNAP_HYSTERESIS ? Math.round(pitch) : currentTarget;
  }

  // src/levels.ts
  var LEVELS = [
    { minScore: 0, speedSteps: 2.044, gapSteps: 2.808, chromatic: false, skyTop: "rgb(182,223,254)", skyBottom: "rgb(239,248,255)" },
    { minScore: 5, speedSteps: 2.489, gapSteps: 2.297, chromatic: false, skyTop: "rgb(128,194,255)", skyBottom: "rgb(215,238,254)" },
    { minScore: 12, speedSteps: 3.012, gapSteps: 1.926, chromatic: false, skyTop: "rgb(255,223,155)", skyBottom: "rgb(255,244,216)" },
    { minScore: 20, speedSteps: 3.012, gapSteps: 1.926, chromatic: true, skyTop: "rgb(254,171,146)", skyBottom: "rgb(254,225,191)" },
    { minScore: 30, speedSteps: 3.536, gapSteps: 1.926, chromatic: true, skyTop: "rgb(241,170,208)", skyBottom: "rgb(255,223,230)" },
    { minScore: 40, speedSteps: 3.536, gapSteps: 1.601, chromatic: true, skyTop: "rgb(175,158,244)", skyBottom: "rgb(244,206,238)" }
  ];
  var PIPE_INTERVAL_SEC = 3;
  var NOTE_COUNT = 12;
  var NATURAL_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
  function levelIndexForScore(score) {
    let idx = 0;
    for (let i = 0; i < LEVELS.length; i++) {
      if (score >= LEVELS[i].minScore) idx = i;
    }
    return idx;
  }

  // src/renderer.ts
  var UI_FONT = 'system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';
  var PIPE_COLOR = "#00BAC8";
  var PIPE_CLEARED_COLOR = "#4DE678";
  var SKY_WIPE_SECONDS = 0.6;
  var LEVEL_BANNER_SECONDS = 1.7;
  function computeLayout(width, height) {
    const compact = height < 500 || width < 500;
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
      compact
    };
  }
  function semitoneToY(semitone, layout) {
    const clamped = Math.max(-0.35, Math.min(NOTE_COUNT - 1 + 0.35, semitone));
    return layout.playBottom - clamped * layout.semitoneStep;
  }
  function yToSemitone(y, layout) {
    const raw = (layout.playBottom - y) / layout.semitoneStep;
    return Math.max(0, Math.min(NOTE_COUNT - 1, raw));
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
      this.drawSky(state);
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
      if (screen === "playing") {
        this.drawLevelBanner(state);
      }
      ctx.restore();
    }
    skyGradient(top, bottom, height) {
      const grad = this.ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, top);
      grad.addColorStop(1, bottom);
      return grad;
    }
    /** Level sky gradient; on a level change the new sky wipes in from the right with a soft bright edge. */
    drawSky(state) {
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
      band.addColorStop(0, "rgba(255, 255, 255, 0)");
      band.addColorStop(0.7, "rgba(255, 255, 255, 0.5)");
      band.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = band;
      ctx.fillRect(edgeX - 50, 0, 64, layout.height);
    }
    drawClouds(clouds, layout) {
      const { ctx } = this;
      for (const cloud of clouds) {
        ctx.save();
        ctx.translate(cloud.x, cloud.yFrac * layout.height);
        ctx.scale(cloud.scale, cloud.scale);
        ctx.globalAlpha = cloud.opacity;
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
      for (let s = 0; s < NOTE_COUNT; s++) {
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
      const { pipes, layout, octave, time } = state;
      const radius = Math.min(9, layout.pipeWidth / 2);
      const overshoot = 40;
      for (const pipe of pipes) {
        const gapCenterY = semitoneToY(pipe.targetSemitone, layout);
        const gapTop = gapCenterY - pipe.gapHalf;
        const gapBottom = gapCenterY + pipe.gapHalf;
        ctx.save();
        if (pipe.cleared) {
          ctx.fillStyle = PIPE_CLEARED_COLOR;
          ctx.shadowColor = "rgba(74, 222, 128, 0.95)";
          ctx.shadowBlur = 16;
        } else {
          ctx.fillStyle = PIPE_COLOR;
        }
        this.roundRect(ctx, pipe.x, -overshoot, pipe.width, gapTop + overshoot, radius);
        ctx.fill();
        this.roundRect(ctx, pipe.x, gapBottom, pipe.width, layout.height - gapBottom + overshoot, radius);
        ctx.fill();
        ctx.restore();
        const noteName = midiToPitchClass(octave.rootMidi + pipe.targetSemitone);
        ctx.save();
        ctx.font = `700 ${Math.round(layout.semitoneStep * 0.52)}px ${UI_FONT}`;
        ctx.fillStyle = "#111111";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(noteName, pipe.x + pipe.width / 2, gapCenterY + 1);
        ctx.restore();
      }
    }
    drawCardinal(state) {
      const { ctx } = this;
      const { bird, layout } = state;
      const scale = layout.birdVisualScale;
      ctx.save();
      ctx.translate(bird.x, bird.y);
      ctx.rotate(bird.tilt);
      ctx.scale(scale, scale);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      const BODY = "#FF4650";
      const OUTLINE = "#111111";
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
      ctx.fillStyle = "#F2C200";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(22, -8);
      ctx.lineTo(30, -4);
      ctx.lineTo(22, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = OUTLINE;
      ctx.beginPath();
      ctx.arc(12.5, -7.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
      const flap = Math.sin(bird.wingPhase) * 0.12;
      ctx.save();
      ctx.translate(-8, -6);
      ctx.rotate(0.9 + flap);
      ctx.fillStyle = "#C8323A";
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, 13, 7.5, 0, 0, Math.PI * 2);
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
      const { layout, countdownValue, octave } = state;
      if (countdownValue <= 0) return;
      const cx = layout.width / 2;
      const cy = layout.height * 0.305;
      ctx.save();
      ctx.font = `900 ${Math.round(layout.height * 0.125)}px ${UI_FONT}`;
      ctx.fillStyle = "#000000";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(countdownValue), cx, cy);
      const label = `Reference note: ${midiToPitchClass(octave.rootMidi)}`;
      const fs = Math.round(layout.height * 0.0156);
      ctx.font = `600 ${fs}px ${UI_FONT}`;
      ctx.fillStyle = "#6B7280";
      const ly = layout.height * 0.406;
      const textW = ctx.measureText(label).width;
      const iconW = fs * 1.2;
      const startX = cx - (textW + iconW + 6) / 2;
      ctx.textAlign = "left";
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
      ctx.strokeStyle = "#6B7280";
      ctx.lineWidth = Math.max(1.2, fs * 0.1);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(ix + fs * 0.62, ly, fs * 0.36, -0.9, 0.9);
      ctx.stroke();
      ctx.restore();
    }
    drawScoreCounter(state) {
      const { ctx } = this;
      const { layout, score, scoreAge } = state;
      const size = layout.compact ? 56 : 64;
      const pauseSize = layout.compact ? 42 : 48;
      const rightMargin = (layout.compact ? 14 : 20) + pauseSize + 10;
      const x = layout.width - rightMargin - size;
      const y = layout.compact ? 12 : 16;
      const flash = Math.max(0, 1 - scoreAge / 0.7);
      ctx.save();
      ctx.fillStyle = "rgba(205, 220, 235, 0.55)";
      this.roundRect(ctx, x, y, size, size, 14);
      ctx.fill();
      if (flash > 0) {
        ctx.fillStyle = `rgba(90, 190, 200, ${(0.55 * flash).toFixed(3)})`;
        this.roundRect(ctx, x, y, size, size, 14);
        ctx.fill();
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(90, 110, 130, 0.9)";
      ctx.font = `500 ${layout.compact ? 11 : 12}px ${UI_FONT}`;
      ctx.fillText("Score", x + size / 2, y + size * 0.27);
      ctx.fillStyle = "#111111";
      ctx.font = `800 ${layout.compact ? 24 : 28}px ${UI_FONT}`;
      ctx.fillText(String(score), x + size / 2, y + size * 0.65);
      ctx.restore();
      if (state.micLevel !== null) {
        this.drawMicLevelBar(x - 10, y, size, state.micLevel);
      }
    }
    /** "Level N" pill shown briefly after each level change. */
    drawLevelBanner(state) {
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
      ctx.fillStyle = "rgba(205, 228, 232, 0.72)";
      this.roundRect(ctx, x, y, w, h, h / 2);
      ctx.fill();
      ctx.fillStyle = "#111111";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, layout.width / 2, y + h / 2 + 1);
      ctx.restore();
    }
    drawMicLevelBar(rightX, y, h, level) {
      const { ctx } = this;
      const w = 8;
      const x = rightX - w;
      ctx.save();
      ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
      this.roundRect(ctx, x, y, w, h, 4);
      ctx.fill();
      ctx.strokeStyle = "#0369A1";
      ctx.lineWidth = 2;
      this.roundRect(ctx, x, y, w, h, 4);
      ctx.stroke();
      const fillH = Math.max(0, Math.min(1, level)) * (h - 4);
      if (fillH > 0.5) {
        ctx.fillStyle = level > 0.9 ? "#F59E0B" : "#22C55E";
        this.roundRect(ctx, x + 2, y + h - 2 - fillH, w - 4, fillH, 2);
        ctx.fill();
      }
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
  var CLEAR_DISTANCE_STEPS = 0.95;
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
    lastPipeSemitone = -1;
    spawnTimer = 0;
    levelIndex = 0;
    prevLevelIndex = 0;
    levelChangeAt = -99;
    lastScoreAt = -99;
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
      const w = this.layout.width;
      this.clouds = [
        { x: w * 0.18, yFrac: 0.2, scale: 1, speed: 0, opacity: 0.55, variant: 0 },
        { x: w * 0.86, yFrac: 0.31, scale: 1.35, speed: 0, opacity: 0.55, variant: 1 },
        { x: w * 0.34, yFrac: 0.558, scale: 0.85, speed: 0, opacity: 0.55, variant: 0 },
        { x: w * 0.86, yFrac: 0.677, scale: 0.95, speed: 0, opacity: 0.55, variant: 1 },
        { x: w * 0.14, yFrac: 0.833, scale: 1.3, speed: 0, opacity: 0.55, variant: 0 }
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
      this.paused = false;
      this.score = 0;
      this.pipes = [];
      this.spawnTimer = 0;
      this.lastPipeSemitone = -1;
      this.levelIndex = 0;
      this.prevLevelIndex = 0;
      this.levelChangeAt = -99;
      this.lastScoreAt = -99;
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
      this.paused = false;
      this.screen = "title";
      this.pipes = [];
      this.pointerDragging = false;
      this.activePointerId = null;
      this.bird.targetSemitone = 4;
      this.emitState();
    }
    setPitchSemitone(semitone) {
      this.bird.targetSemitone = Math.round(Math.max(0, Math.min(NOTE_COUNT - 1, semitone)));
      this.bird.singing = true;
      this.currentNoteLabel = midiToNoteName(this.octave.rootMidi + this.bird.targetSemitone);
    }
    getPublicState() {
      const targetPipe = this.getNextTargetPipe();
      const countdownValue = this.screen === "countdown" ? Math.max(1, Math.ceil(this.countdownTimer)) : 0;
      return {
        screen: this.screen,
        score: this.score,
        highScore: this.highScore,
        level: this.levelIndex + 1,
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
    /** The bird sits on whole semitones; only jump to a new note once the voice is clearly closer to it. */
    snapBirdTarget(semitone) {
      const s = Math.max(0, Math.min(NOTE_COUNT - 1, semitone));
      this.bird.targetSemitone = snapTarget(this.bird.targetSemitone, s);
    }
    getLevel() {
      return LEVELS[this.levelIndex];
    }
    /** Pipe scroll speed in px/s for the current level. */
    getPipeSpeed() {
      return this.getLevel().speedSteps * this.layout.semitoneStep;
    }
    spawnPipe(xPos) {
      const level = this.getLevel();
      const pool = [];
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
        gapHalf: level.gapSteps * this.layout.semitoneStep / 2,
        cleared: false,
        clearedAt: -99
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
          this.snapBirdTarget(reading.semitone);
          this.bird.singing = true;
          this.lastMicVoiceTime = this.time;
          this.currentNoteLabel = midiToNoteName(this.octave.rootMidi + this.bird.targetSemitone);
        } else if (this.time - this.lastMicVoiceTime > 0.25) {
          this.bird.singing = false;
        }
      }
      const prevY = this.bird.y;
      const lerpRate = 1 - Math.exp(-BIRD_SMOOTHING_RATE * dt);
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
          this.spawnPipe(this.layout.width);
          this.spawnTimer = PIPE_INTERVAL_SEC;
          this.emitState();
        }
        return;
      }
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
        const horizOverlap = this.bird.x + birdR > pipe.x && this.bird.x - birdR < pipe.x + pipe.width;
        if (horizOverlap) {
          if (this.bird.y - birdR < gapTop || this.bird.y + birdR > gapBottom) {
            this.triggerGameOver();
            return;
          }
        }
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
        time: this.time,
        levelIndex: this.levelIndex,
        prevLevelIndex: this.prevLevelIndex,
        levelAge: this.time - this.levelChangeAt,
        scoreAge: this.time - this.lastScoreAt,
        micLevel: this.clickToDrag ? null : this.pitchDetector.isActive() ? this.pitchDetector.getLevel() : null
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
      this.bird.targetSemitone = Math.round(semi);
      this.bird.singing = true;
      this.currentNoteLabel = midiToNoteName(this.octave.rootMidi + this.bird.targetSemitone);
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
    const pauseBtn = byId("pause-btn");
    const toggleNoteRailBtn = byId("toggle-note-rail-btn");
    const toggleClickDragBtn = byId("toggle-click-drag-btn");
    const settingsCloseBtn = byId("settings-close-btn");
    const startBtn = byId("start-btn");
    const restartBtn = byId("restart-btn");
    const homeBtn = byId("home-btn");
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
    let userPaused = false;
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
      const inRun = state.screen === "countdown" || state.screen === "playing";
      pauseBtn.classList.toggle("hidden", !inRun || settingsOpen);
      if (!inRun && userPaused) {
        userPaused = false;
        pauseBtn.innerHTML = PAUSE_ICON;
        pauseBtn.setAttribute("aria-label", "Pause");
      }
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
      micBadge.classList.toggle("hidden", micReady && !state.clickToDrag);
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
    const goHome = () => {
      settingsOpen = false;
      pausedForSettings = false;
      game.goToTitle();
    };
    homeBtn.addEventListener("click", goHome);
    const PAUSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="5" height="16" rx="1.5"/><rect x="14" y="4" width="5" height="16" rx="1.5"/></svg>';
    const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"/></svg>';
    const setPaused = (paused) => {
      userPaused = paused;
      if (paused) game.pause();
      else game.resume();
      pauseBtn.innerHTML = paused ? PLAY_ICON : PAUSE_ICON;
      pauseBtn.setAttribute("aria-label", paused ? "Resume" : "Pause");
    };
    pauseBtn.innerHTML = PAUSE_ICON;
    pauseBtn.addEventListener("click", () => setPaused(!userPaused));
    micBadge.addEventListener("click", () => {
      if (game.getPublicState().clickToDrag) return;
      void game.retryMic();
    });
    await game.init();
  }
  void bootstrap();
})();
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vc3JjL3BsYXRmb3JtLmpzIiwgIi4uL3NyYy90eXBlcy50cyIsICIuLi9zcmMvc291bmQudHMiLCAiLi4vc3JjL3BpdGNoRGV0ZWN0b3IudHMiLCAiLi4vc3JjL2JpcmRDb250cm9sLnRzIiwgIi4uL3NyYy9sZXZlbHMudHMiLCAiLi4vc3JjL3JlbmRlcmVyLnRzIiwgIi4uL3NyYy9nYW1lLnRzIiwgIi4uL3NyYy9waXRjaFRlc3Rlci50cyIsICIuLi9zcmMvbWFpbi50cyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsidmFyIEhPU1RfU1RPUkFHRV9USU1FT1VUX01TID0gMmUzO1xudmFyIHRpbWVkT3V0U3RvcmFnZXMgPSAvKiBAX19QVVJFX18gKi8gbmV3IFdlYWtTZXQoKTtcbmZ1bmN0aW9uIGdldFBpbGxvd2ZvcnQoKSB7XG4gIHJldHVybiBnbG9iYWxUaGlzLnBpbGxvd2ZvcnQ7XG59XG5mdW5jdGlvbiBjYWxsSG9zdFN0b3JhZ2Uoc3RvcmFnZSwgZm4pIHtcbiAgaWYgKHRpbWVkT3V0U3RvcmFnZXMuaGFzKHN0b3JhZ2UpKSB7XG4gICAgcmV0dXJuIFByb21pc2UucmVqZWN0KG5ldyBFcnJvcihcIkhvc3Qgc3RvcmFnZSB0aW1lZCBvdXRcIikpO1xuICB9XG4gIHJldHVybiBuZXcgUHJvbWlzZSgocmVzb2x2ZSwgcmVqZWN0KSA9PiB7XG4gICAgbGV0IHNldHRsZWQgPSBmYWxzZTtcbiAgICBjb25zdCB0aW1lciA9IHNldFRpbWVvdXQoKCkgPT4ge1xuICAgICAgaWYgKHNldHRsZWQpIHJldHVybjtcbiAgICAgIHNldHRsZWQgPSB0cnVlO1xuICAgICAgdGltZWRPdXRTdG9yYWdlcy5hZGQoc3RvcmFnZSk7XG4gICAgICBjb25zb2xlLndhcm4oXG4gICAgICAgIFwiW3dlYi1raXRdIGhvc3Qgc3RvcmFnZSB0aW1lZCBvdXQ7IGZhbGxpbmcgYmFjayB0byBsb2NhbFN0b3JhZ2UgZm9yIHRoaXMgc2Vzc2lvbi5cIlxuICAgICAgKTtcbiAgICAgIHJlamVjdChuZXcgRXJyb3IoXCJIb3N0IHN0b3JhZ2UgdGltZWQgb3V0XCIpKTtcbiAgICB9LCBIT1NUX1NUT1JBR0VfVElNRU9VVF9NUyk7XG4gICAgUHJvbWlzZS5yZXNvbHZlKCkudGhlbihmbikudGhlbihcbiAgICAgICh2YWx1ZSkgPT4ge1xuICAgICAgICBjbGVhclRpbWVvdXQodGltZXIpO1xuICAgICAgICBpZiAoIXNldHRsZWQpIHtcbiAgICAgICAgICBzZXR0bGVkID0gdHJ1ZTtcbiAgICAgICAgICByZXNvbHZlKHZhbHVlKTtcbiAgICAgICAgfVxuICAgICAgfSxcbiAgICAgIChlcnIpID0+IHtcbiAgICAgICAgY2xlYXJUaW1lb3V0KHRpbWVyKTtcbiAgICAgICAgaWYgKCFzZXR0bGVkKSB7XG4gICAgICAgICAgc2V0dGxlZCA9IHRydWU7XG4gICAgICAgICAgcmVqZWN0KGVycik7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICApO1xuICB9KTtcbn1cbmZ1bmN0aW9uIHJlYWRMb2NhbFN0b3JhZ2Uoa2V5LCBkZWZhdWx0VmFsdWUpIHtcbiAgdHJ5IHtcbiAgICBjb25zdCByYXcgPSBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8uZ2V0SXRlbShrZXkpO1xuICAgIGlmIChyYXcgPT09IG51bGwgfHwgcmF3ID09PSB1bmRlZmluZWQpIHJldHVybiBkZWZhdWx0VmFsdWU7XG4gICAgcmV0dXJuIEpTT04ucGFyc2UocmF3KTtcbiAgfSBjYXRjaCB7XG4gICAgcmV0dXJuIGRlZmF1bHRWYWx1ZTtcbiAgfVxufVxuZnVuY3Rpb24gd3JpdGVMb2NhbFN0b3JhZ2Uoa2V5LCB2YWx1ZSkge1xuICB0cnkge1xuICAgIGlmICh2YWx1ZSA9PT0gdW5kZWZpbmVkKSB7XG4gICAgICBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8ucmVtb3ZlSXRlbShrZXkpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCBzZXJpYWxpemVkID0gSlNPTi5zdHJpbmdpZnkodmFsdWUpO1xuICAgIGlmIChzZXJpYWxpemVkICE9PSB1bmRlZmluZWQpIHtcbiAgICAgIGdsb2JhbFRoaXMubG9jYWxTdG9yYWdlPy5zZXRJdGVtKGtleSwgc2VyaWFsaXplZCk7XG4gICAgfVxuICB9IGNhdGNoIHtcbiAgfVxufVxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIGxvYWRTdGF0ZShrZXksIGRlZmF1bHRWYWx1ZSkge1xuICBjb25zdCBzdG9yYWdlID0gZ2V0UGlsbG93Zm9ydCgpPy5zdG9yYWdlO1xuICBpZiAoc3RvcmFnZT8uZ2V0KSB7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHZhbHVlID0gYXdhaXQgY2FsbEhvc3RTdG9yYWdlKFxuICAgICAgICBzdG9yYWdlLFxuICAgICAgICAoKSA9PiBzdG9yYWdlLmdldChrZXksIGRlZmF1bHRWYWx1ZSlcbiAgICAgICk7XG4gICAgICByZXR1cm4gdmFsdWUgPT09IG51bGwgfHwgdmFsdWUgPT09IHVuZGVmaW5lZCA/IGRlZmF1bHRWYWx1ZSA6IHZhbHVlO1xuICAgIH0gY2F0Y2gge1xuICAgIH1cbiAgfVxuICByZXR1cm4gcmVhZExvY2FsU3RvcmFnZShrZXksIGRlZmF1bHRWYWx1ZSk7XG59XG5leHBvcnQgYXN5bmMgZnVuY3Rpb24gc2F2ZVN0YXRlKGtleSwgdmFsdWUpIHtcbiAgY29uc3Qgc3RvcmFnZSA9IGdldFBpbGxvd2ZvcnQoKT8uc3RvcmFnZTtcbiAgaWYgKHN0b3JhZ2U/LnNldCkge1xuICAgIHRyeSB7XG4gICAgICByZXR1cm4gYXdhaXQgY2FsbEhvc3RTdG9yYWdlKHN0b3JhZ2UsICgpID0+IHN0b3JhZ2Uuc2V0KGtleSwgdmFsdWUpKTtcbiAgICB9IGNhdGNoIHtcbiAgICB9XG4gIH1cbiAgd3JpdGVMb2NhbFN0b3JhZ2Uoa2V5LCB2YWx1ZSk7XG4gIHJldHVybiB2YWx1ZTtcbn1cbmZ1bmN0aW9uIG1pcnJvckF1dG9TYXZlVG9Mb2NhbFN0b3JhZ2UoZGF0YSwgb3B0aW9ucykge1xuICBpZiAoZGF0YSA9PT0gdW5kZWZpbmVkIHx8IGRhdGEgPT09IG51bGwpIHJldHVybjtcbiAgaWYgKG9wdGlvbnMua2V5KSB7XG4gICAgd3JpdGVMb2NhbFN0b3JhZ2Uob3B0aW9ucy5rZXksIGRhdGEpO1xuICB9IGVsc2UgaWYgKHR5cGVvZiBkYXRhID09PSBcIm9iamVjdFwiICYmICFBcnJheS5pc0FycmF5KGRhdGEpKSB7XG4gICAgZm9yIChjb25zdCBbaywgdl0gb2YgT2JqZWN0LmVudHJpZXMoZGF0YSkpIHtcbiAgICAgIGlmICh2ICE9PSB1bmRlZmluZWQpIHdyaXRlTG9jYWxTdG9yYWdlKGssIHYpO1xuICAgIH1cbiAgfVxufVxuYXN5bmMgZnVuY3Rpb24gcGVyc2lzdEF1dG9TYXZlUmVzdWx0KGRhdGEsIG9wdGlvbnMpIHtcbiAgaWYgKGRhdGEgPT09IHVuZGVmaW5lZCB8fCBkYXRhID09PSBudWxsKSByZXR1cm47XG4gIGlmIChvcHRpb25zLmtleSkge1xuICAgIGF3YWl0IHNhdmVTdGF0ZShvcHRpb25zLmtleSwgZGF0YSk7XG4gIH0gZWxzZSBpZiAodHlwZW9mIGRhdGEgPT09IFwib2JqZWN0XCIgJiYgIUFycmF5LmlzQXJyYXkoZGF0YSkpIHtcbiAgICBhd2FpdCBQcm9taXNlLmFsbChcbiAgICAgIE9iamVjdC5lbnRyaWVzKGRhdGEpLmZpbHRlcigoWywgdl0pID0+IHYgIT09IHVuZGVmaW5lZCkubWFwKChbaywgdl0pID0+IHNhdmVTdGF0ZShrLCB2KSlcbiAgICApO1xuICB9XG59XG5leHBvcnQgZnVuY3Rpb24gcmVnaXN0ZXJBdXRvU2F2ZShjYWxsYmFjaywgb3B0aW9ucyA9IHt9KSB7XG4gIGNvbnN0IHN0b3JhZ2UgPSBnZXRQaWxsb3dmb3J0KCk/LnN0b3JhZ2U7XG4gIGlmIChzdG9yYWdlPy5vbkF1dG9TYXZlICYmICF0aW1lZE91dFN0b3JhZ2VzLmhhcyhzdG9yYWdlKSkge1xuICAgIHJldHVybiBzdG9yYWdlLm9uQXV0b1NhdmUoYXN5bmMgKHJlYXNvbikgPT4ge1xuICAgICAgY29uc3QgZGF0YSA9IGF3YWl0IGNhbGxiYWNrKHJlYXNvbik7XG4gICAgICBpZiAodGltZWRPdXRTdG9yYWdlcy5oYXMoc3RvcmFnZSkpIHtcbiAgICAgICAgYXdhaXQgcGVyc2lzdEF1dG9TYXZlUmVzdWx0KGRhdGEsIG9wdGlvbnMpO1xuICAgICAgICByZXR1cm4gdW5kZWZpbmVkO1xuICAgICAgfVxuICAgICAgbWlycm9yQXV0b1NhdmVUb0xvY2FsU3RvcmFnZShkYXRhLCBvcHRpb25zKTtcbiAgICAgIHJldHVybiBkYXRhO1xuICAgIH0sIG9wdGlvbnMpO1xuICB9XG4gIGxldCBkaXNwb3NlZCA9IGZhbHNlO1xuICBjb25zdCBydW4gPSBhc3luYyAocmVhc29uKSA9PiB7XG4gICAgaWYgKGRpc3Bvc2VkKSByZXR1cm47XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IGRhdGEgPSBhd2FpdCBjYWxsYmFjayhyZWFzb24pO1xuICAgICAgYXdhaXQgcGVyc2lzdEF1dG9TYXZlUmVzdWx0KGRhdGEsIG9wdGlvbnMpO1xuICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICBjb25zb2xlLmVycm9yKFwiW3dlYi1raXRdIGF1dG8tc2F2ZTpcIiwgZXJyb3IpO1xuICAgIH1cbiAgfTtcbiAgY29uc3QgYWJvcnQgPSBuZXcgQWJvcnRDb250cm9sbGVyKCk7XG4gIGNvbnN0IGxpc3RlbmVyT3B0cyA9IHsgc2lnbmFsOiBhYm9ydC5zaWduYWwgfTtcbiAgY29uc3QgZG9jID0gZ2xvYmFsVGhpcy5kb2N1bWVudDtcbiAgY29uc3Qgd2luID0gZ2xvYmFsVGhpcy53aW5kb3c7XG4gIGRvYz8uYWRkRXZlbnRMaXN0ZW5lcihcbiAgICBcInZpc2liaWxpdHljaGFuZ2VcIixcbiAgICAoKSA9PiB7XG4gICAgICBpZiAoZG9jPy52aXNpYmlsaXR5U3RhdGUgPT09IFwiaGlkZGVuXCIpIHZvaWQgcnVuKFwidmlzaWJpbGl0eWNoYW5nZVwiKTtcbiAgICB9LFxuICAgIGxpc3RlbmVyT3B0c1xuICApO1xuICB3aW4/LmFkZEV2ZW50TGlzdGVuZXIoXCJwYWdlaGlkZVwiLCAoKSA9PiB2b2lkIHJ1bihcInBhZ2VoaWRlXCIpLCBsaXN0ZW5lck9wdHMpO1xuICBjb25zdCByYXdJbnRlcnZhbCA9IG9wdGlvbnMuaW50ZXJ2YWxNcyA/PyAxZTQ7XG4gIGxldCB0aW1lciA9IG51bGw7XG4gIGlmIChOdW1iZXIuaXNGaW5pdGUocmF3SW50ZXJ2YWwpICYmIHJhd0ludGVydmFsID4gMCkge1xuICAgIGNvbnN0IGNsYW1wZWRNcyA9IE1hdGgubWF4KDFlMywgcmF3SW50ZXJ2YWwpO1xuICAgIHRpbWVyID0gc2V0SW50ZXJ2YWwoKCkgPT4gdm9pZCBydW4oXCJpbnRlcnZhbFwiKSwgY2xhbXBlZE1zKTtcbiAgfVxuICByZXR1cm4gKCkgPT4ge1xuICAgIGRpc3Bvc2VkID0gdHJ1ZTtcbiAgICBhYm9ydC5hYm9ydCgpO1xuICAgIGlmICh0aW1lciAhPT0gbnVsbCkgY2xlYXJJbnRlcnZhbCh0aW1lcik7XG4gIH07XG59XG4iLCAiZXhwb3J0IHR5cGUgR2FtZVNjcmVlbiA9ICd0aXRsZScgfCAnY291bnRkb3duJyB8ICdwbGF5aW5nJyB8ICdnYW1lb3Zlcic7XG5cbmV4cG9ydCB0eXBlIE1pY1N0YXR1cyA9ICdpZGxlJyB8ICdyZXF1ZXN0aW5nJyB8ICdhY3RpdmUnIHwgJ2RlbmllZCcgfCAndW5hdmFpbGFibGUnO1xuXG5leHBvcnQgdHlwZSBNaWNCbG9ja1JlYXNvbiA9XG4gIHwgJ25vbmUnXG4gIHwgJ29wYXF1ZV9vcmlnaW4nXG4gIHwgJ2luc2VjdXJlX2NvbnRleHQnXG4gIHwgJ3Blcm1pc3Npb25zX3BvbGljeSdcbiAgfCAnYXVkaW9fc2Vzc2lvbidcbiAgfCAncGVybWlzc2lvbl9kZW5pZWQnXG4gIHwgJ25vdF9mb3VuZCdcbiAgfCAnYnVzeSdcbiAgfCAndW5zdXBwb3J0ZWQnXG4gIHwgJ290aGVyJztcblxuZXhwb3J0IGludGVyZmFjZSBPY3RhdmVSYW5nZSB7XG4gIGlkOiBzdHJpbmc7XG4gIGxhYmVsOiBzdHJpbmc7XG4gIHJvb3RNaWRpOiBudW1iZXI7IC8vIEJvdHRvbSBub3RlIE1JREkgbnVtYmVyIChlLmcuIEM0ID0gNjApXG4gIHRvcE1pZGk6IG51bWJlcjsgIC8vIFRvcCBub3RlIE1JREkgbnVtYmVyIChyb290TWlkaSArIDEyKVxuICB2b2ljZUhpbnQ6IHN0cmluZztcbn1cblxuZXhwb3J0IGNvbnN0IE9DVEFWRV9SQU5HRVM6IE9jdGF2ZVJhbmdlW10gPSBbXG4gIHsgaWQ6ICdDMy1DNCcsIGxhYmVsOiAnQzNcdTIwMTNDNCcsIHJvb3RNaWRpOiA0OCwgdG9wTWlkaTogNjAsIHZvaWNlSGludDogJ0xvdycgfSxcbiAgeyBpZDogJ0YzLUY0JywgbGFiZWw6ICdGM1x1MjAxM0Y0Jywgcm9vdE1pZGk6IDUzLCB0b3BNaWRpOiA2NSwgdm9pY2VIaW50OiAnQmFyaXRvbmUnIH0sXG4gIHsgaWQ6ICdBMy1BNCcsIGxhYmVsOiAnQTNcdTIwMTNBNCcsIHJvb3RNaWRpOiA1NywgdG9wTWlkaTogNjksIHZvaWNlSGludDogJ0FsdG8nIH0sXG4gIHsgaWQ6ICdDNC1DNScsIGxhYmVsOiAnQzRcdTIwMTNDNScsIHJvb3RNaWRpOiA2MCwgdG9wTWlkaTogNzIsIHZvaWNlSGludDogJ01pZGRsZScgfSxcbiAgeyBpZDogJ0Y0LUY1JywgbGFiZWw6ICdGNFx1MjAxM0Y1Jywgcm9vdE1pZGk6IDY1LCB0b3BNaWRpOiA3Nywgdm9pY2VIaW50OiAnTWV6em8nIH0sXG4gIHsgaWQ6ICdBNC1BNScsIGxhYmVsOiAnQTRcdTIwMTNBNScsIHJvb3RNaWRpOiA2OSwgdG9wTWlkaTogODEsIHZvaWNlSGludDogJ0hpZ2gnIH0sXG5dO1xuXG5leHBvcnQgY29uc3QgREVGQVVMVF9PQ1RBVkVfSUQgPSAnQzQtQzUnO1xuXG5jb25zdCBOT1RFX05BTUVTID0gWydDJywgJ0MjJywgJ0QnLCAnRCMnLCAnRScsICdGJywgJ0YjJywgJ0cnLCAnRyMnLCAnQScsICdBIycsICdCJ10gYXMgY29uc3Q7XG5cbmV4cG9ydCBmdW5jdGlvbiBtaWRpVG9GcmVxKG1pZGk6IG51bWJlcik6IG51bWJlciB7XG4gIHJldHVybiA0NDAgKiBNYXRoLnBvdygyLCAobWlkaSAtIDY5KSAvIDEyKTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGZyZXFUb01pZGkoZnJlcTogbnVtYmVyKTogbnVtYmVyIHtcbiAgcmV0dXJuIDY5ICsgMTIgKiBNYXRoLmxvZzIoZnJlcSAvIDQ0MCk7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBtaWRpVG9Ob3RlTmFtZShtaWRpOiBudW1iZXIpOiBzdHJpbmcge1xuICBjb25zdCByb3VuZGVkID0gTWF0aC5yb3VuZChtaWRpKTtcbiAgY29uc3Qgbm90ZUlkeCA9ICgocm91bmRlZCAlIDEyKSArIDEyKSAlIDEyO1xuICBjb25zdCBvY3RhdmUgPSBNYXRoLmZsb29yKHJvdW5kZWQgLyAxMikgLSAxO1xuICByZXR1cm4gYCR7Tk9URV9OQU1FU1tub3RlSWR4XX0ke29jdGF2ZX1gO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gbWlkaVRvUGl0Y2hDbGFzcyhtaWRpOiBudW1iZXIpOiBzdHJpbmcge1xuICBjb25zdCByb3VuZGVkID0gTWF0aC5yb3VuZChtaWRpKTtcbiAgY29uc3Qgbm90ZUlkeCA9ICgocm91bmRlZCAlIDEyKSArIDEyKSAlIDEyO1xuICByZXR1cm4gTk9URV9OQU1FU1tub3RlSWR4XTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGlzTmF0dXJhbE5vdGUobWlkaTogbnVtYmVyKTogYm9vbGVhbiB7XG4gIGNvbnN0IG5vdGVJZHggPSAoKE1hdGgucm91bmQobWlkaSkgJSAxMikgKyAxMikgJSAxMjtcbiAgcmV0dXJuIG5vdGVJZHggPT09IDAgfHwgbm90ZUlkeCA9PT0gMiB8fCBub3RlSWR4ID09PSA0IHx8IG5vdGVJZHggPT09IDUgfHwgbm90ZUlkeCA9PT0gNyB8fCBub3RlSWR4ID09PSA5IHx8IG5vdGVJZHggPT09IDExO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gZ2V0T2N0YXZlQnlJZChpZDogc3RyaW5nKTogT2N0YXZlUmFuZ2Uge1xuICByZXR1cm4gT0NUQVZFX1JBTkdFUy5maW5kKChvKSA9PiBvLmlkID09PSBpZCkgPz8gT0NUQVZFX1JBTkdFU1szXTtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBQaXBlIHtcbiAgaWQ6IG51bWJlcjtcbiAgeDogbnVtYmVyO1xuICB3aWR0aDogbnVtYmVyO1xuICB0YXJnZXRTZW1pdG9uZTogbnVtYmVyOyAvLyAwLi4xMSB3aXRoaW4gc2VsZWN0ZWQgb2N0YXZlXG4gIGdhcEhhbGY6IG51bWJlcjsgLy8gaGFsZiBvZiB0aGUgb3BlbmluZyBoZWlnaHQgaW4gcHgsIGZpeGVkIGF0IHNwYXduIGZyb20gdGhlIGN1cnJlbnQgbGV2ZWxcbiAgY2xlYXJlZDogYm9vbGVhbjtcbiAgY2xlYXJlZEF0OiBudW1iZXI7IC8vIGdhbWUgdGltZSB3aGVuIGNsZWFyZWQgKGZvciB0aGUgZ3JlZW4gZmxhc2gpXG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgQ2xvdWQge1xuICB4OiBudW1iZXI7XG4gIHlGcmFjOiBudW1iZXI7IC8vIDAuLjEgb2Ygdmlld3BvcnQgaGVpZ2h0XG4gIHNjYWxlOiBudW1iZXI7XG4gIHNwZWVkOiBudW1iZXI7XG4gIG9wYWNpdHk6IG51bWJlcjtcbiAgdmFyaWFudDogbnVtYmVyO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFBpdGNoUmVhZGluZyB7XG4gIGZyZXF1ZW5jeTogbnVtYmVyO1xuICBtaWRpOiBudW1iZXI7XG4gIHNlbWl0b25lOiBudW1iZXI7IC8vIGNvbnRpbnVvdXMgb2Zmc2V0IGZyb20gb2N0YXZlIHJvb3QgKGNhbiBiZSBzbGlnaHRseSBvdXRzaWRlIDAuLjEyKVxuICBjZW50c09mZjogbnVtYmVyOyAvLyAtNTAuLis1MCByZWxhdGl2ZSB0byBuZWFyZXN0IGludGVnZXIgc2VtaXRvbmVcbiAgY2xhcml0eTogbnVtYmVyOyAgLy8gMC4uMVxuICBybXM6IG51bWJlcjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBCaXJkU3RhdGUge1xuICB4OiBudW1iZXI7XG4gIHk6IG51bWJlcjtcbiAgc2VtaXRvbmU6IG51bWJlcjsgICAgICAgLy8gc21vb3RoZWQgY29udGludW91cyBzZW1pdG9uZSAoMC4uMTIpXG4gIHRhcmdldFNlbWl0b25lOiBudW1iZXI7IC8vIHRhcmdldCBzZW1pdG9uZSBmcm9tIG1pYyBvciBmYWxsYmFja1xuICB2ZWxvY2l0eVk6IG51bWJlcjtcbiAgd2luZ1BoYXNlOiBudW1iZXI7XG4gIHRpbHQ6IG51bWJlcjtcbiAgc2luZ2luZzogYm9vbGVhbjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBTYXZlZERhdGEge1xuICBzY2hlbWFWZXJzaW9uOiBudW1iZXI7XG4gIGhpZ2hTY29yZTogbnVtYmVyO1xuICBzZWxlY3RlZE9jdGF2ZUlkOiBzdHJpbmc7XG4gIHNob3dOb3RlUmFpbDogYm9vbGVhbjtcbiAgY2xpY2tUb0RyYWc6IGJvb2xlYW47XG59XG5cbmV4cG9ydCBjb25zdCBERUZBVUxUX1NBVkVEX0RBVEE6IFNhdmVkRGF0YSA9IHtcbiAgc2NoZW1hVmVyc2lvbjogMSxcbiAgaGlnaFNjb3JlOiAwLFxuICBzZWxlY3RlZE9jdGF2ZUlkOiBERUZBVUxUX09DVEFWRV9JRCxcbiAgc2hvd05vdGVSYWlsOiBmYWxzZSxcbiAgY2xpY2tUb0RyYWc6IGZhbHNlLFxufTtcblxuZXhwb3J0IGludGVyZmFjZSBHYW1lUHVibGljU3RhdGUge1xuICBzY3JlZW46IEdhbWVTY3JlZW47XG4gIHNjb3JlOiBudW1iZXI7XG4gIGhpZ2hTY29yZTogbnVtYmVyO1xuICBsaXZlczogbnVtYmVyO1xuICBsZXZlbDogbnVtYmVyOyAvLyAxLWJhc2VkXG4gIG9jdGF2ZUlkOiBzdHJpbmc7XG4gIGNvdW50ZG93blZhbHVlOiBudW1iZXI7XG4gIGN1cnJlbnROb3RlOiBzdHJpbmc7XG4gIHRhcmdldE5vdGU6IHN0cmluZztcbiAgbWljU3RhdHVzOiBNaWNTdGF0dXM7XG4gIG1pY0Vycm9yOiBzdHJpbmc7XG4gIG1pY0Jsb2NrUmVhc29uOiBNaWNCbG9ja1JlYXNvbjtcbiAgbWljTGV2ZWw6IG51bWJlcjtcbiAgc2hvd05vdGVSYWlsOiBib29sZWFuO1xuICBjbGlja1RvRHJhZzogYm9vbGVhbjtcbiAgcGxheWVyOiB7XG4gICAgeDogbnVtYmVyO1xuICAgIHk6IG51bWJlcjtcbiAgICBzZW1pdG9uZTogbnVtYmVyO1xuICB9O1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIEdhbWVIYW5kbGUge1xuICBzdGF0ZTogR2FtZVB1YmxpY1N0YXRlO1xuICBzaW0oc2Vjb25kczogbnVtYmVyKTogdm9pZDtcbiAgc2V0UGl0Y2hTZW1pdG9uZShzZW1pdG9uZTogbnVtYmVyKTogdm9pZDtcbiAgc2V0Q2xpY2tUb0RyYWcoZW5hYmxlZDogYm9vbGVhbik6IHZvaWQ7XG4gIHN0YXJ0R2FtZSgpOiB2b2lkO1xuICBwYXVzZSgpOiB2b2lkO1xuICByZXN1bWUoKTogdm9pZDtcbn1cblxuZGVjbGFyZSBnbG9iYWwge1xuICBpbnRlcmZhY2UgV2luZG93IHtcbiAgICBnYW1lPzogR2FtZUhhbmRsZTtcbiAgfVxufVxuIiwgImltcG9ydCB7IG1pZGlUb0ZyZXEgfSBmcm9tICcuL3R5cGVzJztcblxuaW50ZXJmYWNlIE5hdmlnYXRvcldpdGhBdWRpb1Nlc3Npb24gZXh0ZW5kcyBOYXZpZ2F0b3Ige1xuICBhdWRpb1Nlc3Npb24/OiB7IHR5cGU6IHN0cmluZyB9O1xufVxuXG5leHBvcnQgZnVuY3Rpb24gZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpOiB2b2lkIHtcbiAgaWYgKHR5cGVvZiBuYXZpZ2F0b3IgPT09ICd1bmRlZmluZWQnIHx8ICEoJ2F1ZGlvU2Vzc2lvbicgaW4gbmF2aWdhdG9yKSkgcmV0dXJuO1xuICBjb25zdCBuYXYgPSBuYXZpZ2F0b3IgYXMgTmF2aWdhdG9yV2l0aEF1ZGlvU2Vzc2lvbjtcbiAgaWYgKCFuYXYuYXVkaW9TZXNzaW9uKSByZXR1cm47XG4gIHRyeSB7XG4gICAgaWYgKG5hdi5hdWRpb1Nlc3Npb24udHlwZSAhPT0gJ3BsYXktYW5kLXJlY29yZCcpIHtcbiAgICAgIG5hdi5hdWRpb1Nlc3Npb24udHlwZSA9ICdwbGF5LWFuZC1yZWNvcmQnO1xuICAgIH1cbiAgfSBjYXRjaCB7XG4gICAgLy8gSWdub3JlIGJyb3dzZXJzIHdoZXJlIGF1ZGlvU2Vzc2lvbi50eXBlIGlzIHJlYWQtb25seSBvciB1bnN1cHBvcnRlZFxuICB9XG59XG5cbi8qKlxuICogTGlnaHR3ZWlnaHQgV2ViIEF1ZGlvIHN5bnRoZXNpemVyIGZvciBQaXRjaCBXaW5nLlxuICogLSBBdm9pZHMgZ2xvYmFsIHBvaW50ZXJkb3duIEF1ZGlvQ29udGV4dCBjcmVhdGlvbiBzbyBpT1MgU2FmYXJpIGRvZXMgbm90IGxvY2tcbiAqICAgQXVkaW9TZXNzaW9uIGludG8gYSBwbGF5YmFjay1vbmx5IGNhdGVnb3J5IGJlZm9yZSBnZXRVc2VyTWVkaWEoKS5cbiAqIC0gU3ludGhlc2l6ZXMgcHVyZSwgd2FybSBXZWIgQXVkaW8gcmVmZXJlbmNlIHBpdGNoZXMgb24gdGhlIGV4YWN0IGZyZXF1ZW5jeSBvZiB0aGUgc2VsZWN0ZWQgb2N0YXZlIHJvb3QuXG4gKiAtIFN5bnRoZXNpemVzIGNyaXNwIFVJIHRhcCBhbmQgR2FtZSBPdmVyIHNvdW5kIGVmZmVjdHMuXG4gKiAtIFBlciBzcGVjOiBubyBhdWRpbyBmbG91cmlzaCBvbiBwaXBlIGNsZWFyIGFuZCBubyBiYWNrZ3JvdW5kIG11c2ljLlxuICovXG5leHBvcnQgY2xhc3MgU291bmRNYW5hZ2VyIHtcbiAgcHJpdmF0ZSBjdHg6IEF1ZGlvQ29udGV4dCB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHNmeEdhaW46IEdhaW5Ob2RlIHwgbnVsbCA9IG51bGw7XG5cbiAgY29uc3RydWN0b3IoKSB7XG4gICAgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpO1xuICB9XG5cbiAgcHJpdmF0ZSBlbnN1cmVDb250ZXh0KCk6IEF1ZGlvQ29udGV4dCB8IG51bGwge1xuICAgIGlmICh0aGlzLmN0eCAmJiB0aGlzLmN0eC5zdGF0ZSAhPT0gJ2Nsb3NlZCcpIHtcbiAgICAgIHJldHVybiB0aGlzLmN0eDtcbiAgICB9XG4gICAgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpO1xuICAgIGNvbnN0IEF1ZGlvQ3R4ID1cbiAgICAgIGdsb2JhbFRoaXMuQXVkaW9Db250ZXh0ID8/XG4gICAgICAoZ2xvYmFsVGhpcyBhcyB1bmtub3duIGFzIHsgd2Via2l0QXVkaW9Db250ZXh0PzogdHlwZW9mIEF1ZGlvQ29udGV4dCB9KS53ZWJraXRBdWRpb0NvbnRleHQ7XG4gICAgaWYgKCFBdWRpb0N0eCkgcmV0dXJuIG51bGw7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IGN0eCA9IG5ldyBBdWRpb0N0eCgpO1xuICAgICAgY29uc3QgZ2FpbiA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgICBnYWluLmdhaW4udmFsdWUgPSAwLjcyO1xuICAgICAgZ2Fpbi5jb25uZWN0KGN0eC5kZXN0aW5hdGlvbik7XG4gICAgICB0aGlzLmN0eCA9IGN0eDtcbiAgICAgIHRoaXMuc2Z4R2FpbiA9IGdhaW47XG4gICAgICByZXR1cm4gY3R4O1xuICAgIH0gY2F0Y2gge1xuICAgICAgdGhpcy5jdHggPSBudWxsO1xuICAgICAgdGhpcy5zZnhHYWluID0gbnVsbDtcbiAgICAgIHJldHVybiBudWxsO1xuICAgIH1cbiAgfVxuXG4gIHB1YmxpYyB1bmxvY2soKTogQXVkaW9Db250ZXh0IHwgbnVsbCB7XG4gICAgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpO1xuICAgIGNvbnN0IGN0eCA9IHRoaXMuZW5zdXJlQ29udGV4dCgpO1xuICAgIGlmIChjdHggJiYgY3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdm9pZCBjdHgucmVzdW1lKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cbiAgICByZXR1cm4gY3R4O1xuICB9XG5cbiAgcHVibGljIGdldENvbnRleHQoKTogQXVkaW9Db250ZXh0IHwgbnVsbCB7XG4gICAgcmV0dXJuIHRoaXMuY3R4ICYmIHRoaXMuY3R4LnN0YXRlICE9PSAnY2xvc2VkJyA/IHRoaXMuY3R4IDogbnVsbDtcbiAgfVxuXG4gIHB1YmxpYyBzdXNwZW5kKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLmN0eCAmJiB0aGlzLmN0eC5zdGF0ZSA9PT0gJ3J1bm5pbmcnKSB7XG4gICAgICB2b2lkIHRoaXMuY3R4LnN1c3BlbmQoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIGFzeW5jIHJlc2V0Q29udGV4dCgpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICBjb25zdCBvbGRDdHggPSB0aGlzLmN0eDtcbiAgICB0aGlzLmN0eCA9IG51bGw7XG4gICAgdGhpcy5zZnhHYWluID0gbnVsbDtcbiAgICBpZiAob2xkQ3R4ICYmIG9sZEN0eC5zdGF0ZSAhPT0gJ2Nsb3NlZCcpIHtcbiAgICAgIGF3YWl0IG9sZEN0eC5jbG9zZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG4gICAgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpO1xuICB9XG5cbiAgLyoqXG4gICAqIFBsYXlzIGEgY2xlYXIsIHdhcm0gcmVmZXJlbmNlIHBpdGNoIHRvbmUgYXQgdGhlIGV4YWN0IE1JREkgbm90ZSBmcmVxdWVuY3kuXG4gICAqIFVzZWQgb24gZWFjaCBiZWF0IG9mIHRoZSAzLTItMSBjb3VudGRvd24gYW5kIHdoZW4gcHJldmlld2luZyBhbiBvY3RhdmUuXG4gICAqL1xuICBwdWJsaWMgcGxheVJlZmVyZW5jZVBpdGNoKG1pZGk6IG51bWJlciwgZHVyYXRpb25TZWMgPSAwLjQ4LCB2b2x1bWUgPSAwLjQyKTogdm9pZCB7XG4gICAgY29uc3QgY3R4ID0gdGhpcy5nZXRDb250ZXh0KCk7XG4gICAgY29uc3QgZGVzdCA9IHRoaXMuc2Z4R2FpbjtcbiAgICBpZiAoIWN0eCB8fCAhZGVzdCkgcmV0dXJuO1xuICAgIGlmIChjdHguc3RhdGUgPT09ICdzdXNwZW5kZWQnKSB7XG4gICAgICB2b2lkIGN0eC5yZXN1bWUoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgfVxuXG4gICAgY29uc3Qgbm93ID0gY3R4LmN1cnJlbnRUaW1lO1xuICAgIGNvbnN0IGZyZXEgPSBtaWRpVG9GcmVxKG1pZGkpO1xuXG4gICAgLy8gTWFzdGVyIGVudmVsb3BlIGdhaW5cbiAgICBjb25zdCBlbnYgPSBjdHguY3JlYXRlR2FpbigpO1xuICAgIGVudi5nYWluLnNldFZhbHVlQXRUaW1lKDAuMDAwMSwgbm93KTtcbiAgICBlbnYuZ2Fpbi5saW5lYXJSYW1wVG9WYWx1ZUF0VGltZSh2b2x1bWUsIG5vdyArIDAuMDIpO1xuICAgIGVudi5nYWluLmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUodm9sdW1lICogMC42NSwgbm93ICsgZHVyYXRpb25TZWMgKiAwLjY1KTtcbiAgICBlbnYuZ2Fpbi5leHBvbmVudGlhbFJhbXBUb1ZhbHVlQXRUaW1lKDAuMDAwMSwgbm93ICsgZHVyYXRpb25TZWMpO1xuICAgIGVudi5jb25uZWN0KGRlc3QpO1xuXG4gICAgLy8gUHVyZSBmdW5kYW1lbnRhbCBzaW5lIChtYWluIHZvY2FsIHBpdGNoIHJlZmVyZW5jZSlcbiAgICBjb25zdCBvc2MxID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICBvc2MxLnR5cGUgPSAnc2luZSc7XG4gICAgb3NjMS5mcmVxdWVuY3kuc2V0VmFsdWVBdFRpbWUoZnJlcSwgbm93KTtcbiAgICBjb25zdCBnMSA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgZzEuZ2Fpbi52YWx1ZSA9IDAuNzg7XG4gICAgb3NjMS5jb25uZWN0KGcxKS5jb25uZWN0KGVudik7XG5cbiAgICAvLyBHZW50bGUgd2FybSB0cmlhbmdsZSBvdmVydG9uZSBmb3IgcGhvbmUgc3BlYWtlciBhdWRpYmlsaXR5IChlc3BlY2lhbGx5IG9uIEMzKVxuICAgIGNvbnN0IG9zYzIgPSBjdHguY3JlYXRlT3NjaWxsYXRvcigpO1xuICAgIG9zYzIudHlwZSA9ICd0cmlhbmdsZSc7XG4gICAgb3NjMi5mcmVxdWVuY3kuc2V0VmFsdWVBdFRpbWUoZnJlcSwgbm93KTtcbiAgICBjb25zdCBnMiA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgZzIuZ2Fpbi52YWx1ZSA9IDAuMTY7XG4gICAgb3NjMi5jb25uZWN0KGcyKS5jb25uZWN0KGVudik7XG5cbiAgICAvLyBTb2Z0IDJuZCBoYXJtb25pYyBzaGltbWVyIHRoYXQgZmFkZXMgcXVpY2tseVxuICAgIGNvbnN0IG9zYzMgPSBjdHguY3JlYXRlT3NjaWxsYXRvcigpO1xuICAgIG9zYzMudHlwZSA9ICdzaW5lJztcbiAgICBvc2MzLmZyZXF1ZW5jeS5zZXRWYWx1ZUF0VGltZShmcmVxICogMiwgbm93KTtcbiAgICBjb25zdCBnMyA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgZzMuZ2Fpbi5zZXRWYWx1ZUF0VGltZSgwLjEyLCBub3cpO1xuICAgIGczLmdhaW4uZXhwb25lbnRpYWxSYW1wVG9WYWx1ZUF0VGltZSgwLjAwMSwgbm93ICsgZHVyYXRpb25TZWMgKiAwLjQ1KTtcbiAgICBvc2MzLmNvbm5lY3QoZzMpLmNvbm5lY3QoZW52KTtcblxuICAgIG9zYzEuc3RhcnQobm93KTtcbiAgICBvc2MyLnN0YXJ0KG5vdyk7XG4gICAgb3NjMy5zdGFydChub3cpO1xuICAgIG9zYzEuc3RvcChub3cgKyBkdXJhdGlvblNlYyArIDAuMDMpO1xuICAgIG9zYzIuc3RvcChub3cgKyBkdXJhdGlvblNlYyArIDAuMDMpO1xuICAgIG9zYzMuc3RvcChub3cgKyBkdXJhdGlvblNlYyArIDAuMDMpO1xuICB9XG5cbiAgLyoqXG4gICAqIFNvZnQgdGFwIGNsaWNrIGZvciBVSSBpbnRlcmFjdGlvbnMuXG4gICAqL1xuICBwdWJsaWMgcGxheVVpVGFwKCk6IHZvaWQge1xuICAgIGNvbnN0IGN0eCA9IHRoaXMuZ2V0Q29udGV4dCgpO1xuICAgIGNvbnN0IGRlc3QgPSB0aGlzLnNmeEdhaW47XG4gICAgaWYgKCFjdHggfHwgIWRlc3QpIHJldHVybjtcbiAgICBpZiAoY3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdm9pZCBjdHgucmVzdW1lKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cblxuICAgIGNvbnN0IG5vdyA9IGN0eC5jdXJyZW50VGltZTtcbiAgICBjb25zdCBvc2MgPSBjdHguY3JlYXRlT3NjaWxsYXRvcigpO1xuICAgIGNvbnN0IGdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgIG9zYy50eXBlID0gJ3NpbmUnO1xuICAgIG9zYy5mcmVxdWVuY3kuc2V0VmFsdWVBdFRpbWUoNjQwLCBub3cpO1xuICAgIG9zYy5mcmVxdWVuY3kuZXhwb25lbnRpYWxSYW1wVG9WYWx1ZUF0VGltZSg0MjAsIG5vdyArIDAuMDU1KTtcblxuICAgIGdhaW4uZ2Fpbi5zZXRWYWx1ZUF0VGltZSgwLjE0LCBub3cpO1xuICAgIGdhaW4uZ2Fpbi5leHBvbmVudGlhbFJhbXBUb1ZhbHVlQXRUaW1lKDAuMDAwMSwgbm93ICsgMC4wNik7XG5cbiAgICBvc2MuY29ubmVjdChnYWluKS5jb25uZWN0KGRlc3QpO1xuICAgIG9zYy5zdGFydChub3cpO1xuICAgIG9zYy5zdG9wKG5vdyArIDAuMDcpO1xuICB9XG5cbiAgLyoqXG4gICAqIERpc3RpbmN0IGJ1dCBnZW50bGUgZ2FtZSBvdmVyIGJvbmsgKyBkZXNjZW5kaW5nIHRvbmUuXG4gICAqL1xuICBwdWJsaWMgcGxheUdhbWVPdmVyKCk6IHZvaWQge1xuICAgIGNvbnN0IGN0eCA9IHRoaXMuZ2V0Q29udGV4dCgpO1xuICAgIGNvbnN0IGRlc3QgPSB0aGlzLnNmeEdhaW47XG4gICAgaWYgKCFjdHggfHwgIWRlc3QpIHJldHVybjtcbiAgICBpZiAoY3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdm9pZCBjdHgucmVzdW1lKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cblxuICAgIGNvbnN0IG5vdyA9IGN0eC5jdXJyZW50VGltZTtcblxuICAgIC8vIFNvZnQgaW1wYWN0IHRodWRcbiAgICBjb25zdCB0aHVkID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICBjb25zdCB0aHVkR2FpbiA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgdGh1ZC50eXBlID0gJ3RyaWFuZ2xlJztcbiAgICB0aHVkLmZyZXF1ZW5jeS5zZXRWYWx1ZUF0VGltZSgxNzAsIG5vdyk7XG4gICAgdGh1ZC5mcmVxdWVuY3kuZXhwb25lbnRpYWxSYW1wVG9WYWx1ZUF0VGltZSg2OCwgbm93ICsgMC4xNCk7XG4gICAgdGh1ZEdhaW4uZ2Fpbi5zZXRWYWx1ZUF0VGltZSgwLjMyLCBub3cpO1xuICAgIHRodWRHYWluLmdhaW4uZXhwb25lbnRpYWxSYW1wVG9WYWx1ZUF0VGltZSgwLjAwMDEsIG5vdyArIDAuMTYpO1xuICAgIHRodWQuY29ubmVjdCh0aHVkR2FpbikuY29ubmVjdChkZXN0KTtcbiAgICB0aHVkLnN0YXJ0KG5vdyk7XG4gICAgdGh1ZC5zdG9wKG5vdyArIDAuMTgpO1xuXG4gICAgLy8gR2VudGxlIGRlc2NlbmRpbmcgdHdvLW5vdGUgc2lnaFxuICAgIGNvbnN0IG5vdGVzID0gWzMzMCwgMjQ3XTtcbiAgICBub3Rlcy5mb3JFYWNoKChmcmVxLCBpZHgpID0+IHtcbiAgICAgIGNvbnN0IHN0YXJ0ID0gbm93ICsgMC4wNiArIGlkeCAqIDAuMTQ7XG4gICAgICBjb25zdCBvc2MgPSBjdHguY3JlYXRlT3NjaWxsYXRvcigpO1xuICAgICAgY29uc3QgZ2FpbiA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgICBvc2MudHlwZSA9ICdzaW5lJztcbiAgICAgIG9zYy5mcmVxdWVuY3kuc2V0VmFsdWVBdFRpbWUoZnJlcSwgc3RhcnQpO1xuICAgICAgb3NjLmZyZXF1ZW5jeS5leHBvbmVudGlhbFJhbXBUb1ZhbHVlQXRUaW1lKGZyZXEgKiAwLjk0LCBzdGFydCArIDAuMjIpO1xuICAgICAgZ2Fpbi5nYWluLnNldFZhbHVlQXRUaW1lKDAuMDAwMSwgc3RhcnQpO1xuICAgICAgZ2Fpbi5nYWluLmxpbmVhclJhbXBUb1ZhbHVlQXRUaW1lKDAuMjIsIHN0YXJ0ICsgMC4wMik7XG4gICAgICBnYWluLmdhaW4uZXhwb25lbnRpYWxSYW1wVG9WYWx1ZUF0VGltZSgwLjAwMDEsIHN0YXJ0ICsgMC4yNCk7XG4gICAgICBvc2MuY29ubmVjdChnYWluKS5jb25uZWN0KGRlc3QpO1xuICAgICAgb3NjLnN0YXJ0KHN0YXJ0KTtcbiAgICAgIG9zYy5zdG9wKHN0YXJ0ICsgMC4yNik7XG4gICAgfSk7XG4gIH1cblxuICBwdWJsaWMgZGlzcG9zZSgpOiB2b2lkIHtcbiAgICBjb25zdCBvbGRDdHggPSB0aGlzLmN0eDtcbiAgICB0aGlzLmN0eCA9IG51bGw7XG4gICAgdGhpcy5zZnhHYWluID0gbnVsbDtcbiAgICBpZiAob2xkQ3R4ICYmIG9sZEN0eC5zdGF0ZSAhPT0gJ2Nsb3NlZCcpIHtcbiAgICAgIHZvaWQgb2xkQ3R4LmNsb3NlKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cbiAgfVxufVxuIiwgImltcG9ydCB7IGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24gfSBmcm9tICcuL3NvdW5kJztcbmltcG9ydCB7IGZyZXFUb01pZGksIG1pZGlUb0ZyZXEsIE1pY0Jsb2NrUmVhc29uLCBNaWNTdGF0dXMsIE9jdGF2ZVJhbmdlLCBQaXRjaFJlYWRpbmcgfSBmcm9tICcuL3R5cGVzJztcblxuLyoqXG4gKiBSZWFsLXRpbWUgWUlOIGF1dG9jb3JyZWxhdGlvbiBwaXRjaCBkZXRlY3RvciB1c2luZyBXZWIgQXVkaW8gQW5hbHlzZXJOb2RlLlxuICogVHVuZWQgc3BlY2lmaWNhbGx5IGZvciBodW1hbiBzaW5naW5nIHZvaWNlIHdpdGhpbiBhIHNlbGVjdGFibGUgMS1vY3RhdmUgcmFuZ2VcbiAqIHdpdGggaGFsZi1waXRjaCAoc2VtaXRvbmUpIGFjY3VyYWN5IGFuZCBsb3cgbGF0ZW5jeS5cbiAqL1xuZXhwb3J0IGNsYXNzIFBpdGNoRGV0ZWN0b3Ige1xuICBwcml2YXRlIGF1ZGlvQ3R4OiBBdWRpb0NvbnRleHQgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBhbmFseXNlcjogQW5hbHlzZXJOb2RlIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgc3RyZWFtOiBNZWRpYVN0cmVhbSB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHNvdXJjZTogTWVkaWFTdHJlYW1BdWRpb1NvdXJjZU5vZGUgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBidWZmZXI6IEZsb2F0MzJBcnJheTxBcnJheUJ1ZmZlcj4gPSBuZXcgRmxvYXQzMkFycmF5KDIwNDgpO1xuICBwcml2YXRlIHN0YXR1czogTWljU3RhdHVzID0gJ2lkbGUnO1xuICBwcml2YXRlIGxhc3RFcnJvciA9ICcnO1xuICBwcml2YXRlIGJsb2NrUmVhc29uOiBNaWNCbG9ja1JlYXNvbiA9ICdub25lJztcbiAgcHJpdmF0ZSBsYXN0Um1zID0gMDtcbiAgcHJpdmF0ZSBwZW5kaW5nUmVxdWVzdDogUHJvbWlzZTxNaWNTdGF0dXM+IHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgcmVjZW50TWlkaXM6IG51bWJlcltdID0gW107XG4gIHByaXZhdGUgbGFzdFJlYWRpbmc6IFBpdGNoUmVhZGluZyB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIGxhc3RWYWxpZFRpbWUgPSAwO1xuXG4gIHB1YmxpYyBnZXRTdGF0dXMoKTogTWljU3RhdHVzIHtcbiAgICByZXR1cm4gdGhpcy5zdGF0dXM7XG4gIH1cblxuICBwdWJsaWMgZ2V0RXJyb3IoKTogc3RyaW5nIHtcbiAgICByZXR1cm4gdGhpcy5sYXN0RXJyb3I7XG4gIH1cblxuICBwdWJsaWMgZ2V0QmxvY2tSZWFzb24oKTogTWljQmxvY2tSZWFzb24ge1xuICAgIHJldHVybiB0aGlzLmJsb2NrUmVhc29uO1xuICB9XG5cbiAgcHVibGljIGdldExldmVsKCk6IG51bWJlciB7XG4gICAgaWYgKHRoaXMuc3RhdHVzICE9PSAnYWN0aXZlJykgcmV0dXJuIDA7XG4gICAgcmV0dXJuIE1hdGgubWF4KDAsIE1hdGgubWluKDEsIHRoaXMubGFzdFJtcyAqIDEyKSk7XG4gIH1cblxuICBwdWJsaWMgaXNBY3RpdmUoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMuc3RhdHVzID09PSAnYWN0aXZlJyAmJiB0aGlzLmFuYWx5c2VyICE9PSBudWxsO1xuICB9XG5cbiAgcHJpdmF0ZSBkZXRlY3RFbnZpcm9ubWVudEJsb2NrKCk6IHsgcmVhc29uOiBNaWNCbG9ja1JlYXNvbjsgZXJyb3I6IHN0cmluZyB9IHtcbiAgICBjb25zdCBpc09wYXF1ZU9yaWdpbiA9XG4gICAgICB0eXBlb2Ygd2luZG93ICE9PSAndW5kZWZpbmVkJyAmJlxuICAgICAgKHdpbmRvdy5vcmlnaW4gPT09ICdudWxsJyB8fCB3aW5kb3cubG9jYXRpb24/Lm9yaWdpbiA9PT0gJ251bGwnKTtcbiAgICBpZiAoaXNPcGFxdWVPcmlnaW4pIHtcbiAgICAgIHJldHVybiB7IHJlYXNvbjogJ29wYXF1ZV9vcmlnaW4nLCBlcnJvcjogJ0ludmFsaWQgc2VjdXJpdHkgb3JpZ2luIChzYW5kYm94ZWQgZnJhbWUpJyB9O1xuICAgIH1cblxuICAgIGlmICh0eXBlb2Ygd2luZG93ICE9PSAndW5kZWZpbmVkJyAmJiB3aW5kb3cuaXNTZWN1cmVDb250ZXh0ID09PSBmYWxzZSkge1xuICAgICAgcmV0dXJuIHsgcmVhc29uOiAnaW5zZWN1cmVfY29udGV4dCcsIGVycm9yOiAnSFRUUFMgcmVxdWlyZWQgZm9yIG1pYycgfTtcbiAgICB9XG5cbiAgICBjb25zdCBwb2xpY3lCbG9ja2VkID1cbiAgICAgIHR5cGVvZiBkb2N1bWVudCAhPT0gJ3VuZGVmaW5lZCcgJiZcbiAgICAgIChkb2N1bWVudCBhcyB1bmtub3duIGFzIHsgcGVybWlzc2lvbnNQb2xpY3k/OiB7IGFsbG93c0ZlYXR1cmU/OiAoZjogc3RyaW5nKSA9PiBib29sZWFuIH0gfSlcbiAgICAgICAgLnBlcm1pc3Npb25zUG9saWN5Py5hbGxvd3NGZWF0dXJlPy4oJ21pY3JvcGhvbmUnKSA9PT0gZmFsc2U7XG4gICAgaWYgKHBvbGljeUJsb2NrZWQpIHtcbiAgICAgIHJldHVybiB7IHJlYXNvbjogJ3Blcm1pc3Npb25zX3BvbGljeScsIGVycm9yOiAnQmxvY2tlZCBieSBmcmFtZSBwb2xpY3knIH07XG4gICAgfVxuXG4gICAgaWYgKFxuICAgICAgdHlwZW9mIG5hdmlnYXRvciA9PT0gJ3VuZGVmaW5lZCcgfHxcbiAgICAgICFuYXZpZ2F0b3IubWVkaWFEZXZpY2VzIHx8XG4gICAgICB0eXBlb2YgbmF2aWdhdG9yLm1lZGlhRGV2aWNlcy5nZXRVc2VyTWVkaWEgIT09ICdmdW5jdGlvbidcbiAgICApIHtcbiAgICAgIHJldHVybiB7IHJlYXNvbjogJ3Vuc3VwcG9ydGVkJywgZXJyb3I6ICdNaWNyb3Bob25lIG5vdCBzdXBwb3J0ZWQnIH07XG4gICAgfVxuXG4gICAgcmV0dXJuIHsgcmVhc29uOiAnbm9uZScsIGVycm9yOiAnJyB9O1xuICB9XG5cbiAgcHJpdmF0ZSBjbGFzc2lmeUVycm9yKGVycjogdW5rbm93bik6IHtcbiAgICBzdGF0dXM6IE1pY1N0YXR1cztcbiAgICByZWFzb246IE1pY0Jsb2NrUmVhc29uO1xuICAgIGVycm9yOiBzdHJpbmc7XG4gICAgbmFtZTogc3RyaW5nO1xuICAgIG1lc3NhZ2U6IHN0cmluZztcbiAgfSB7XG4gICAgY29uc3QgbmFtZSA9IGVyciBpbnN0YW5jZW9mIEVycm9yID8gZXJyLm5hbWUgOiAnJztcbiAgICBjb25zdCBtZXNzYWdlID0gZXJyIGluc3RhbmNlb2YgRXJyb3IgPyBlcnIubWVzc2FnZSA6IFN0cmluZyhlcnIgPz8gJycpO1xuICAgIGNvbnN0IGxvd2VyTXNnID0gbWVzc2FnZS50b0xvd2VyQ2FzZSgpO1xuICAgIGNvbnN0IGVudiA9IHRoaXMuZGV0ZWN0RW52aXJvbm1lbnRCbG9jaygpO1xuXG4gICAgY29uc3QgaXNBdWRpb1Nlc3Npb25FcnIgPSAvYXVkaW9cXHMqc2Vzc2lvbnxjYXRlZ29yeS4qY2FwdHVyZS9pLnRlc3QobWVzc2FnZSk7XG4gICAgaWYgKGlzQXVkaW9TZXNzaW9uRXJyKSB7XG4gICAgICByZXR1cm4ge1xuICAgICAgICBzdGF0dXM6ICd1bmF2YWlsYWJsZScsXG4gICAgICAgIHJlYXNvbjogJ2F1ZGlvX3Nlc3Npb24nLFxuICAgICAgICBlcnJvcjogJ0Jsb2NrZWQgYnkgbW9iaWxlIGF1ZGlvIHNlc3Npb24nLFxuICAgICAgICBuYW1lLFxuICAgICAgICBtZXNzYWdlLFxuICAgICAgfTtcbiAgICB9XG5cbiAgICBjb25zdCBpc1NlY3VyaXR5T3JpZ2luRXJyID1cbiAgICAgIG5hbWUgPT09ICdTZWN1cml0eUVycm9yJyB8fFxuICAgICAgbG93ZXJNc2cuaW5jbHVkZXMoJ2ludmFsaWQgc2VjdXJpdHkgb3JpZ2luJykgfHxcbiAgICAgIGxvd2VyTXNnLmluY2x1ZGVzKCdzZWN1cmUgb3JpZ2luJyk7XG5cbiAgICBpZiAoaXNTZWN1cml0eU9yaWdpbkVycikge1xuICAgICAgaWYgKGVudi5yZWFzb24gPT09ICdpbnNlY3VyZV9jb250ZXh0Jykge1xuICAgICAgICByZXR1cm4ge1xuICAgICAgICAgIHN0YXR1czogJ3VuYXZhaWxhYmxlJyxcbiAgICAgICAgICByZWFzb246ICdpbnNlY3VyZV9jb250ZXh0JyxcbiAgICAgICAgICBlcnJvcjogJ0hUVFBTIHJlcXVpcmVkIGZvciBtaWMnLFxuICAgICAgICAgIG5hbWUsXG4gICAgICAgICAgbWVzc2FnZSxcbiAgICAgICAgfTtcbiAgICAgIH1cbiAgICAgIGlmIChlbnYucmVhc29uID09PSAncGVybWlzc2lvbnNfcG9saWN5JyB8fCBsb3dlck1zZy5pbmNsdWRlcygncG9saWN5JykpIHtcbiAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICBzdGF0dXM6ICdkZW5pZWQnLFxuICAgICAgICAgIHJlYXNvbjogJ3Blcm1pc3Npb25zX3BvbGljeScsXG4gICAgICAgICAgZXJyb3I6ICdCbG9ja2VkIGJ5IGZyYW1lIHBvbGljeScsXG4gICAgICAgICAgbmFtZSxcbiAgICAgICAgICBtZXNzYWdlLFxuICAgICAgICB9O1xuICAgICAgfVxuICAgICAgcmV0dXJuIHtcbiAgICAgICAgc3RhdHVzOiAndW5hdmFpbGFibGUnLFxuICAgICAgICByZWFzb246ICdvcGFxdWVfb3JpZ2luJyxcbiAgICAgICAgZXJyb3I6ICdJbnZhbGlkIHNlY3VyaXR5IG9yaWdpbiAoc2FuZGJveGVkIGZyYW1lKScsXG4gICAgICAgIG5hbWUsXG4gICAgICAgIG1lc3NhZ2UsXG4gICAgICB9O1xuICAgIH1cblxuICAgIGlmIChuYW1lID09PSAnTm90QWxsb3dlZEVycm9yJyB8fCBuYW1lID09PSAnUGVybWlzc2lvbkRlbmllZEVycm9yJykge1xuICAgICAgaWYgKGVudi5yZWFzb24gPT09ICdwZXJtaXNzaW9uc19wb2xpY3knIHx8IGxvd2VyTXNnLmluY2x1ZGVzKCdwb2xpY3knKSkge1xuICAgICAgICByZXR1cm4ge1xuICAgICAgICAgIHN0YXR1czogJ2RlbmllZCcsXG4gICAgICAgICAgcmVhc29uOiAncGVybWlzc2lvbnNfcG9saWN5JyxcbiAgICAgICAgICBlcnJvcjogJ0Jsb2NrZWQgYnkgZnJhbWUgcG9saWN5JyxcbiAgICAgICAgICBuYW1lLFxuICAgICAgICAgIG1lc3NhZ2UsXG4gICAgICAgIH07XG4gICAgICB9XG4gICAgICBpZiAoZW52LnJlYXNvbiA9PT0gJ29wYXF1ZV9vcmlnaW4nKSB7XG4gICAgICAgIHJldHVybiB7XG4gICAgICAgICAgc3RhdHVzOiAndW5hdmFpbGFibGUnLFxuICAgICAgICAgIHJlYXNvbjogJ29wYXF1ZV9vcmlnaW4nLFxuICAgICAgICAgIGVycm9yOiAnSW52YWxpZCBzZWN1cml0eSBvcmlnaW4gKHNhbmRib3hlZCBmcmFtZSknLFxuICAgICAgICAgIG5hbWUsXG4gICAgICAgICAgbWVzc2FnZSxcbiAgICAgICAgfTtcbiAgICAgIH1cbiAgICAgIHJldHVybiB7XG4gICAgICAgIHN0YXR1czogJ2RlbmllZCcsXG4gICAgICAgIHJlYXNvbjogJ3Blcm1pc3Npb25fZGVuaWVkJyxcbiAgICAgICAgZXJyb3I6ICdQZXJtaXNzaW9uIGJsb2NrZWQnLFxuICAgICAgICBuYW1lLFxuICAgICAgICBtZXNzYWdlLFxuICAgICAgfTtcbiAgICB9XG5cbiAgICBpZiAobmFtZSA9PT0gJ05vdEZvdW5kRXJyb3InIHx8IG5hbWUgPT09ICdEZXZpY2VzTm90Rm91bmRFcnJvcicpIHtcbiAgICAgIHJldHVybiB7XG4gICAgICAgIHN0YXR1czogJ3VuYXZhaWxhYmxlJyxcbiAgICAgICAgcmVhc29uOiAnbm90X2ZvdW5kJyxcbiAgICAgICAgZXJyb3I6ICdObyBtaWNyb3Bob25lIGZvdW5kJyxcbiAgICAgICAgbmFtZSxcbiAgICAgICAgbWVzc2FnZSxcbiAgICAgIH07XG4gICAgfVxuXG4gICAgaWYgKG5hbWUgPT09ICdOb3RSZWFkYWJsZUVycm9yJyB8fCBuYW1lID09PSAnVHJhY2tTdGFydEVycm9yJykge1xuICAgICAgcmV0dXJuIHtcbiAgICAgICAgc3RhdHVzOiAnZGVuaWVkJyxcbiAgICAgICAgcmVhc29uOiAnYnVzeScsXG4gICAgICAgIGVycm9yOiAnTWljIGJ1c3kgaW4gYW5vdGhlciBhcHAnLFxuICAgICAgICBuYW1lLFxuICAgICAgICBtZXNzYWdlLFxuICAgICAgfTtcbiAgICB9XG5cbiAgICByZXR1cm4ge1xuICAgICAgc3RhdHVzOiAndW5hdmFpbGFibGUnLFxuICAgICAgcmVhc29uOiBlbnYucmVhc29uICE9PSAnbm9uZScgPyBlbnYucmVhc29uIDogJ290aGVyJyxcbiAgICAgIGVycm9yOiBtZXNzYWdlIHx8IGVudi5lcnJvciB8fCAnTWljcm9waG9uZSB1bmF2YWlsYWJsZScsXG4gICAgICBuYW1lLFxuICAgICAgbWVzc2FnZSxcbiAgICB9O1xuICB9XG5cbiAgcHVibGljIGNoZWNrQXZhaWxhYmlsaXR5KCk6IE1pY1N0YXR1cyB7XG4gICAgY29uc3QgZW52ID0gdGhpcy5kZXRlY3RFbnZpcm9ubWVudEJsb2NrKCk7XG4gICAgaWYgKGVudi5yZWFzb24gIT09ICdub25lJykge1xuICAgICAgdGhpcy5zdGF0dXMgPSBlbnYucmVhc29uID09PSAncGVybWlzc2lvbnNfcG9saWN5JyA/ICdkZW5pZWQnIDogJ3VuYXZhaWxhYmxlJztcbiAgICAgIHRoaXMuYmxvY2tSZWFzb24gPSBlbnYucmVhc29uO1xuICAgICAgdGhpcy5sYXN0RXJyb3IgPSBlbnYuZXJyb3I7XG4gICAgfSBlbHNlIGlmICh0aGlzLnN0YXR1cyA9PT0gJ3VuYXZhaWxhYmxlJykge1xuICAgICAgdGhpcy5zdGF0dXMgPSAnaWRsZSc7XG4gICAgICB0aGlzLmJsb2NrUmVhc29uID0gJ25vbmUnO1xuICAgICAgdGhpcy5sYXN0RXJyb3IgPSAnJztcbiAgICB9XG4gICAgcmV0dXJuIHRoaXMuc3RhdHVzO1xuICB9XG5cbiAgcHVibGljIHJlc3VtZUNvbnRleHQoKTogdm9pZCB7XG4gICAgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpO1xuICAgIGlmICh0aGlzLmF1ZGlvQ3R4ICYmIHRoaXMuYXVkaW9DdHguc3RhdGUgPT09ICdzdXNwZW5kZWQnKSB7XG4gICAgICB2b2lkIHRoaXMuYXVkaW9DdHgucmVzdW1lKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cbiAgfVxuXG4gIHB1YmxpYyByZXF1ZXN0TWljKFxuICAgIGdldE9yQ3JlYXRlQ29udGV4dD86ICgpID0+IEF1ZGlvQ29udGV4dCB8IG51bGwsXG4gICAgb25TdGF0dXNDaGFuZ2U/OiAoKSA9PiB2b2lkLFxuICAgIHByZXBhcmVGb3JDYXB0dXJlPzogKCkgPT4gdm9pZCxcbiAgICByZXNldE91dHB1dENvbnRleHQ/OiAoKSA9PiBQcm9taXNlPHZvaWQ+LFxuICApOiBQcm9taXNlPE1pY1N0YXR1cz4ge1xuICAgIC8vIFJldXNlIGxpdmUgc3RyZWFtIGlmIGFscmVhZHkgYWN0aXZlXG4gICAgY29uc3QgaGFzTGl2ZVRyYWNrID1cbiAgICAgIHRoaXMuc3RyZWFtPy5nZXRBdWRpb1RyYWNrcygpLnNvbWUoKHQpID0+IHQucmVhZHlTdGF0ZSA9PT0gJ2xpdmUnKSA/PyBmYWxzZTtcbiAgICBpZiAodGhpcy5zdGF0dXMgPT09ICdhY3RpdmUnICYmIGhhc0xpdmVUcmFjayAmJiB0aGlzLmFuYWx5c2VyKSB7XG4gICAgICBlbnN1cmVQbGF5QW5kUmVjb3JkQXVkaW9TZXNzaW9uKCk7XG4gICAgICBpZiAodGhpcy5hdWRpb0N0eCAmJiB0aGlzLmF1ZGlvQ3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgICB2b2lkIHRoaXMuYXVkaW9DdHgucmVzdW1lKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgICAgfVxuICAgICAgcmV0dXJuIFByb21pc2UucmVzb2x2ZSgnYWN0aXZlJyk7XG4gICAgfVxuXG4gICAgaWYgKFxuICAgICAgdHlwZW9mIG5hdmlnYXRvciA9PT0gJ3VuZGVmaW5lZCcgfHxcbiAgICAgICFuYXZpZ2F0b3IubWVkaWFEZXZpY2VzIHx8XG4gICAgICB0eXBlb2YgbmF2aWdhdG9yLm1lZGlhRGV2aWNlcy5nZXRVc2VyTWVkaWEgIT09ICdmdW5jdGlvbidcbiAgICApIHtcbiAgICAgIGNvbnN0IGVudiA9IHRoaXMuZGV0ZWN0RW52aXJvbm1lbnRCbG9jaygpO1xuICAgICAgdGhpcy5zdGF0dXMgPSAndW5hdmFpbGFibGUnO1xuICAgICAgdGhpcy5ibG9ja1JlYXNvbiA9IGVudi5yZWFzb24gIT09ICdub25lJyA/IGVudi5yZWFzb24gOiAndW5zdXBwb3J0ZWQnO1xuICAgICAgdGhpcy5sYXN0RXJyb3IgPSBlbnYuZXJyb3IgfHwgJ01pY3JvcGhvbmUgbm90IHN1cHBvcnRlZCc7XG4gICAgICBjb25zb2xlLndhcm4oJ1tQaXRjaFdpbmddIE1pY3JvcGhvbmUgQVBJIHVuYXZhaWxhYmxlOicsIHRoaXMubGFzdEVycm9yKTtcbiAgICAgIG9uU3RhdHVzQ2hhbmdlPy4oKTtcbiAgICAgIHJldHVybiBQcm9taXNlLnJlc29sdmUodGhpcy5zdGF0dXMpO1xuICAgIH1cblxuICAgIC8vIE9uIGlPUyBTYWZhcmkvV2ViS2l0LCBzd2l0Y2ggQXVkaW9TZXNzaW9uIHRvIHBsYXktYW5kLXJlY29yZCBCRUZPUkUgZ2V0VXNlck1lZGlhXG4gICAgLy8gYW5kIHN1c3BlbmQgYW55IGV4aXN0aW5nIG91dHB1dCBBdWRpb0NvbnRleHQgc3luY2hyb25vdXNseSB3aXRob3V0IGJyZWFraW5nIGdlc3R1cmUgYWN0aXZhdGlvbi5cbiAgICBwcmVwYXJlRm9yQ2FwdHVyZT8uKCk7XG4gICAgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpO1xuXG4gICAgLy8gSW52b2tlIGdldFVzZXJNZWRpYSh7IGF1ZGlvOiB0cnVlIH0pIGRpcmVjdGx5IGFuZCBzeW5jaHJvbm91c2x5IGluc2lkZSB0aGUgdXNlciBnZXN0dXJlIGhhbmRsZXJcbiAgICBsZXQgZ3VtUHJvbWlzZTogUHJvbWlzZTxNZWRpYVN0cmVhbT47XG4gICAgdHJ5IHtcbiAgICAgIGd1bVByb21pc2UgPSBuYXZpZ2F0b3IubWVkaWFEZXZpY2VzLmdldFVzZXJNZWRpYSh7IGF1ZGlvOiB0cnVlIH0pO1xuICAgIH0gY2F0Y2ggKHN5bmNFcnIpIHtcbiAgICAgIGNvbnN0IGNsYXNzaWZpZWQgPSB0aGlzLmNsYXNzaWZ5RXJyb3Ioc3luY0Vycik7XG4gICAgICB0aGlzLnN0YXR1cyA9IGNsYXNzaWZpZWQuc3RhdHVzO1xuICAgICAgdGhpcy5ibG9ja1JlYXNvbiA9IGNsYXNzaWZpZWQucmVhc29uO1xuICAgICAgdGhpcy5sYXN0RXJyb3IgPSBjbGFzc2lmaWVkLmVycm9yO1xuICAgICAgdGhpcy5sYXN0Um1zID0gMDtcbiAgICAgIGNvbnNvbGUud2FybignW1BpdGNoV2luZ10gZ2V0VXNlck1lZGlhIGZhaWxlZDonLCBjbGFzc2lmaWVkLm5hbWUgfHwgJ0Vycm9yJywgY2xhc3NpZmllZC5tZXNzYWdlKTtcbiAgICAgIG9uU3RhdHVzQ2hhbmdlPy4oKTtcbiAgICAgIHJldHVybiBQcm9taXNlLnJlc29sdmUodGhpcy5zdGF0dXMpO1xuICAgIH1cblxuICAgIHRoaXMuc3RhdHVzID0gJ3JlcXVlc3RpbmcnO1xuICAgIHRoaXMuYmxvY2tSZWFzb24gPSAnbm9uZSc7XG4gICAgdGhpcy5sYXN0RXJyb3IgPSAnJztcbiAgICBvblN0YXR1c0NoYW5nZT8uKCk7XG5cbiAgICBjb25zdCByZXF1ZXN0UHJvbWlzZSA9IChhc3luYyAoKTogUHJvbWlzZTxNaWNTdGF0dXM+ID0+IHtcbiAgICAgIHRyeSB7XG4gICAgICAgIGxldCBzdHJlYW06IE1lZGlhU3RyZWFtO1xuICAgICAgICB0cnkge1xuICAgICAgICAgIHN0cmVhbSA9IGF3YWl0IGd1bVByb21pc2U7XG4gICAgICAgIH0gY2F0Y2ggKGZpcnN0RXJyKSB7XG4gICAgICAgICAgY29uc3QgZmlyc3RNc2cgPSBmaXJzdEVyciBpbnN0YW5jZW9mIEVycm9yID8gZmlyc3RFcnIubWVzc2FnZSA6IFN0cmluZyhmaXJzdEVyciA/PyAnJyk7XG4gICAgICAgICAgY29uc3QgaXNBdWRpb1Nlc3Npb25FcnIgPSAvYXVkaW9cXHMqc2Vzc2lvbnxjYXRlZ29yeS9pLnRlc3QoZmlyc3RNc2cpO1xuICAgICAgICAgIGlmICghaXNBdWRpb1Nlc3Npb25FcnIpIHtcbiAgICAgICAgICAgIHRocm93IGZpcnN0RXJyO1xuICAgICAgICAgIH1cbiAgICAgICAgICAvLyBDbG9zZSBhbnkgZXhpc3Rpbmcgb3V0cHV0IEF1ZGlvQ29udGV4dCBhbmQgbGV0IFdlYktpdCBhdXRvLW5lZ290aWF0ZSBBdWRpb1Nlc3Npb24gb24gcmV0cnlcbiAgICAgICAgICBpZiAodGhpcy5hdWRpb0N0eCAmJiB0aGlzLmF1ZGlvQ3R4LnN0YXRlICE9PSAnY2xvc2VkJykge1xuICAgICAgICAgICAgYXdhaXQgdGhpcy5hdWRpb0N0eC5jbG9zZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICAgICAgICAgIHRoaXMuYXVkaW9DdHggPSBudWxsO1xuICAgICAgICAgIH1cbiAgICAgICAgICBhd2FpdCByZXNldE91dHB1dENvbnRleHQ/LigpO1xuICAgICAgICAgIGlmICh0eXBlb2YgbmF2aWdhdG9yICE9PSAndW5kZWZpbmVkJyAmJiAnYXVkaW9TZXNzaW9uJyBpbiBuYXZpZ2F0b3IpIHtcbiAgICAgICAgICAgIGNvbnN0IG5hdiA9IG5hdmlnYXRvciBhcyBOYXZpZ2F0b3IgJiB7IGF1ZGlvU2Vzc2lvbj86IHsgdHlwZTogc3RyaW5nIH0gfTtcbiAgICAgICAgICAgIGlmIChuYXYuYXVkaW9TZXNzaW9uKSB7XG4gICAgICAgICAgICAgIHRyeSB7XG4gICAgICAgICAgICAgICAgbmF2LmF1ZGlvU2Vzc2lvbi50eXBlID0gJ2F1dG8nO1xuICAgICAgICAgICAgICB9IGNhdGNoIHt9XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfVxuICAgICAgICAgIHN0cmVhbSA9IGF3YWl0IG5hdmlnYXRvci5tZWRpYURldmljZXMuZ2V0VXNlck1lZGlhKHsgYXVkaW86IHRydWUgfSk7XG4gICAgICAgIH1cblxuICAgICAgICBlbnN1cmVQbGF5QW5kUmVjb3JkQXVkaW9TZXNzaW9uKCk7XG4gICAgICAgIGNvbnN0IEN0eCA9XG4gICAgICAgICAgd2luZG93LkF1ZGlvQ29udGV4dCB8fFxuICAgICAgICAgICh3aW5kb3cgYXMgdW5rbm93biBhcyB7IHdlYmtpdEF1ZGlvQ29udGV4dD86IHR5cGVvZiBBdWRpb0NvbnRleHQgfSkud2Via2l0QXVkaW9Db250ZXh0O1xuICAgICAgICBjb25zdCBhY3RpdmVDdHggPSBnZXRPckNyZWF0ZUNvbnRleHQ/LigpID8/IHRoaXMuYXVkaW9DdHggPz8gKEN0eCA/IG5ldyBDdHgoKSA6IG51bGwpO1xuICAgICAgICBpZiAoIWFjdGl2ZUN0eCkge1xuICAgICAgICAgIHRocm93IG5ldyBFcnJvcignQXVkaW9Db250ZXh0IHVuYXZhaWxhYmxlJyk7XG4gICAgICAgIH1cbiAgICAgICAgaWYgKGFjdGl2ZUN0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgICAgICBhd2FpdCBhY3RpdmVDdHgucmVzdW1lKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgICAgICB9XG5cbiAgICAgICAgLy8gQ2xlYW4gdXAgYW55IHByZXZpb3VzIHN0cmVhbSBiZWZvcmUgd2lyaW5nIHRoZSBuZXcgb25lXG4gICAgICAgIGlmICh0aGlzLnNvdXJjZSkge1xuICAgICAgICAgIHRyeSB7XG4gICAgICAgICAgICB0aGlzLnNvdXJjZS5kaXNjb25uZWN0KCk7XG4gICAgICAgICAgfSBjYXRjaCB7fVxuICAgICAgICB9XG4gICAgICAgIGlmICh0aGlzLnN0cmVhbSkge1xuICAgICAgICAgIGZvciAoY29uc3QgdHJhY2sgb2YgdGhpcy5zdHJlYW0uZ2V0VHJhY2tzKCkpIHtcbiAgICAgICAgICAgIHRyYWNrLnN0b3AoKTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cblxuICAgICAgICBjb25zdCBhbmFseXNlciA9IGFjdGl2ZUN0eC5jcmVhdGVBbmFseXNlcigpO1xuICAgICAgICBhbmFseXNlci5mZnRTaXplID0gMjA0ODtcbiAgICAgICAgYW5hbHlzZXIuc21vb3RoaW5nVGltZUNvbnN0YW50ID0gMDtcblxuICAgICAgICBjb25zdCBzb3VyY2UgPSBhY3RpdmVDdHguY3JlYXRlTWVkaWFTdHJlYW1Tb3VyY2Uoc3RyZWFtKTtcbiAgICAgICAgc291cmNlLmNvbm5lY3QoYW5hbHlzZXIpO1xuXG4gICAgICAgIGZvciAoY29uc3QgdHJhY2sgb2Ygc3RyZWFtLmdldEF1ZGlvVHJhY2tzKCkpIHtcbiAgICAgICAgICB0cmFjay5hZGRFdmVudExpc3RlbmVyKCdlbmRlZCcsICgpID0+IHtcbiAgICAgICAgICAgIGlmICh0aGlzLnN0cmVhbSA9PT0gc3RyZWFtKSB7XG4gICAgICAgICAgICAgIHRoaXMuc3RhdHVzID0gJ2lkbGUnO1xuICAgICAgICAgICAgICB0aGlzLmJsb2NrUmVhc29uID0gJ25vbmUnO1xuICAgICAgICAgICAgICB0aGlzLmxhc3RFcnJvciA9ICdNaWNyb3Bob25lIGRpc2Nvbm5lY3RlZCc7XG4gICAgICAgICAgICAgIHRoaXMubGFzdFJtcyA9IDA7XG4gICAgICAgICAgICAgIG9uU3RhdHVzQ2hhbmdlPy4oKTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICB9KTtcbiAgICAgICAgfVxuXG4gICAgICAgIHRoaXMuYXVkaW9DdHggPSBhY3RpdmVDdHg7XG4gICAgICAgIHRoaXMuYW5hbHlzZXIgPSBhbmFseXNlcjtcbiAgICAgICAgdGhpcy5zdHJlYW0gPSBzdHJlYW07XG4gICAgICAgIHRoaXMuc291cmNlID0gc291cmNlO1xuICAgICAgICB0aGlzLmJ1ZmZlciA9IG5ldyBGbG9hdDMyQXJyYXkoYW5hbHlzZXIuZmZ0U2l6ZSk7XG4gICAgICAgIHRoaXMucmVjZW50TWlkaXMgPSBbXTtcbiAgICAgICAgdGhpcy5sYXN0Um1zID0gMDtcbiAgICAgICAgdGhpcy5sYXN0RXJyb3IgPSAnJztcbiAgICAgICAgdGhpcy5ibG9ja1JlYXNvbiA9ICdub25lJztcbiAgICAgICAgdGhpcy5zdGF0dXMgPSAnYWN0aXZlJztcbiAgICAgICAgb25TdGF0dXNDaGFuZ2U/LigpO1xuICAgICAgICByZXR1cm4gdGhpcy5zdGF0dXM7XG4gICAgICB9IGNhdGNoIChlcnIpIHtcbiAgICAgICAgY29uc3QgY2xhc3NpZmllZCA9IHRoaXMuY2xhc3NpZnlFcnJvcihlcnIpO1xuICAgICAgICBsZXQgaW5JZnJhbWUgPSBmYWxzZTtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICBpbklmcmFtZSA9IHR5cGVvZiB3aW5kb3cgIT09ICd1bmRlZmluZWQnICYmIHdpbmRvdy5zZWxmICE9PSB3aW5kb3cudG9wO1xuICAgICAgICB9IGNhdGNoIHtcbiAgICAgICAgICBpbklmcmFtZSA9IHRydWU7XG4gICAgICAgIH1cbiAgICAgICAgY29uc29sZS53YXJuKCdbUGl0Y2hXaW5nXSBnZXRVc2VyTWVkaWEgZmFpbGVkOicsIGNsYXNzaWZpZWQubmFtZSB8fCAnRXJyb3InLCBjbGFzc2lmaWVkLm1lc3NhZ2UsIHtcbiAgICAgICAgICBvcmlnaW46IHR5cGVvZiB3aW5kb3cgIT09ICd1bmRlZmluZWQnID8gd2luZG93Lm9yaWdpbiA6ICd1bmtub3duJyxcbiAgICAgICAgICBpc1NlY3VyZUNvbnRleHQ6IHR5cGVvZiB3aW5kb3cgIT09ICd1bmRlZmluZWQnID8gd2luZG93LmlzU2VjdXJlQ29udGV4dCA6IGZhbHNlLFxuICAgICAgICAgIGluSWZyYW1lLFxuICAgICAgICAgIGJsb2NrUmVhc29uOiBjbGFzc2lmaWVkLnJlYXNvbixcbiAgICAgICAgfSk7XG5cbiAgICAgICAgdGhpcy5zdGF0dXMgPSBjbGFzc2lmaWVkLnN0YXR1cztcbiAgICAgICAgdGhpcy5ibG9ja1JlYXNvbiA9IGNsYXNzaWZpZWQucmVhc29uO1xuICAgICAgICB0aGlzLmxhc3RFcnJvciA9IGNsYXNzaWZpZWQuZXJyb3I7XG4gICAgICAgIHRoaXMubGFzdFJtcyA9IDA7XG4gICAgICAgIG9uU3RhdHVzQ2hhbmdlPy4oKTtcbiAgICAgICAgcmV0dXJuIHRoaXMuc3RhdHVzO1xuICAgICAgfSBmaW5hbGx5IHtcbiAgICAgICAgdGhpcy5wZW5kaW5nUmVxdWVzdCA9IG51bGw7XG4gICAgICB9XG4gICAgfSkoKTtcblxuICAgIHRoaXMucGVuZGluZ1JlcXVlc3QgPSByZXF1ZXN0UHJvbWlzZTtcbiAgICByZXR1cm4gcmVxdWVzdFByb21pc2U7XG4gIH1cblxuICBwdWJsaWMgZGV0ZWN0KG9jdGF2ZTogT2N0YXZlUmFuZ2UsIG5vd1NlYzogbnVtYmVyKTogUGl0Y2hSZWFkaW5nIHwgbnVsbCB7XG4gICAgaWYgKHRoaXMuc3RhdHVzICE9PSAnYWN0aXZlJyB8fCAhdGhpcy5hbmFseXNlciB8fCAhdGhpcy5hdWRpb0N0eCkge1xuICAgICAgdGhpcy5sYXN0Um1zID0gMDtcbiAgICAgIHJldHVybiBudWxsO1xuICAgIH1cblxuICAgIGlmICh0aGlzLmF1ZGlvQ3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdGhpcy5sYXN0Um1zID0gMDtcbiAgICAgIHJldHVybiBudWxsO1xuICAgIH1cblxuICAgIHRoaXMuYW5hbHlzZXIuZ2V0RmxvYXRUaW1lRG9tYWluRGF0YSh0aGlzLmJ1ZmZlcik7XG5cbiAgICAvLyAxLiBDb21wdXRlIFJNUyBlbmVyZ3kgZ2F0ZVxuICAgIGxldCBzdW1TcSA9IDA7XG4gICAgY29uc3QgbGVuID0gdGhpcy5idWZmZXIubGVuZ3RoO1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgbGVuOyBpKyspIHtcbiAgICAgIGNvbnN0IHMgPSB0aGlzLmJ1ZmZlcltpXTtcbiAgICAgIHN1bVNxICs9IHMgKiBzO1xuICAgIH1cbiAgICBjb25zdCBybXMgPSBNYXRoLnNxcnQoc3VtU3EgLyBsZW4pO1xuICAgIHRoaXMubGFzdFJtcyA9IHJtcztcblxuICAgIGlmIChybXMgPCAwLjAwOCkge1xuICAgICAgaWYgKG5vd1NlYyAtIHRoaXMubGFzdFZhbGlkVGltZSA+IDAuMTgpIHtcbiAgICAgICAgdGhpcy5yZWNlbnRNaWRpcy5sZW5ndGggPSAwO1xuICAgICAgICB0aGlzLmxhc3RSZWFkaW5nID0gbnVsbDtcbiAgICAgIH1cbiAgICAgIHJldHVybiBudWxsO1xuICAgIH1cblxuICAgIC8vIDIuIEZvY3VzIGxhZyBzZWFyY2ggdG8gW3Jvb3RNaWRpIC0gMywgdG9wTWlkaSArIDNdIHRvIHByZXZlbnQgb2N0YXZlIGZsaXBzXG4gICAgY29uc3Qgc2FtcGxlUmF0ZSA9IHRoaXMuYXVkaW9DdHguc2FtcGxlUmF0ZTtcbiAgICBjb25zdCBtaW5GcmVxID0gbWlkaVRvRnJlcShvY3RhdmUucm9vdE1pZGkgLSAzKTtcbiAgICBjb25zdCBtYXhGcmVxID0gbWlkaVRvRnJlcShvY3RhdmUudG9wTWlkaSArIDMpO1xuICAgIGNvbnN0IG1pblRhdSA9IE1hdGgubWF4KDIsIE1hdGguZmxvb3Ioc2FtcGxlUmF0ZSAvIG1heEZyZXEpKTtcbiAgICBjb25zdCBtYXhUYXUgPSBNYXRoLm1pbihNYXRoLmZsb29yKGxlbiAvIDIpIC0gMSwgTWF0aC5jZWlsKHNhbXBsZVJhdGUgLyBtaW5GcmVxKSk7XG5cbiAgICBpZiAobWF4VGF1IDw9IG1pblRhdSArIDIpIHtcbiAgICAgIHJldHVybiBudWxsO1xuICAgIH1cblxuICAgIC8vIDMuIFlJTiBkaWZmZXJlbmNlIGZ1bmN0aW9uICsgY3VtdWxhdGl2ZSBtZWFuIG5vcm1hbGl6ZWQgZGlmZmVyZW5jZSAoQ01OREYpXG4gICAgY29uc3QgeWluTGVuID0gbWF4VGF1ICsgMjtcbiAgICBjb25zdCBkaWZmID0gbmV3IEZsb2F0MzJBcnJheSh5aW5MZW4pO1xuICAgIGNvbnN0IGhhbGZMZW4gPSBNYXRoLmZsb29yKGxlbiAvIDIpO1xuXG4gICAgZm9yIChsZXQgdGF1ID0gMTsgdGF1IDwgeWluTGVuOyB0YXUrKykge1xuICAgICAgbGV0IGFjYyA9IDA7XG4gICAgICBmb3IgKGxldCBpID0gMDsgaSA8IGhhbGZMZW47IGkrKykge1xuICAgICAgICBjb25zdCBkID0gdGhpcy5idWZmZXJbaV0gLSB0aGlzLmJ1ZmZlcltpICsgdGF1XTtcbiAgICAgICAgYWNjICs9IGQgKiBkO1xuICAgICAgfVxuICAgICAgZGlmZlt0YXVdID0gYWNjO1xuICAgIH1cblxuICAgIGNvbnN0IGNtbmRmID0gbmV3IEZsb2F0MzJBcnJheSh5aW5MZW4pO1xuICAgIGNtbmRmWzBdID0gMTtcbiAgICBsZXQgcnVubmluZ1N1bSA9IDA7XG4gICAgZm9yIChsZXQgdGF1ID0gMTsgdGF1IDwgeWluTGVuOyB0YXUrKykge1xuICAgICAgcnVubmluZ1N1bSArPSBkaWZmW3RhdV07XG4gICAgICBjbW5kZlt0YXVdID0gcnVubmluZ1N1bSA+IDAgPyAoZGlmZlt0YXVdICogdGF1KSAvIHJ1bm5pbmdTdW0gOiAxO1xuICAgIH1cblxuICAgIC8vIDQuIEFic29sdXRlIHRocmVzaG9sZCBzZWFyY2ggd2l0aGluIHZvY2FsIG9jdGF2ZSB3aW5kb3dcbiAgICBjb25zdCB0aHJlc2hvbGQgPSAwLjE2O1xuICAgIGxldCBiZXN0VGF1ID0gLTE7XG4gICAgZm9yIChsZXQgdGF1ID0gbWluVGF1OyB0YXUgPD0gbWF4VGF1OyB0YXUrKykge1xuICAgICAgaWYgKGNtbmRmW3RhdV0gPCB0aHJlc2hvbGQpIHtcbiAgICAgICAgd2hpbGUgKHRhdSArIDEgPD0gbWF4VGF1ICYmIGNtbmRmW3RhdSArIDFdIDwgY21uZGZbdGF1XSkge1xuICAgICAgICAgIHRhdSsrO1xuICAgICAgICB9XG4gICAgICAgIGJlc3RUYXUgPSB0YXU7XG4gICAgICAgIGJyZWFrO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIEZhbGxiYWNrIHRvIGdsb2JhbCBtaW5pbXVtIGluIHJhbmdlIGlmIGNsYXJpdHkgaXMgc3RpbGwgZGVjZW50XG4gICAgaWYgKGJlc3RUYXUgPT09IC0xKSB7XG4gICAgICBsZXQgbWluVmFsID0gMC4yODtcbiAgICAgIGZvciAobGV0IHRhdSA9IG1pblRhdTsgdGF1IDw9IG1heFRhdTsgdGF1KyspIHtcbiAgICAgICAgaWYgKGNtbmRmW3RhdV0gPCBtaW5WYWwpIHtcbiAgICAgICAgICBtaW5WYWwgPSBjbW5kZlt0YXVdO1xuICAgICAgICAgIGJlc3RUYXUgPSB0YXU7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICBpZiAoYmVzdFRhdSA9PT0gLTEpIHtcbiAgICAgIHJldHVybiBudWxsO1xuICAgIH1cblxuICAgIC8vIDUuIFBhcmFib2xpYyBpbnRlcnBvbGF0aW9uIGFyb3VuZCBiZXN0VGF1IGZvciBzdWItc2FtcGxlIGZyZXF1ZW5jeSBwcmVjaXNpb25cbiAgICBsZXQgcmVmaW5lZFRhdSA9IGJlc3RUYXU7XG4gICAgaWYgKGJlc3RUYXUgPiAxICYmIGJlc3RUYXUgPCB5aW5MZW4gLSAxKSB7XG4gICAgICBjb25zdCBzMCA9IGNtbmRmW2Jlc3RUYXUgLSAxXTtcbiAgICAgIGNvbnN0IHMxID0gY21uZGZbYmVzdFRhdV07XG4gICAgICBjb25zdCBzMiA9IGNtbmRmW2Jlc3RUYXUgKyAxXTtcbiAgICAgIGNvbnN0IGRlbm9tID0gMiAqICgyICogczEgLSBzMiAtIHMwKTtcbiAgICAgIGlmIChNYXRoLmFicyhkZW5vbSkgPiAxZS02KSB7XG4gICAgICAgIHJlZmluZWRUYXUgPSBiZXN0VGF1ICsgKHMyIC0gczApIC8gZGVub207XG4gICAgICB9XG4gICAgfVxuXG4gICAgY29uc3QgZnJlcXVlbmN5ID0gc2FtcGxlUmF0ZSAvIHJlZmluZWRUYXU7XG4gICAgY29uc3QgY2xhcml0eSA9IE1hdGgubWF4KDAsIE1hdGgubWluKDEsIDEgLSBjbW5kZltiZXN0VGF1XSkpO1xuICAgIGlmICghTnVtYmVyLmlzRmluaXRlKGZyZXF1ZW5jeSkgfHwgZnJlcXVlbmN5IDwgbWluRnJlcSAqIDAuOSB8fCBmcmVxdWVuY3kgPiBtYXhGcmVxICogMS4xKSB7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG5cbiAgICBjb25zdCByYXdNaWRpID0gZnJlcVRvTWlkaShmcmVxdWVuY3kpO1xuXG4gICAgLy8gNi4gMy1zYW1wbGUgbWVkaWFuIGZpbHRlciB0byByZWplY3Qgc2luZ2xlLWZyYW1lIHZvY2FsIGNyYWNrbGVzXG4gICAgdGhpcy5yZWNlbnRNaWRpcy5wdXNoKHJhd01pZGkpO1xuICAgIGlmICh0aGlzLnJlY2VudE1pZGlzLmxlbmd0aCA+IDMpIHtcbiAgICAgIHRoaXMucmVjZW50TWlkaXMuc2hpZnQoKTtcbiAgICB9XG4gICAgY29uc3Qgc29ydGVkID0gWy4uLnRoaXMucmVjZW50TWlkaXNdLnNvcnQoKGEsIGIpID0+IGEgLSBiKTtcbiAgICBjb25zdCBzbW9vdGhlZE1pZGkgPSBzb3J0ZWRbTWF0aC5mbG9vcihzb3J0ZWQubGVuZ3RoIC8gMildO1xuXG4gICAgY29uc3Qgc2VtaXRvbmUgPSBzbW9vdGhlZE1pZGkgLSBvY3RhdmUucm9vdE1pZGk7XG4gICAgY29uc3QgbmVhcmVzdFNlbWl0b25lID0gTWF0aC5yb3VuZChzZW1pdG9uZSk7XG4gICAgY29uc3QgY2VudHNPZmYgPSBNYXRoLnJvdW5kKChzZW1pdG9uZSAtIG5lYXJlc3RTZW1pdG9uZSkgKiAxMDApO1xuXG4gICAgdGhpcy5sYXN0VmFsaWRUaW1lID0gbm93U2VjO1xuICAgIHRoaXMubGFzdFJlYWRpbmcgPSB7XG4gICAgICBmcmVxdWVuY3ksXG4gICAgICBtaWRpOiBzbW9vdGhlZE1pZGksXG4gICAgICBzZW1pdG9uZSxcbiAgICAgIGNlbnRzT2ZmLFxuICAgICAgY2xhcml0eSxcbiAgICAgIHJtcyxcbiAgICB9O1xuICAgIHJldHVybiB0aGlzLmxhc3RSZWFkaW5nO1xuICB9XG5cbiAgcHVibGljIGRpc3Bvc2UoKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuc291cmNlKSB7XG4gICAgICB0cnkge1xuICAgICAgICB0aGlzLnNvdXJjZS5kaXNjb25uZWN0KCk7XG4gICAgICB9IGNhdGNoIHt9XG4gICAgICB0aGlzLnNvdXJjZSA9IG51bGw7XG4gICAgfVxuICAgIGlmICh0aGlzLnN0cmVhbSkge1xuICAgICAgZm9yIChjb25zdCB0cmFjayBvZiB0aGlzLnN0cmVhbS5nZXRUcmFja3MoKSkge1xuICAgICAgICB0cmFjay5zdG9wKCk7XG4gICAgICB9XG4gICAgICB0aGlzLnN0cmVhbSA9IG51bGw7XG4gICAgfVxuICAgIHRoaXMuYW5hbHlzZXIgPSBudWxsO1xuICAgIHRoaXMuYXVkaW9DdHggPSBudWxsO1xuICAgIHRoaXMuc3RhdHVzID0gJ2lkbGUnO1xuICB9XG59XG4iLCAiLyoqIEV4cG9uZW50aWFsIGdsaWRlIHJhdGUgdG93YXJkIHRoZSB0YXJnZXQgbm90ZSAoMS9zKSwgZml0dGVkIGZyb20gdGhlIHJlZmVyZW5jZSByZWNvcmRpbmcuICovXG5leHBvcnQgY29uc3QgQklSRF9TTU9PVEhJTkdfUkFURSA9IDk7XG5cbi8qKiBIb3cgZmFyIChpbiBzZW1pdG9uZXMpIHRoZSB2b2ljZSBtdXN0IGRyaWZ0IGZyb20gdGhlIGN1cnJlbnQgbm90ZSBiZWZvcmUgdGhlIGJpcmQgc3dpdGNoZXMgbm90ZXMuICovXG5leHBvcnQgY29uc3QgU05BUF9IWVNURVJFU0lTID0gMC42MjtcblxuLyoqXG4gKiBUaGUgYmlyZCBzaXRzIG9uIHdob2xlIHNlbWl0b25lcy4gUmV0dXJucyB0aGUgbm90ZSB0aGUgYmlyZCBzaG91bGQgYWltIGZvciBnaXZlbiB0aGUgY3VycmVudCB0YXJnZXRcbiAqIGFuZCBhIGNvbnRpbnVvdXMgcGl0Y2ggKGluIHNlbWl0b25lcywgYW55IHJlZmVyZW5jZSksIG9ubHkgbW92aW5nIG9uY2UgdGhlIHZvaWNlIGlzIGNsZWFybHkgY2xvc2VyXG4gKiB0byBhbm90aGVyIG5vdGUuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBzbmFwVGFyZ2V0KGN1cnJlbnRUYXJnZXQ6IG51bWJlciwgcGl0Y2g6IG51bWJlcik6IG51bWJlciB7XG4gIHJldHVybiBNYXRoLmFicyhwaXRjaCAtIGN1cnJlbnRUYXJnZXQpID4gU05BUF9IWVNURVJFU0lTID8gTWF0aC5yb3VuZChwaXRjaCkgOiBjdXJyZW50VGFyZ2V0O1xufVxuIiwgIi8qKlxuICogRGlmZmljdWx0eSBsZXZlbHMsIG1lYXN1cmVkIGZyb20gdGhlIHJlZmVyZW5jZSBnYW1lICg0NDR4OTYwIHZpZXdwb3J0LCA0My4xcHggcGVyIHNlbWl0b25lKS5cbiAqIFNwZWVkcyBhbmQgZ2FwcyBhcmUgaW4gc2VtaXRvbmUtc3RlcHMgc28gdGhleSBzY2FsZSB3aXRoIHRoZSBwbGF5ZmllbGQuXG4gKi9cbmV4cG9ydCBpbnRlcmZhY2UgTGV2ZWxDb25maWcge1xuICBtaW5TY29yZTogbnVtYmVyO1xuICAvKiogUGlwZSBzY3JvbGwgc3BlZWQgaW4gc2VtaXRvbmUtc3RlcHMgcGVyIHNlY29uZC4gKi9cbiAgc3BlZWRTdGVwczogbnVtYmVyO1xuICAvKiogVmVydGljYWwgb3BlbmluZyBiZXR3ZWVuIHBpcGVzLCBpbiBzZW1pdG9uZS1zdGVwcy4gKi9cbiAgZ2FwU3RlcHM6IG51bWJlcjtcbiAgLyoqIFdoZXRoZXIgc2hhcnBzL2ZsYXRzIGNhbiBhcHBlYXIgYXMgdGFyZ2V0cyAob3RoZXJ3aXNlIG5hdHVyYWxzIG9ubHkpLiAqL1xuICBjaHJvbWF0aWM6IGJvb2xlYW47XG4gIHNreVRvcDogc3RyaW5nO1xuICBza3lCb3R0b206IHN0cmluZztcbn1cblxuZXhwb3J0IGNvbnN0IExFVkVMUzogTGV2ZWxDb25maWdbXSA9IFtcbiAgeyBtaW5TY29yZTogMCwgc3BlZWRTdGVwczogMi4wNDQsIGdhcFN0ZXBzOiAyLjgwOCwgY2hyb21hdGljOiBmYWxzZSwgc2t5VG9wOiAncmdiKDE4MiwyMjMsMjU0KScsIHNreUJvdHRvbTogJ3JnYigyMzksMjQ4LDI1NSknIH0sXG4gIHsgbWluU2NvcmU6IDUsIHNwZWVkU3RlcHM6IDIuNDg5LCBnYXBTdGVwczogMi4yOTcsIGNocm9tYXRpYzogZmFsc2UsIHNreVRvcDogJ3JnYigxMjgsMTk0LDI1NSknLCBza3lCb3R0b206ICdyZ2IoMjE1LDIzOCwyNTQpJyB9LFxuICB7IG1pblNjb3JlOiAxMiwgc3BlZWRTdGVwczogMy4wMTIsIGdhcFN0ZXBzOiAxLjkyNiwgY2hyb21hdGljOiBmYWxzZSwgc2t5VG9wOiAncmdiKDI1NSwyMjMsMTU1KScsIHNreUJvdHRvbTogJ3JnYigyNTUsMjQ0LDIxNiknIH0sXG4gIHsgbWluU2NvcmU6IDIwLCBzcGVlZFN0ZXBzOiAzLjAxMiwgZ2FwU3RlcHM6IDEuOTI2LCBjaHJvbWF0aWM6IHRydWUsIHNreVRvcDogJ3JnYigyNTQsMTcxLDE0NiknLCBza3lCb3R0b206ICdyZ2IoMjU0LDIyNSwxOTEpJyB9LFxuICB7IG1pblNjb3JlOiAzMCwgc3BlZWRTdGVwczogMy41MzYsIGdhcFN0ZXBzOiAxLjkyNiwgY2hyb21hdGljOiB0cnVlLCBza3lUb3A6ICdyZ2IoMjQxLDE3MCwyMDgpJywgc2t5Qm90dG9tOiAncmdiKDI1NSwyMjMsMjMwKScgfSxcbiAgeyBtaW5TY29yZTogNDAsIHNwZWVkU3RlcHM6IDMuNTM2LCBnYXBTdGVwczogMS42MDEsIGNocm9tYXRpYzogdHJ1ZSwgc2t5VG9wOiAncmdiKDE3NSwxNTgsMjQ0KScsIHNreUJvdHRvbTogJ3JnYigyNDQsMjA2LDIzOCknIH0sXG5dO1xuXG4vKiogU2Vjb25kcyBiZXR3ZWVuIHBpcGUgc3Bhd25zIChjb25zdGFudCBhY3Jvc3MgbGV2ZWxzKS4gKi9cbmV4cG9ydCBjb25zdCBQSVBFX0lOVEVSVkFMX1NFQyA9IDMuMDtcblxuLyoqIFBsYXlhYmxlIG5vdGVzIHBlciBydW46IEMuLkIgKDEyIHNlbWl0b25lIHNsb3RzLCBpbmRpY2VzIDAuLjExKS4gKi9cbmV4cG9ydCBjb25zdCBOT1RFX0NPVU5UID0gMTI7XG5cbmV4cG9ydCBjb25zdCBOQVRVUkFMX1NFTUlUT05FUyA9IFswLCAyLCA0LCA1LCA3LCA5LCAxMV07XG5cbmV4cG9ydCBmdW5jdGlvbiBsZXZlbEluZGV4Rm9yU2NvcmUoc2NvcmU6IG51bWJlcik6IG51bWJlciB7XG4gIGxldCBpZHggPSAwO1xuICBmb3IgKGxldCBpID0gMDsgaSA8IExFVkVMUy5sZW5ndGg7IGkrKykge1xuICAgIGlmIChzY29yZSA+PSBMRVZFTFNbaV0ubWluU2NvcmUpIGlkeCA9IGk7XG4gIH1cbiAgcmV0dXJuIGlkeDtcbn1cbiIsICJpbXBvcnQge1xuICBCaXJkU3RhdGUsXG4gIENsb3VkLFxuICBHYW1lU2NyZWVuLFxuICBpc05hdHVyYWxOb3RlLFxuICBtaWRpVG9Ob3RlTmFtZSxcbiAgbWlkaVRvUGl0Y2hDbGFzcyxcbiAgT2N0YXZlUmFuZ2UsXG4gIFBpcGUsXG59IGZyb20gJy4vdHlwZXMnO1xuaW1wb3J0IHsgTEVWRUxTLCBOT1RFX0NPVU5UIH0gZnJvbSAnLi9sZXZlbHMnO1xuXG5jb25zdCBVSV9GT05UID0gJ3N5c3RlbS11aSwgLWFwcGxlLXN5c3RlbSwgXCJIZWx2ZXRpY2EgTmV1ZVwiLCBBcmlhbCwgc2Fucy1zZXJpZic7XG5jb25zdCBQSVBFX0NPTE9SID0gJyMwMEJBQzgnO1xuY29uc3QgUElQRV9DTEVBUkVEX0NPTE9SID0gJyM0REU2NzgnO1xuY29uc3QgU0tZX1dJUEVfU0VDT05EUyA9IDAuNjtcbmNvbnN0IExFVkVMX0JBTk5FUl9TRUNPTkRTID0gMS43O1xuXG5leHBvcnQgaW50ZXJmYWNlIExheW91dE1ldHJpY3Mge1xuICB3aWR0aDogbnVtYmVyO1xuICBoZWlnaHQ6IG51bWJlcjtcbiAgcGxheVRvcDogbnVtYmVyO1xuICBwbGF5Qm90dG9tOiBudW1iZXI7XG4gIHBsYXlIZWlnaHQ6IG51bWJlcjtcbiAgc2VtaXRvbmVTdGVwOiBudW1iZXI7XG4gIGJpcmRYOiBudW1iZXI7XG4gIGJpcmRIaXRSYWRpdXM6IG51bWJlcjtcbiAgYmlyZFZpc3VhbFNjYWxlOiBudW1iZXI7XG4gIHBpcGVXaWR0aDogbnVtYmVyO1xuICBydWxlcldpZHRoOiBudW1iZXI7XG4gIGNvbXBhY3Q6IGJvb2xlYW47XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgUmVuZGVyQ29udGV4dFN0YXRlIHtcbiAgc2NyZWVuOiBHYW1lU2NyZWVuO1xuICBsYXlvdXQ6IExheW91dE1ldHJpY3M7XG4gIG9jdGF2ZTogT2N0YXZlUmFuZ2U7XG4gIGJpcmQ6IEJpcmRTdGF0ZTtcbiAgcGlwZXM6IFBpcGVbXTtcbiAgY2xvdWRzOiBDbG91ZFtdO1xuICBzY29yZTogbnVtYmVyO1xuICBjb3VudGRvd25WYWx1ZTogbnVtYmVyO1xuICBjb3VudGRvd25GcmFjOiBudW1iZXI7IC8vIDAuLjEgcHJvZ3Jlc3Mgd2l0aGluIGN1cnJlbnQgY291bnRkb3duIGJlYXRcbiAgY3VycmVudE5vdGU6IHN0cmluZztcbiAgdGFyZ2V0UGlwZTogUGlwZSB8IG51bGw7XG4gIHNob3dOb3RlUmFpbDogYm9vbGVhbjtcbiAgdGltZTogbnVtYmVyO1xuICBsZXZlbEluZGV4OiBudW1iZXI7XG4gIHByZXZMZXZlbEluZGV4OiBudW1iZXI7XG4gIGxldmVsQWdlOiBudW1iZXI7IC8vIHNlY29uZHMgc2luY2UgdGhlIGxhc3QgbGV2ZWwgY2hhbmdlXG4gIHNjb3JlQWdlOiBudW1iZXI7IC8vIHNlY29uZHMgc2luY2UgdGhlIGxhc3QgcG9pbnRcbiAgbWljTGV2ZWw6IG51bWJlciB8IG51bGw7IC8vIDAuLjEsIG51bGwgd2hlbiBubyBsaXZlIG1pYyAoaGlkZGVuKVxufVxuXG5leHBvcnQgZnVuY3Rpb24gY29tcHV0ZUxheW91dCh3aWR0aDogbnVtYmVyLCBoZWlnaHQ6IG51bWJlcik6IExheW91dE1ldHJpY3Mge1xuICBjb25zdCBjb21wYWN0ID0gaGVpZ2h0IDwgNTAwIHx8IHdpZHRoIDwgNTAwO1xuXG4gIC8vIFByb3BvcnRpb25zIG1lYXN1cmVkIGZyb20gdGhlIHJlZmVyZW5jZTogMTIgbm90ZXMgKEMuLkIpIHNwYWNlZCA0LjQ5JSBvZiB0aGUgaGVpZ2h0IGFwYXJ0LFxuICAvLyB3aXRoIEMgc2l0dGluZyBhdCA3Ni4yNSUgb2YgdGhlIGhlaWdodC4gRXZlcnl0aGluZyBlbHNlIGlzIHNpemVkIGluIHNlbWl0b25lLXN0ZXBzLlxuICBjb25zdCBzZW1pdG9uZVN0ZXAgPSBoZWlnaHQgKiAwLjA0NDk7XG4gIGNvbnN0IHBsYXlCb3R0b20gPSBoZWlnaHQgKiAwLjc2MjU7XG4gIGNvbnN0IHBsYXlUb3AgPSBwbGF5Qm90dG9tIC0gKE5PVEVfQ09VTlQgLSAxKSAqIHNlbWl0b25lU3RlcDtcbiAgY29uc3QgcGxheUhlaWdodCA9IHBsYXlCb3R0b20gLSBwbGF5VG9wO1xuXG4gIGNvbnN0IHJ1bGVyV2lkdGggPSB3aWR0aCA8IDQ4MCA/IDQ4IDogNTg7XG4gIGNvbnN0IGJpcmRYID0gd2lkdGggKiAwLjI1NjtcblxuICBjb25zdCBiaXJkSGl0UmFkaXVzID0gc2VtaXRvbmVTdGVwICogMC4zO1xuICBjb25zdCBiaXJkVmlzdWFsU2NhbGUgPSBNYXRoLm1heCgwLjYsIE1hdGgubWluKDEuNSwgc2VtaXRvbmVTdGVwIC8gNDMuMSkpO1xuICBjb25zdCBwaXBlV2lkdGggPSBzZW1pdG9uZVN0ZXAgKiAwLjc2NjtcblxuICByZXR1cm4ge1xuICAgIHdpZHRoLFxuICAgIGhlaWdodCxcbiAgICBwbGF5VG9wLFxuICAgIHBsYXlCb3R0b20sXG4gICAgcGxheUhlaWdodCxcbiAgICBzZW1pdG9uZVN0ZXAsXG4gICAgYmlyZFgsXG4gICAgYmlyZEhpdFJhZGl1cyxcbiAgICBiaXJkVmlzdWFsU2NhbGUsXG4gICAgcGlwZVdpZHRoLFxuICAgIHJ1bGVyV2lkdGgsXG4gICAgY29tcGFjdCxcbiAgfTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIHNlbWl0b25lVG9ZKHNlbWl0b25lOiBudW1iZXIsIGxheW91dDogTGF5b3V0TWV0cmljcyk6IG51bWJlciB7XG4gIGNvbnN0IGNsYW1wZWQgPSBNYXRoLm1heCgtMC4zNSwgTWF0aC5taW4oTk9URV9DT1VOVCAtIDEgKyAwLjM1LCBzZW1pdG9uZSkpO1xuICByZXR1cm4gbGF5b3V0LnBsYXlCb3R0b20gLSBjbGFtcGVkICogbGF5b3V0LnNlbWl0b25lU3RlcDtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIHlUb1NlbWl0b25lKHk6IG51bWJlciwgbGF5b3V0OiBMYXlvdXRNZXRyaWNzKTogbnVtYmVyIHtcbiAgY29uc3QgcmF3ID0gKGxheW91dC5wbGF5Qm90dG9tIC0geSkgLyBsYXlvdXQuc2VtaXRvbmVTdGVwO1xuICByZXR1cm4gTWF0aC5tYXgoMCwgTWF0aC5taW4oTk9URV9DT1VOVCAtIDEsIHJhdykpO1xufVxuXG5leHBvcnQgY2xhc3MgR2FtZVJlbmRlcmVyIHtcbiAgcHJpdmF0ZSBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRDtcblxuICBjb25zdHJ1Y3RvcihjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCkge1xuICAgIHRoaXMuY3R4ID0gY3R4O1xuICB9XG5cbiAgcHVibGljIHJlbmRlcihzdGF0ZTogUmVuZGVyQ29udGV4dFN0YXRlKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgY29uc3QgeyBsYXlvdXQsIHNjcmVlbiB9ID0gc3RhdGU7XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIHRoaXMuZHJhd1NreShzdGF0ZSk7XG4gICAgdGhpcy5kcmF3Q2xvdWRzKHN0YXRlLmNsb3VkcywgbGF5b3V0KTtcblxuICAgIGlmIChzdGF0ZS5zaG93Tm90ZVJhaWwgJiYgKHNjcmVlbiA9PT0gJ2NvdW50ZG93bicgfHwgc2NyZWVuID09PSAncGxheWluZycgfHwgc2NyZWVuID09PSAnZ2FtZW92ZXInKSkge1xuICAgICAgdGhpcy5kcmF3UGl0Y2hSdWxlcihzdGF0ZSk7XG4gICAgfVxuXG4gICAgaWYgKHNjcmVlbiA9PT0gJ3BsYXlpbmcnIHx8IHNjcmVlbiA9PT0gJ2dhbWVvdmVyJykge1xuICAgICAgdGhpcy5kcmF3UGlwZXMoc3RhdGUpO1xuICAgIH1cblxuICAgIHRoaXMuZHJhd0NhcmRpbmFsKHN0YXRlKTtcblxuICAgIGlmIChzdGF0ZS5zaG93Tm90ZVJhaWwgJiYgKHNjcmVlbiA9PT0gJ2NvdW50ZG93bicgfHwgc2NyZWVuID09PSAncGxheWluZycpKSB7XG4gICAgICB0aGlzLmRyYXdCaXJkTm90ZUJhZGdlKHN0YXRlKTtcbiAgICB9XG5cbiAgICBpZiAoc2NyZWVuID09PSAnY291bnRkb3duJykge1xuICAgICAgdGhpcy5kcmF3Q291bnRkb3duKHN0YXRlKTtcbiAgICB9XG5cbiAgICBpZiAoc2NyZWVuID09PSAnY291bnRkb3duJyB8fCBzY3JlZW4gPT09ICdwbGF5aW5nJykge1xuICAgICAgdGhpcy5kcmF3U2NvcmVDb3VudGVyKHN0YXRlKTtcbiAgICB9XG5cbiAgICBpZiAoc2NyZWVuID09PSAncGxheWluZycpIHtcbiAgICAgIHRoaXMuZHJhd0xldmVsQmFubmVyKHN0YXRlKTtcbiAgICB9XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBza3lHcmFkaWVudCh0b3A6IHN0cmluZywgYm90dG9tOiBzdHJpbmcsIGhlaWdodDogbnVtYmVyKTogQ2FudmFzR3JhZGllbnQge1xuICAgIGNvbnN0IGdyYWQgPSB0aGlzLmN0eC5jcmVhdGVMaW5lYXJHcmFkaWVudCgwLCAwLCAwLCBoZWlnaHQpO1xuICAgIGdyYWQuYWRkQ29sb3JTdG9wKDAsIHRvcCk7XG4gICAgZ3JhZC5hZGRDb2xvclN0b3AoMSwgYm90dG9tKTtcbiAgICByZXR1cm4gZ3JhZDtcbiAgfVxuXG4gIC8qKiBMZXZlbCBza3kgZ3JhZGllbnQ7IG9uIGEgbGV2ZWwgY2hhbmdlIHRoZSBuZXcgc2t5IHdpcGVzIGluIGZyb20gdGhlIHJpZ2h0IHdpdGggYSBzb2Z0IGJyaWdodCBlZGdlLiAqL1xuICBwcml2YXRlIGRyYXdTa3koc3RhdGU6IFJlbmRlckNvbnRleHRTdGF0ZSk6IHZvaWQge1xuICAgIGNvbnN0IHsgY3R4IH0gPSB0aGlzO1xuICAgIGNvbnN0IHsgbGF5b3V0LCBsZXZlbEluZGV4LCBwcmV2TGV2ZWxJbmRleCwgbGV2ZWxBZ2UgfSA9IHN0YXRlO1xuICAgIGNvbnN0IGN1ciA9IExFVkVMU1tsZXZlbEluZGV4XTtcbiAgICBjb25zdCBwcmV2ID0gTEVWRUxTW3ByZXZMZXZlbEluZGV4XTtcblxuICAgIGNvbnN0IHAgPSBNYXRoLm1heCgwLCBNYXRoLm1pbigxLCBsZXZlbEFnZSAvIFNLWV9XSVBFX1NFQ09ORFMpKTtcbiAgICBpZiAocCA+PSAxIHx8IGxldmVsSW5kZXggPT09IHByZXZMZXZlbEluZGV4KSB7XG4gICAgICBjdHguZmlsbFN0eWxlID0gdGhpcy5za3lHcmFkaWVudChjdXIuc2t5VG9wLCBjdXIuc2t5Qm90dG9tLCBsYXlvdXQuaGVpZ2h0KTtcbiAgICAgIGN0eC5maWxsUmVjdCgwLCAwLCBsYXlvdXQud2lkdGgsIGxheW91dC5oZWlnaHQpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGN0eC5maWxsU3R5bGUgPSB0aGlzLnNreUdyYWRpZW50KHByZXYuc2t5VG9wLCBwcmV2LnNreUJvdHRvbSwgbGF5b3V0LmhlaWdodCk7XG4gICAgY3R4LmZpbGxSZWN0KDAsIDAsIGxheW91dC53aWR0aCwgbGF5b3V0LmhlaWdodCk7XG5cbiAgICBjb25zdCBlZGdlWCA9IGxheW91dC53aWR0aCAqICgxIC0gcCk7XG4gICAgY3R4LmZpbGxTdHlsZSA9IHRoaXMuc2t5R3JhZGllbnQoY3VyLnNreVRvcCwgY3VyLnNreUJvdHRvbSwgbGF5b3V0LmhlaWdodCk7XG4gICAgY3R4LmZpbGxSZWN0KGVkZ2VYLCAwLCBsYXlvdXQud2lkdGggLSBlZGdlWCwgbGF5b3V0LmhlaWdodCk7XG5cbiAgICBjb25zdCBiYW5kID0gY3R4LmNyZWF0ZUxpbmVhckdyYWRpZW50KGVkZ2VYIC0gNTAsIDAsIGVkZ2VYICsgMTQsIDApO1xuICAgIGJhbmQuYWRkQ29sb3JTdG9wKDAsICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDApJyk7XG4gICAgYmFuZC5hZGRDb2xvclN0b3AoMC43LCAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjUpJyk7XG4gICAgYmFuZC5hZGRDb2xvclN0b3AoMSwgJ3JnYmEoMjU1LCAyNTUsIDI1NSwgMCknKTtcbiAgICBjdHguZmlsbFN0eWxlID0gYmFuZDtcbiAgICBjdHguZmlsbFJlY3QoZWRnZVggLSA1MCwgMCwgNjQsIGxheW91dC5oZWlnaHQpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3Q2xvdWRzKGNsb3VkczogQ2xvdWRbXSwgbGF5b3V0OiBMYXlvdXRNZXRyaWNzKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgZm9yIChjb25zdCBjbG91ZCBvZiBjbG91ZHMpIHtcbiAgICAgIGN0eC5zYXZlKCk7XG4gICAgICBjdHgudHJhbnNsYXRlKGNsb3VkLngsIGNsb3VkLnlGcmFjICogbGF5b3V0LmhlaWdodCk7XG4gICAgICBjdHguc2NhbGUoY2xvdWQuc2NhbGUsIGNsb3VkLnNjYWxlKTtcbiAgICAgIGN0eC5nbG9iYWxBbHBoYSA9IGNsb3VkLm9wYWNpdHk7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJyNGRkZGRkYnO1xuICAgICAgdGhpcy50cmFjZUNsb3VkUGF0aChjdHgsIGNsb3VkLnZhcmlhbnQsIDAsIDApO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIGN0eC5yZXN0b3JlKCk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSB0cmFjZUNsb3VkUGF0aChcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICB2YXJpYW50OiBudW1iZXIsXG4gICAgb3g6IG51bWJlcixcbiAgICBveTogbnVtYmVyLFxuICApOiB2b2lkIHtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgaWYgKHZhcmlhbnQgJSAyID09PSAwKSB7XG4gICAgICBjdHguYXJjKC0zNCArIG94LCA4ICsgb3ksIDIyLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguYXJjKC0xMCArIG94LCAtNiArIG95LCAyOCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmFyYygyMCArIG94LCAtMiArIG95LCAyNCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmFyYyg0MiArIG94LCAxMCArIG95LCAxOCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LnJlY3QoLTM2ICsgb3gsIDQgKyBveSwgNzgsIDI0KTtcbiAgICB9IGVsc2Uge1xuICAgICAgY3R4LmFyYygtMjggKyBveCwgMTAgKyBveSwgMTksIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5hcmMoLTIgKyBveCwgLTQgKyBveSwgMjUsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5hcmMoMjQgKyBveCwgNiArIG95LCAyMCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LnJlY3QoLTI4ICsgb3gsIDYgKyBveSwgNTQsIDIxKTtcbiAgICB9XG4gICAgY3R4LmNsb3NlUGF0aCgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3UGl0Y2hSdWxlcihzdGF0ZTogUmVuZGVyQ29udGV4dFN0YXRlKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgY29uc3QgeyBsYXlvdXQsIG9jdGF2ZSwgdGFyZ2V0UGlwZSwgYmlyZCB9ID0gc3RhdGU7XG4gICAgY29uc3QgYWN0aXZlVGFyZ2V0U2VtaSA9IHRhcmdldFBpcGUgPyB0YXJnZXRQaXBlLnRhcmdldFNlbWl0b25lIDogMDtcbiAgICBjb25zdCBiaXJkTmVhcmVzdFNlbWkgPSBNYXRoLnJvdW5kKGJpcmQuc2VtaXRvbmUpO1xuXG4gICAgLy8gU3VidGxlIHRyYW5zbHVjZW50IGxlZnQgcmFpbFxuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuMjQpJztcbiAgICBjdHguZmlsbFJlY3QoMCwgbGF5b3V0LnBsYXlUb3AgLSAxMCwgbGF5b3V0LnJ1bGVyV2lkdGgsIGxheW91dC5wbGF5SGVpZ2h0ICsgMjApO1xuXG4gICAgLy8gSGlnaGxpZ2h0IGhvcml6b250YWwgdGFyZ2V0IGd1aWRlIGxpbmUgYWNyb3NzIHBsYXlmaWVsZFxuICAgIGlmICh0YXJnZXRQaXBlICYmIHN0YXRlLnNjcmVlbiA9PT0gJ3BsYXlpbmcnKSB7XG4gICAgICBjb25zdCB0YXJnZXRZID0gc2VtaXRvbmVUb1koYWN0aXZlVGFyZ2V0U2VtaSwgbGF5b3V0KTtcbiAgICAgIGN0eC5zYXZlKCk7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgwLCAxNDksIDE4MiwgMC4yMiknO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IDI7XG4gICAgICBjdHguc2V0TGluZURhc2goWzcsIDddKTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5tb3ZlVG8obGF5b3V0LnJ1bGVyV2lkdGgsIHRhcmdldFkpO1xuICAgICAgY3R4LmxpbmVUbyh0YXJnZXRQaXBlLngsIHRhcmdldFkpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgY3R4LnJlc3RvcmUoKTtcbiAgICB9XG5cbiAgICBjb25zdCBmb250U2l6ZSA9IGxheW91dC5jb21wYWN0ID8gMTAgOiAxMTtcbiAgICBjdHguZm9udCA9IGA3MDAgJHtmb250U2l6ZX1weCBcIlZhcmVsYSBSb3VuZFwiLCBzYW5zLXNlcmlmYDtcbiAgICBjdHgudGV4dEFsaWduID0gJ3JpZ2h0JztcbiAgICBjdHgudGV4dEJhc2VsaW5lID0gJ21pZGRsZSc7XG5cbiAgICBmb3IgKGxldCBzID0gMDsgcyA8IE5PVEVfQ09VTlQ7IHMrKykge1xuICAgICAgY29uc3QgeSA9IHNlbWl0b25lVG9ZKHMsIGxheW91dCk7XG4gICAgICBjb25zdCBtaWRpID0gb2N0YXZlLnJvb3RNaWRpICsgcztcbiAgICAgIGNvbnN0IG5hdHVyYWwgPSBpc05hdHVyYWxOb3RlKG1pZGkpO1xuICAgICAgY29uc3QgaXNUYXJnZXQgPSB0YXJnZXRQaXBlICE9PSBudWxsICYmIHMgPT09IGFjdGl2ZVRhcmdldFNlbWkgJiYgc3RhdGUuc2NyZWVuID09PSAncGxheWluZyc7XG4gICAgICBjb25zdCBpc0NvdW50ZG93blJlZiA9IHN0YXRlLnNjcmVlbiA9PT0gJ2NvdW50ZG93bicgJiYgcyA9PT0gMDtcbiAgICAgIGNvbnN0IGlzQ3VycmVudCA9IHMgPT09IGJpcmROZWFyZXN0U2VtaSAmJiBiaXJkLnNpbmdpbmc7XG5cbiAgICAgIC8vIFN1YnRsZSBmYWludCBndWlkZSBsaW5lIGZvciBuYXR1cmFsIG5vdGVzXG4gICAgICBpZiAobmF0dXJhbCB8fCBpc1RhcmdldCB8fCBpc0NvdW50ZG93blJlZikge1xuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPVxuICAgICAgICAgIGlzVGFyZ2V0IHx8IGlzQ291bnRkb3duUmVmXG4gICAgICAgICAgICA/ICdyZ2JhKDAsIDE0OSwgMTgyLCAwLjM1KSdcbiAgICAgICAgICAgIDogJ3JnYmEoMjU1LCAyNTUsIDI1NSwgMC4zNSknO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gaXNUYXJnZXQgfHwgaXNDb3VudGRvd25SZWYgPyAxLjUgOiAxO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8obGF5b3V0LnJ1bGVyV2lkdGggLSA2LCB5KTtcbiAgICAgICAgY3R4LmxpbmVUbyhsYXlvdXQucnVsZXJXaWR0aCwgeSk7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDE1LCA3NiwgMTE3LCAwLjIyKSc7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSAxO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8obGF5b3V0LnJ1bGVyV2lkdGggLSA0LCB5KTtcbiAgICAgICAgY3R4LmxpbmVUbyhsYXlvdXQucnVsZXJXaWR0aCwgeSk7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIH1cblxuICAgICAgLy8gU2hvdyBsYWJlbCBmb3IgbmF0dXJhbCBub3Rlcywgb3Igd2hlbmV2ZXIgaXQncyB0aGUgdGFyZ2V0L2N1cnJlbnQgc2hhcnAgbm90ZVxuICAgICAgY29uc3Qgc2hvd0xhYmVsID0gbmF0dXJhbCB8fCBpc1RhcmdldCB8fCBpc0N1cnJlbnQgfHwgaXNDb3VudGRvd25SZWY7XG4gICAgICBpZiAoc2hvd0xhYmVsKSB7XG4gICAgICAgIGNvbnN0IGxhYmVsID0gbWlkaVRvTm90ZU5hbWUobWlkaSk7XG4gICAgICAgIGlmIChpc1RhcmdldCB8fCBpc0NvdW50ZG93blJlZikge1xuICAgICAgICAgIGN0eC5maWxsU3R5bGUgPSAnIzAwNzc5OSc7XG4gICAgICAgICAgdGhpcy5yb3VuZFJlY3QoY3R4LCA0LCB5IC0gOSwgbGF5b3V0LnJ1bGVyV2lkdGggLSAxMCwgMTgsIDYpO1xuICAgICAgICAgIGN0eC5maWxsKCk7XG4gICAgICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjRkZGRkZGJztcbiAgICAgICAgICBjdHguZmlsbFRleHQobGFiZWwsIGxheW91dC5ydWxlcldpZHRoIC0gOSwgeSArIDAuNSk7XG4gICAgICAgIH0gZWxzZSBpZiAoaXNDdXJyZW50KSB7XG4gICAgICAgICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDIzOSwgMzUsIDYwLCAwLjkpJztcbiAgICAgICAgICBjdHguZmlsbFRleHQobGFiZWwsIGxheW91dC5ydWxlcldpZHRoIC0gOSwgeSArIDAuNSk7XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDEyLCA3NCwgMTEwLCAwLjcyKSc7XG4gICAgICAgICAgY3R4LmZpbGxUZXh0KGxhYmVsLCBsYXlvdXQucnVsZXJXaWR0aCAtIDksIHkgKyAwLjUpO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuXG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd1BpcGVzKHN0YXRlOiBSZW5kZXJDb250ZXh0U3RhdGUpOiB2b2lkIHtcbiAgICBjb25zdCB7IGN0eCB9ID0gdGhpcztcbiAgICBjb25zdCB7IHBpcGVzLCBsYXlvdXQsIG9jdGF2ZSwgdGltZSB9ID0gc3RhdGU7XG4gICAgY29uc3QgcmFkaXVzID0gTWF0aC5taW4oOSwgbGF5b3V0LnBpcGVXaWR0aCAvIDIpO1xuICAgIGNvbnN0IG92ZXJzaG9vdCA9IDQwO1xuXG4gICAgZm9yIChjb25zdCBwaXBlIG9mIHBpcGVzKSB7XG4gICAgICBjb25zdCBnYXBDZW50ZXJZID0gc2VtaXRvbmVUb1kocGlwZS50YXJnZXRTZW1pdG9uZSwgbGF5b3V0KTtcbiAgICAgIGNvbnN0IGdhcFRvcCA9IGdhcENlbnRlclkgLSBwaXBlLmdhcEhhbGY7XG4gICAgICBjb25zdCBnYXBCb3R0b20gPSBnYXBDZW50ZXJZICsgcGlwZS5nYXBIYWxmO1xuXG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgaWYgKHBpcGUuY2xlYXJlZCkge1xuICAgICAgICAvLyBCcmlnaHQgZ3JlZW4gd2l0aCBhIHNvZnQgZ2xvdyBvbmNlIHRoZSBwaXBlIGlzIGJlaGluZCB0aGUgYmlyZFxuICAgICAgICBjdHguZmlsbFN0eWxlID0gUElQRV9DTEVBUkVEX0NPTE9SO1xuICAgICAgICBjdHguc2hhZG93Q29sb3IgPSAncmdiYSg3NCwgMjIyLCAxMjgsIDAuOTUpJztcbiAgICAgICAgY3R4LnNoYWRvd0JsdXIgPSAxNjtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBQSVBFX0NPTE9SO1xuICAgICAgfVxuICAgICAgdGhpcy5yb3VuZFJlY3QoY3R4LCBwaXBlLngsIC1vdmVyc2hvb3QsIHBpcGUud2lkdGgsIGdhcFRvcCArIG92ZXJzaG9vdCwgcmFkaXVzKTtcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgICB0aGlzLnJvdW5kUmVjdChjdHgsIHBpcGUueCwgZ2FwQm90dG9tLCBwaXBlLndpZHRoLCBsYXlvdXQuaGVpZ2h0IC0gZ2FwQm90dG9tICsgb3ZlcnNob290LCByYWRpdXMpO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIGN0eC5yZXN0b3JlKCk7XG5cbiAgICAgIC8vIFRhcmdldCBub3RlIGxldHRlciBjZW50ZXJlZCBpbiB0aGUgb3BlbmluZ1xuICAgICAgY29uc3Qgbm90ZU5hbWUgPSBtaWRpVG9QaXRjaENsYXNzKG9jdGF2ZS5yb290TWlkaSArIHBpcGUudGFyZ2V0U2VtaXRvbmUpO1xuICAgICAgY3R4LnNhdmUoKTtcbiAgICAgIGN0eC5mb250ID0gYDcwMCAke01hdGgucm91bmQobGF5b3V0LnNlbWl0b25lU3RlcCAqIDAuNTIpfXB4ICR7VUlfRk9OVH1gO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjMTExMTExJztcbiAgICAgIGN0eC50ZXh0QWxpZ24gPSAnY2VudGVyJztcbiAgICAgIGN0eC50ZXh0QmFzZWxpbmUgPSAnbWlkZGxlJztcbiAgICAgIGN0eC5maWxsVGV4dChub3RlTmFtZSwgcGlwZS54ICsgcGlwZS53aWR0aCAvIDIsIGdhcENlbnRlclkgKyAxKTtcbiAgICAgIGN0eC5yZXN0b3JlKCk7XG4gICAgfVxuICAgIHZvaWQgdGltZTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd0NhcmRpbmFsKHN0YXRlOiBSZW5kZXJDb250ZXh0U3RhdGUpOiB2b2lkIHtcbiAgICBjb25zdCB7IGN0eCB9ID0gdGhpcztcbiAgICBjb25zdCB7IGJpcmQsIGxheW91dCB9ID0gc3RhdGU7XG4gICAgY29uc3Qgc2NhbGUgPSBsYXlvdXQuYmlyZFZpc3VhbFNjYWxlO1xuXG4gICAgY3R4LnNhdmUoKTtcbiAgICBjdHgudHJhbnNsYXRlKGJpcmQueCwgYmlyZC55KTtcbiAgICBjdHgucm90YXRlKGJpcmQudGlsdCk7XG4gICAgY3R4LnNjYWxlKHNjYWxlLCBzY2FsZSk7XG4gICAgY3R4LmxpbmVKb2luID0gJ3JvdW5kJztcbiAgICBjdHgubGluZUNhcCA9ICdyb3VuZCc7XG5cbiAgICBjb25zdCBCT0RZID0gJyNGRjQ2NTAnO1xuICAgIGNvbnN0IE9VVExJTkUgPSAnIzExMTExMSc7XG5cbiAgICAvLyBGaXNoLXN0eWxlIHRhaWwgb24gdGhlIGxlZnRcbiAgICBjdHguZmlsbFN0eWxlID0gQk9EWTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBPVVRMSU5FO1xuICAgIGN0eC5saW5lV2lkdGggPSAxLjg7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oLTE4LCAtNSk7XG4gICAgY3R4LmxpbmVUbygtMzEsIC0xMSk7XG4gICAgY3R4LnF1YWRyYXRpY0N1cnZlVG8oLTM1LCAtOSwgLTMyLCAtNSk7XG4gICAgY3R4LmxpbmVUbygtMjgsIDApO1xuICAgIGN0eC5saW5lVG8oLTMyLCA1KTtcbiAgICBjdHgucXVhZHJhdGljQ3VydmVUbygtMzUsIDksIC0zMSwgMTEpO1xuICAgIGN0eC5saW5lVG8oLTE4LCA2KTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAvLyBSb3VuZGVkLXNxdWFyZSBib2R5XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oLTEyLCAtMjEpO1xuICAgIGN0eC5saW5lVG8oMTIsIC0yMSk7XG4gICAgY3R4LnF1YWRyYXRpY0N1cnZlVG8oMjIsIC0yMSwgMjIsIC0xMSk7XG4gICAgY3R4LmxpbmVUbygyMiwgMTEpO1xuICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKDIyLCAyMSwgMTIsIDIxKTtcbiAgICBjdHgubGluZVRvKC0xMiwgMjEpO1xuICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKC0yMiwgMjEsIC0yMiwgMTEpO1xuICAgIGN0eC5saW5lVG8oLTIyLCAtMTEpO1xuICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKC0yMiwgLTIxLCAtMTIsIC0yMSk7XG4gICAgY3R4LmNsb3NlUGF0aCgpO1xuICAgIGN0eC5maWxsKCk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgLy8gQmVha1xuICAgIGN0eC5maWxsU3R5bGUgPSAnI0YyQzIwMCc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDEuMjtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4Lm1vdmVUbygyMiwgLTgpO1xuICAgIGN0eC5saW5lVG8oMzAsIC00KTtcbiAgICBjdHgubGluZVRvKDIyLCAwKTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAvLyBFeWVcbiAgICBjdHguZmlsbFN0eWxlID0gT1VUTElORTtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4LmFyYygxMi41LCAtNy41LCAzLjIsIDAsIE1hdGguUEkgKiAyKTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgLy8gV2luZyAoc2xvdyBnZW50bGUgZmxhcClcbiAgICBjb25zdCBmbGFwID0gTWF0aC5zaW4oYmlyZC53aW5nUGhhc2UpICogMC4xMjtcbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC50cmFuc2xhdGUoLTgsIC02KTtcbiAgICBjdHgucm90YXRlKDAuOSArIGZsYXApO1xuICAgIGN0eC5maWxsU3R5bGUgPSAnI0M4MzIzQSc7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gT1VUTElORTtcbiAgICBjdHgubGluZVdpZHRoID0gMS42O1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguZWxsaXBzZSgwLCAwLCAxMywgNy41LCAwLCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlKCk7XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdCaXJkTm90ZUJhZGdlKHN0YXRlOiBSZW5kZXJDb250ZXh0U3RhdGUpOiB2b2lkIHtcbiAgICBjb25zdCB7IGN0eCB9ID0gdGhpcztcbiAgICBjb25zdCB7IGJpcmQsIGN1cnJlbnROb3RlLCB0YXJnZXRQaXBlLCBsYXlvdXQgfSA9IHN0YXRlO1xuICAgIGlmICghY3VycmVudE5vdGUpIHJldHVybjtcblxuICAgIGNvbnN0IGlzTWF0Y2hlZCA9XG4gICAgICB0YXJnZXRQaXBlICE9PSBudWxsICYmIE1hdGguYWJzKGJpcmQuc2VtaXRvbmUgLSB0YXJnZXRQaXBlLnRhcmdldFNlbWl0b25lKSA8PSAwLjQ4O1xuXG4gICAgY29uc3QgYmFkZ2VYID0gYmlyZC54O1xuICAgIGNvbnN0IGJhZGdlWSA9IE1hdGgubWF4KGxheW91dC5wbGF5VG9wIC0gNCwgYmlyZC55IC0gMzAgKiBsYXlvdXQuYmlyZFZpc3VhbFNjYWxlIC0gMTApO1xuXG4gICAgY3R4LnNhdmUoKTtcbiAgICBjb25zdCBmb250U2l6ZSA9IGxheW91dC5jb21wYWN0ID8gMTIgOiAxMztcbiAgICBjdHguZm9udCA9IGA3MDAgJHtmb250U2l6ZX1weCBcIlZhcmVsYSBSb3VuZFwiLCBzYW5zLXNlcmlmYDtcbiAgICBjb25zdCB0ZXh0VyA9IGN0eC5tZWFzdXJlVGV4dChjdXJyZW50Tm90ZSkud2lkdGg7XG4gICAgY29uc3QgcGlsbFcgPSBNYXRoLm1heCgzNiwgdGV4dFcgKyAxNCk7XG4gICAgY29uc3QgcGlsbEggPSAyMTtcblxuICAgIGN0eC5maWxsU3R5bGUgPSBpc01hdGNoZWQgPyAnIzE2QTM0QScgOiAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjkyKSc7XG4gICAgdGhpcy5yb3VuZFJlY3QoY3R4LCBiYWRnZVggLSBwaWxsVyAvIDIsIGJhZGdlWSAtIHBpbGxIIC8gMiwgcGlsbFcsIHBpbGxILCAxMC41KTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgY3R4LnN0cm9rZVN0eWxlID0gaXNNYXRjaGVkID8gJyMxNDUzMkQnIDogJyMwMzY5QTEnO1xuICAgIGN0eC5saW5lV2lkdGggPSAxLjg7XG4gICAgdGhpcy5yb3VuZFJlY3QoY3R4LCBiYWRnZVggLSBwaWxsVyAvIDIsIGJhZGdlWSAtIHBpbGxIIC8gMiwgcGlsbFcsIHBpbGxILCAxMC41KTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICBjdHguZmlsbFN0eWxlID0gaXNNYXRjaGVkID8gJyNGRkZGRkYnIDogJyMwQzRBNkUnO1xuICAgIGN0eC50ZXh0QWxpZ24gPSAnY2VudGVyJztcbiAgICBjdHgudGV4dEJhc2VsaW5lID0gJ21pZGRsZSc7XG4gICAgY3R4LmZpbGxUZXh0KGN1cnJlbnROb3RlLCBiYWRnZVgsIGJhZGdlWSArIDAuNSk7XG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd0NvdW50ZG93bihzdGF0ZTogUmVuZGVyQ29udGV4dFN0YXRlKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgY29uc3QgeyBsYXlvdXQsIGNvdW50ZG93blZhbHVlLCBvY3RhdmUgfSA9IHN0YXRlO1xuICAgIGlmIChjb3VudGRvd25WYWx1ZSA8PSAwKSByZXR1cm47XG5cbiAgICBjb25zdCBjeCA9IGxheW91dC53aWR0aCAvIDI7XG4gICAgY29uc3QgY3kgPSBsYXlvdXQuaGVpZ2h0ICogMC4zMDU7XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5mb250ID0gYDkwMCAke01hdGgucm91bmQobGF5b3V0LmhlaWdodCAqIDAuMTI1KX1weCAke1VJX0ZPTlR9YDtcbiAgICBjdHguZmlsbFN0eWxlID0gJyMwMDAwMDAnO1xuICAgIGN0eC50ZXh0QWxpZ24gPSAnY2VudGVyJztcbiAgICBjdHgudGV4dEJhc2VsaW5lID0gJ21pZGRsZSc7XG4gICAgY3R4LmZpbGxUZXh0KFN0cmluZyhjb3VudGRvd25WYWx1ZSksIGN4LCBjeSk7XG5cbiAgICAvLyBcIlJlZmVyZW5jZSBub3RlOiBDXCIgd2l0aCBhIHNtYWxsIHNwZWFrZXIgaWNvblxuICAgIGNvbnN0IGxhYmVsID0gYFJlZmVyZW5jZSBub3RlOiAke21pZGlUb1BpdGNoQ2xhc3Mob2N0YXZlLnJvb3RNaWRpKX1gO1xuICAgIGNvbnN0IGZzID0gTWF0aC5yb3VuZChsYXlvdXQuaGVpZ2h0ICogMC4wMTU2KTtcbiAgICBjdHguZm9udCA9IGA2MDAgJHtmc31weCAke1VJX0ZPTlR9YDtcbiAgICBjdHguZmlsbFN0eWxlID0gJyM2QjcyODAnO1xuICAgIGNvbnN0IGx5ID0gbGF5b3V0LmhlaWdodCAqIDAuNDA2O1xuICAgIGNvbnN0IHRleHRXID0gY3R4Lm1lYXN1cmVUZXh0KGxhYmVsKS53aWR0aDtcbiAgICBjb25zdCBpY29uVyA9IGZzICogMS4yO1xuICAgIGNvbnN0IHN0YXJ0WCA9IGN4IC0gKHRleHRXICsgaWNvblcgKyA2KSAvIDI7XG4gICAgY3R4LnRleHRBbGlnbiA9ICdsZWZ0JztcbiAgICBjdHguZmlsbFRleHQobGFiZWwsIHN0YXJ0WCwgbHkpO1xuXG4gICAgY29uc3QgaXggPSBzdGFydFggKyB0ZXh0VyArIDY7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oaXgsIGx5IC0gZnMgKiAwLjIyKTtcbiAgICBjdHgubGluZVRvKGl4ICsgZnMgKiAwLjMsIGx5IC0gZnMgKiAwLjIyKTtcbiAgICBjdHgubGluZVRvKGl4ICsgZnMgKiAwLjYyLCBseSAtIGZzICogMC41KTtcbiAgICBjdHgubGluZVRvKGl4ICsgZnMgKiAwLjYyLCBseSArIGZzICogMC41KTtcbiAgICBjdHgubGluZVRvKGl4ICsgZnMgKiAwLjMsIGx5ICsgZnMgKiAwLjIyKTtcbiAgICBjdHgubGluZVRvKGl4LCBseSArIGZzICogMC4yMik7XG4gICAgY3R4LmNsb3NlUGF0aCgpO1xuICAgIGN0eC5maWxsKCk7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gJyM2QjcyODAnO1xuICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjIsIGZzICogMC4xKTtcbiAgICBjdHgubGluZUNhcCA9ICdyb3VuZCc7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5hcmMoaXggKyBmcyAqIDAuNjIsIGx5LCBmcyAqIDAuMzYsIC0wLjksIDAuOSk7XG4gICAgY3R4LnN0cm9rZSgpO1xuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdTY29yZUNvdW50ZXIoc3RhdGU6IFJlbmRlckNvbnRleHRTdGF0ZSk6IHZvaWQge1xuICAgIGNvbnN0IHsgY3R4IH0gPSB0aGlzO1xuICAgIGNvbnN0IHsgbGF5b3V0LCBzY29yZSwgc2NvcmVBZ2UgfSA9IHN0YXRlO1xuXG4gICAgY29uc3Qgc2l6ZSA9IGxheW91dC5jb21wYWN0ID8gNTYgOiA2NDtcbiAgICBjb25zdCBwYXVzZVNpemUgPSBsYXlvdXQuY29tcGFjdCA/IDQyIDogNDg7XG4gICAgY29uc3QgcmlnaHRNYXJnaW4gPSAobGF5b3V0LmNvbXBhY3QgPyAxNCA6IDIwKSArIHBhdXNlU2l6ZSArIDEwO1xuICAgIGNvbnN0IHggPSBsYXlvdXQud2lkdGggLSByaWdodE1hcmdpbiAtIHNpemU7XG4gICAgY29uc3QgeSA9IGxheW91dC5jb21wYWN0ID8gMTIgOiAxNjtcblxuICAgIC8vIFRlYWwgdGludCB0aGF0IGZhZGVzIG91dCByaWdodCBhZnRlciBhIHBvaW50XG4gICAgY29uc3QgZmxhc2ggPSBNYXRoLm1heCgwLCAxIC0gc2NvcmVBZ2UgLyAwLjcpO1xuXG4gICAgY3R4LnNhdmUoKTtcbiAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjA1LCAyMjAsIDIzNSwgMC41NSknO1xuICAgIHRoaXMucm91bmRSZWN0KGN0eCwgeCwgeSwgc2l6ZSwgc2l6ZSwgMTQpO1xuICAgIGN0eC5maWxsKCk7XG4gICAgaWYgKGZsYXNoID4gMCkge1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IGByZ2JhKDkwLCAxOTAsIDIwMCwgJHsoMC41NSAqIGZsYXNoKS50b0ZpeGVkKDMpfSlgO1xuICAgICAgdGhpcy5yb3VuZFJlY3QoY3R4LCB4LCB5LCBzaXplLCBzaXplLCAxNCk7XG4gICAgICBjdHguZmlsbCgpO1xuICAgIH1cblxuICAgIGN0eC50ZXh0QWxpZ24gPSAnY2VudGVyJztcbiAgICBjdHgudGV4dEJhc2VsaW5lID0gJ21pZGRsZSc7XG4gICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDkwLCAxMTAsIDEzMCwgMC45KSc7XG4gICAgY3R4LmZvbnQgPSBgNTAwICR7bGF5b3V0LmNvbXBhY3QgPyAxMSA6IDEyfXB4ICR7VUlfRk9OVH1gO1xuICAgIGN0eC5maWxsVGV4dCgnU2NvcmUnLCB4ICsgc2l6ZSAvIDIsIHkgKyBzaXplICogMC4yNyk7XG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjMTExMTExJztcbiAgICBjdHguZm9udCA9IGA4MDAgJHtsYXlvdXQuY29tcGFjdCA/IDI0IDogMjh9cHggJHtVSV9GT05UfWA7XG4gICAgY3R4LmZpbGxUZXh0KFN0cmluZyhzY29yZSksIHggKyBzaXplIC8gMiwgeSArIHNpemUgKiAwLjY1KTtcbiAgICBjdHgucmVzdG9yZSgpO1xuXG4gICAgaWYgKHN0YXRlLm1pY0xldmVsICE9PSBudWxsKSB7XG4gICAgICB0aGlzLmRyYXdNaWNMZXZlbEJhcih4IC0gMTAsIHksIHNpemUsIHN0YXRlLm1pY0xldmVsKTtcbiAgICB9XG4gIH1cblxuICAvKiogXCJMZXZlbCBOXCIgcGlsbCBzaG93biBicmllZmx5IGFmdGVyIGVhY2ggbGV2ZWwgY2hhbmdlLiAqL1xuICBwcml2YXRlIGRyYXdMZXZlbEJhbm5lcihzdGF0ZTogUmVuZGVyQ29udGV4dFN0YXRlKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgY29uc3QgeyBsYXlvdXQsIGxldmVsQWdlLCBsZXZlbEluZGV4IH0gPSBzdGF0ZTtcbiAgICBpZiAobGV2ZWxJbmRleCA9PT0gMCB8fCBsZXZlbEFnZSA8IDAgfHwgbGV2ZWxBZ2UgPiBMRVZFTF9CQU5ORVJfU0VDT05EUykgcmV0dXJuO1xuXG4gICAgY29uc3QgZmFkZSA9IE1hdGgubWluKDEsIGxldmVsQWdlIC8gMC4xNSwgKExFVkVMX0JBTk5FUl9TRUNPTkRTIC0gbGV2ZWxBZ2UpIC8gMC4yNSk7XG4gICAgY29uc3QgbGFiZWwgPSBgTGV2ZWwgJHtsZXZlbEluZGV4ICsgMX1gO1xuICAgIGNvbnN0IGZzID0gTWF0aC5yb3VuZChsYXlvdXQuaGVpZ2h0ICogMC4wMzEyKTtcblxuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4Lmdsb2JhbEFscGhhID0gTWF0aC5tYXgoMCwgZmFkZSk7XG4gICAgY3R4LmZvbnQgPSBgODAwICR7ZnN9cHggJHtVSV9GT05UfWA7XG4gICAgY29uc3QgdyA9IGN0eC5tZWFzdXJlVGV4dChsYWJlbCkud2lkdGggKyBmcyAqIDEuNjtcbiAgICBjb25zdCBoID0gZnMgKiAxLjk7XG4gICAgY29uc3QgeCA9IGxheW91dC53aWR0aCAvIDIgLSB3IC8gMjtcbiAgICBjb25zdCB5ID0gbGF5b3V0LmhlaWdodCAqIDAuMTA0IC0gaCAvIDI7XG4gICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDIwNSwgMjI4LCAyMzIsIDAuNzIpJztcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIHgsIHksIHcsIGgsIGggLyAyKTtcbiAgICBjdHguZmlsbCgpO1xuICAgIGN0eC5maWxsU3R5bGUgPSAnIzExMTExMSc7XG4gICAgY3R4LnRleHRBbGlnbiA9ICdjZW50ZXInO1xuICAgIGN0eC50ZXh0QmFzZWxpbmUgPSAnbWlkZGxlJztcbiAgICBjdHguZmlsbFRleHQobGFiZWwsIGxheW91dC53aWR0aCAvIDIsIHkgKyBoIC8gMiArIDEpO1xuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdNaWNMZXZlbEJhcihyaWdodFg6IG51bWJlciwgeTogbnVtYmVyLCBoOiBudW1iZXIsIGxldmVsOiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCB7IGN0eCB9ID0gdGhpcztcbiAgICBjb25zdCB3ID0gODtcbiAgICBjb25zdCB4ID0gcmlnaHRYIC0gdztcbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjkpJztcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIHgsIHksIHcsIGgsIDQpO1xuICAgIGN0eC5maWxsKCk7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gJyMwMzY5QTEnO1xuICAgIGN0eC5saW5lV2lkdGggPSAyO1xuICAgIHRoaXMucm91bmRSZWN0KGN0eCwgeCwgeSwgdywgaCwgNCk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgY29uc3QgZmlsbEggPSBNYXRoLm1heCgwLCBNYXRoLm1pbigxLCBsZXZlbCkpICogKGggLSA0KTtcbiAgICBpZiAoZmlsbEggPiAwLjUpIHtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBsZXZlbCA+IDAuOSA/ICcjRjU5RTBCJyA6ICcjMjJDNTVFJztcbiAgICAgIHRoaXMucm91bmRSZWN0KGN0eCwgeCArIDIsIHkgKyBoIC0gMiAtIGZpbGxILCB3IC0gNCwgZmlsbEgsIDIpO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9XG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgcm91bmRSZWN0KFxuICAgIGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELFxuICAgIHg6IG51bWJlcixcbiAgICB5OiBudW1iZXIsXG4gICAgdzogbnVtYmVyLFxuICAgIGg6IG51bWJlcixcbiAgICByOiBudW1iZXIsXG4gICk6IHZvaWQge1xuICAgIGNvbnN0IHJhZGl1cyA9IE1hdGgubWluKHIsIHcgLyAyLCBoIC8gMik7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oeCArIHJhZGl1cywgeSk7XG4gICAgY3R4LmFyY1RvKHggKyB3LCB5LCB4ICsgdywgeSArIGgsIHJhZGl1cyk7XG4gICAgY3R4LmFyY1RvKHggKyB3LCB5ICsgaCwgeCwgeSArIGgsIHJhZGl1cyk7XG4gICAgY3R4LmFyY1RvKHgsIHkgKyBoLCB4LCB5LCByYWRpdXMpO1xuICAgIGN0eC5hcmNUbyh4LCB5LCB4ICsgdywgeSwgcmFkaXVzKTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gIH1cbn1cbiIsICJpbXBvcnQgeyBsb2FkU3RhdGUsIHJlZ2lzdGVyQXV0b1NhdmUsIHNhdmVTdGF0ZSB9IGZyb20gJ0BwaWxsb3dmb3J0L3dlYi1raXQvcGxhdGZvcm0nO1xuaW1wb3J0IHsgUGl0Y2hEZXRlY3RvciB9IGZyb20gJy4vcGl0Y2hEZXRlY3Rvcic7XG5pbXBvcnQgeyBCSVJEX1NNT09USElOR19SQVRFLCBzbmFwVGFyZ2V0IH0gZnJvbSAnLi9iaXJkQ29udHJvbCc7XG5pbXBvcnQgeyBMRVZFTFMsIGxldmVsSW5kZXhGb3JTY29yZSwgTkFUVVJBTF9TRU1JVE9ORVMsIE5PVEVfQ09VTlQsIFBJUEVfSU5URVJWQUxfU0VDIH0gZnJvbSAnLi9sZXZlbHMnO1xuaW1wb3J0IHsgY29tcHV0ZUxheW91dCwgR2FtZVJlbmRlcmVyLCBMYXlvdXRNZXRyaWNzLCBzZW1pdG9uZVRvWSwgeVRvU2VtaXRvbmUgfSBmcm9tICcuL3JlbmRlcmVyJztcbmltcG9ydCB7IFNvdW5kTWFuYWdlciB9IGZyb20gJy4vc291bmQnO1xuaW1wb3J0IHtcbiAgQmlyZFN0YXRlLFxuICBDbG91ZCxcbiAgREVGQVVMVF9TQVZFRF9EQVRBLFxuICBHYW1lUHVibGljU3RhdGUsXG4gIEdhbWVTY3JlZW4sXG4gIGdldE9jdGF2ZUJ5SWQsXG4gIE1pY1N0YXR1cyxcbiAgbWlkaVRvTm90ZU5hbWUsXG4gIE9jdGF2ZVJhbmdlLFxuICBQaXBlLFxuICBTYXZlZERhdGEsXG59IGZyb20gJy4vdHlwZXMnO1xuXG5leHBvcnQgaW50ZXJmYWNlIEdhbWVVaUNhbGxiYWNrcyB7XG4gIG9uU3RhdGVDaGFuZ2Uoc3RhdGU6IEdhbWVQdWJsaWNTdGF0ZSk6IHZvaWQ7XG59XG5cbi8qKiBBIHBpcGUgY291bnRzIGFzIGNsZWFyZWQgd2hlbiBpdHMgcmlnaHQgZWRnZSBpcyB0aGlzIG1hbnkgc2VtaXRvbmUtc3RlcHMgbGVmdCBvZiB0aGUgYmlyZC4gKi9cbmNvbnN0IENMRUFSX0RJU1RBTkNFX1NURVBTID0gMC45NTtcblxuZXhwb3J0IGNsYXNzIFBpdGNoV2luZ0dhbWUge1xuICBwcml2YXRlIGNhbnZhczogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIHByaXZhdGUgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQ7XG4gIHByaXZhdGUgcmVuZGVyZXI6IEdhbWVSZW5kZXJlcjtcbiAgcHJpdmF0ZSBzb3VuZDogU291bmRNYW5hZ2VyO1xuICBwcml2YXRlIHBpdGNoRGV0ZWN0b3I6IFBpdGNoRGV0ZWN0b3I7XG4gIHByaXZhdGUgY2FsbGJhY2tzOiBHYW1lVWlDYWxsYmFja3M7XG5cbiAgcHJpdmF0ZSBsYXlvdXQ6IExheW91dE1ldHJpY3M7XG4gIHByaXZhdGUgc2NyZWVuOiBHYW1lU2NyZWVuID0gJ3RpdGxlJztcbiAgcHJpdmF0ZSBvY3RhdmU6IE9jdGF2ZVJhbmdlID0gZ2V0T2N0YXZlQnlJZChERUZBVUxUX1NBVkVEX0RBVEEuc2VsZWN0ZWRPY3RhdmVJZCk7XG4gIHByaXZhdGUgc2NvcmUgPSAwO1xuICBwcml2YXRlIGhpZ2hTY29yZSA9IDA7XG4gIHByaXZhdGUgc2hvd05vdGVSYWlsID0gREVGQVVMVF9TQVZFRF9EQVRBLnNob3dOb3RlUmFpbDtcbiAgcHJpdmF0ZSBjbGlja1RvRHJhZyA9IERFRkFVTFRfU0FWRURfREFUQS5jbGlja1RvRHJhZztcbiAgcHJpdmF0ZSBwYXVzZWQgPSBmYWxzZTtcbiAgcHJpdmF0ZSB0aW1lID0gMDtcblxuICBwcml2YXRlIGNvdW50ZG93blRpbWVyID0gMDtcbiAgcHJpdmF0ZSBsYXN0Q291bnRkb3duQmVhdCA9IDA7XG5cbiAgcHJpdmF0ZSBiaXJkOiBCaXJkU3RhdGU7XG4gIHByaXZhdGUgcGlwZXM6IFBpcGVbXSA9IFtdO1xuICBwcml2YXRlIGNsb3VkczogQ2xvdWRbXSA9IFtdO1xuICBwcml2YXRlIG5leHRQaXBlSWQgPSAxO1xuICBwcml2YXRlIGxhc3RQaXBlU2VtaXRvbmUgPSAtMTtcbiAgcHJpdmF0ZSBzcGF3blRpbWVyID0gMDtcbiAgcHJpdmF0ZSBsZXZlbEluZGV4ID0gMDtcbiAgcHJpdmF0ZSBwcmV2TGV2ZWxJbmRleCA9IDA7XG4gIHByaXZhdGUgbGV2ZWxDaGFuZ2VBdCA9IC05OTtcbiAgcHJpdmF0ZSBsYXN0U2NvcmVBdCA9IC05OTtcblxuICBwcml2YXRlIHJhZklkOiBudW1iZXIgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsYXN0RnJhbWVNcyA9IDA7XG4gIHByaXZhdGUgdW5zdWJzY3JpYmVBdXRvU2F2ZTogKCgpID0+IHZvaWQpIHwgbnVsbCA9IG51bGw7XG5cbiAgcHJpdmF0ZSBsYXN0TWljVm9pY2VUaW1lID0gLTEwO1xuICBwcml2YXRlIGN1cnJlbnROb3RlTGFiZWwgPSAnJztcbiAgcHJpdmF0ZSBwb2ludGVyRHJhZ2dpbmcgPSBmYWxzZTtcbiAgcHJpdmF0ZSBhY3RpdmVQb2ludGVySWQ6IG51bWJlciB8IG51bGwgPSBudWxsO1xuXG4gIGNvbnN0cnVjdG9yKGNhbnZhczogSFRNTENhbnZhc0VsZW1lbnQsIGNhbGxiYWNrczogR2FtZVVpQ2FsbGJhY2tzKSB7XG4gICAgdGhpcy5jYW52YXMgPSBjYW52YXM7XG4gICAgY29uc3QgY3R4ID0gY2FudmFzLmdldENvbnRleHQoJzJkJyk7XG4gICAgaWYgKCFjdHgpIHtcbiAgICAgIHRocm93IG5ldyBFcnJvcignQ291bGQgbm90IGluaXRpYWxpemUgMkQgY2FudmFzIGNvbnRleHQnKTtcbiAgICB9XG4gICAgdGhpcy5jdHggPSBjdHg7XG4gICAgdGhpcy5yZW5kZXJlciA9IG5ldyBHYW1lUmVuZGVyZXIoY3R4KTtcbiAgICB0aGlzLnNvdW5kID0gbmV3IFNvdW5kTWFuYWdlcigpO1xuICAgIHRoaXMucGl0Y2hEZXRlY3RvciA9IG5ldyBQaXRjaERldGVjdG9yKCk7XG4gICAgdGhpcy5jYWxsYmFja3MgPSBjYWxsYmFja3M7XG5cbiAgICB0aGlzLmxheW91dCA9IGNvbXB1dGVMYXlvdXQod2luZG93LmlubmVyV2lkdGggfHwgODAwLCB3aW5kb3cuaW5uZXJIZWlnaHQgfHwgNjAwKTtcbiAgICB0aGlzLmJpcmQgPSB0aGlzLmNyZWF0ZUluaXRpYWxCaXJkKCk7XG4gICAgdGhpcy5pbml0Q2xvdWRzKCk7XG4gICAgdGhpcy5yZXNpemUoKTtcbiAgICB0aGlzLmJpbmRJbnB1dHMoKTtcbiAgICB0aGlzLnJlZ2lzdGVyV2luZG93SGFuZGxlKCk7XG4gIH1cblxuICBwdWJsaWMgYXN5bmMgaW5pdCgpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICAvLyBIeWRyYXRlIHBlcnNpc3RlZCBzdGF0ZSBjbGVhbmx5IHZpYSBAcGlsbG93Zm9ydC93ZWIta2l0L3BsYXRmb3JtXG4gICAgY29uc3Qgc2F2ZWQgPSBhd2FpdCBsb2FkU3RhdGU8UGFydGlhbDxTYXZlZERhdGE+PigncGl0Y2hfd2luZ19zYXZlJywgREVGQVVMVF9TQVZFRF9EQVRBKTtcbiAgICBjb25zdCBtZXJnZWQ6IFNhdmVkRGF0YSA9IHtcbiAgICAgIC4uLkRFRkFVTFRfU0FWRURfREFUQSxcbiAgICAgIC4uLihzYXZlZCAmJiB0eXBlb2Ygc2F2ZWQgPT09ICdvYmplY3QnID8gc2F2ZWQgOiB7fSksXG4gICAgfTtcbiAgICB0aGlzLmhpZ2hTY29yZSA9IE51bWJlci5pc0Zpbml0ZShtZXJnZWQuaGlnaFNjb3JlKSAmJiBtZXJnZWQuaGlnaFNjb3JlID49IDAgPyBtZXJnZWQuaGlnaFNjb3JlIDogMDtcbiAgICB0aGlzLm9jdGF2ZSA9IGdldE9jdGF2ZUJ5SWQobWVyZ2VkLnNlbGVjdGVkT2N0YXZlSWQpO1xuICAgIHRoaXMuc2hvd05vdGVSYWlsID0gdHlwZW9mIG1lcmdlZC5zaG93Tm90ZVJhaWwgPT09ICdib29sZWFuJyA/IG1lcmdlZC5zaG93Tm90ZVJhaWwgOiBmYWxzZTtcbiAgICB0aGlzLmNsaWNrVG9EcmFnID0gdHlwZW9mIG1lcmdlZC5jbGlja1RvRHJhZyA9PT0gJ2Jvb2xlYW4nID8gbWVyZ2VkLmNsaWNrVG9EcmFnIDogZmFsc2U7XG5cbiAgICB0aGlzLnVuc3Vic2NyaWJlQXV0b1NhdmUgPSByZWdpc3RlckF1dG9TYXZlKFxuICAgICAgKCkgPT4gKHtcbiAgICAgICAgcGl0Y2hfd2luZ19zYXZlOiB7XG4gICAgICAgICAgc2NoZW1hVmVyc2lvbjogMSxcbiAgICAgICAgICBoaWdoU2NvcmU6IHRoaXMuaGlnaFNjb3JlLFxuICAgICAgICAgIHNlbGVjdGVkT2N0YXZlSWQ6IHRoaXMub2N0YXZlLmlkLFxuICAgICAgICAgIHNob3dOb3RlUmFpbDogdGhpcy5zaG93Tm90ZVJhaWwsXG4gICAgICAgICAgY2xpY2tUb0RyYWc6IHRoaXMuY2xpY2tUb0RyYWcsXG4gICAgICAgIH0gc2F0aXNmaWVzIFNhdmVkRGF0YSxcbiAgICAgIH0pLFxuICAgICAgeyBpbnRlcnZhbE1zOiAxMDAwMCB9LFxuICAgICk7XG5cbiAgICB0aGlzLnBpdGNoRGV0ZWN0b3IuY2hlY2tBdmFpbGFiaWxpdHkoKTtcbiAgICB0aGlzLmN1cnJlbnROb3RlTGFiZWwgPSBtaWRpVG9Ob3RlTmFtZSh0aGlzLm9jdGF2ZS5yb290TWlkaSk7XG4gICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICB0aGlzLnN0YXJ0TG9vcCgpO1xuICB9XG5cbiAgcHJpdmF0ZSBjYW5TdGFydFJ1bigpOiBib29sZWFuIHtcbiAgICByZXR1cm4gdGhpcy5jbGlja1RvRHJhZyB8fCB0aGlzLnBpdGNoRGV0ZWN0b3IuaXNBY3RpdmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgaGFuZGxlTWljU3RhdHVzQ2hhbmdlKCk6IHZvaWQge1xuICAgIGlmIChcbiAgICAgICF0aGlzLmNsaWNrVG9EcmFnICYmXG4gICAgICAhdGhpcy5waXRjaERldGVjdG9yLmlzQWN0aXZlKCkgJiZcbiAgICAgICh0aGlzLnNjcmVlbiA9PT0gJ2NvdW50ZG93bicgfHwgdGhpcy5zY3JlZW4gPT09ICdwbGF5aW5nJylcbiAgICApIHtcbiAgICAgIHRoaXMuc2NyZWVuID0gJ3RpdGxlJztcbiAgICAgIHRoaXMucGlwZXMgPSBbXTtcbiAgICAgIHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSA9IDQ7XG4gICAgfVxuICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gIH1cblxuICBwcml2YXRlIGNyZWF0ZUluaXRpYWxCaXJkKCk6IEJpcmRTdGF0ZSB7XG4gICAgY29uc3Qgc3RhcnRTZW1pID0gNDsgLy8gUGxlYXNhbnQgbWlkLWxvd2VyIHN0YXJ0aW5nIGhlaWdodCBvbiB0aXRsZVxuICAgIHJldHVybiB7XG4gICAgICB4OiB0aGlzLmxheW91dC5iaXJkWCxcbiAgICAgIHk6IHNlbWl0b25lVG9ZKHN0YXJ0U2VtaSwgdGhpcy5sYXlvdXQpLFxuICAgICAgc2VtaXRvbmU6IHN0YXJ0U2VtaSxcbiAgICAgIHRhcmdldFNlbWl0b25lOiBzdGFydFNlbWksXG4gICAgICB2ZWxvY2l0eVk6IDAsXG4gICAgICB3aW5nUGhhc2U6IDAsXG4gICAgICB0aWx0OiAwLFxuICAgICAgc2luZ2luZzogZmFsc2UsXG4gICAgfTtcbiAgfVxuXG4gIHByaXZhdGUgaW5pdENsb3VkcygpOiB2b2lkIHtcbiAgICAvLyBTdGF0aWMgY2xvdWRzLCBwbGFjZWQgdG8gbWF0Y2ggdGhlIHJlZmVyZW5jZSBsYXlvdXQuXG4gICAgY29uc3QgdyA9IHRoaXMubGF5b3V0LndpZHRoO1xuICAgIHRoaXMuY2xvdWRzID0gW1xuICAgICAgeyB4OiB3ICogMC4xOCwgeUZyYWM6IDAuMiwgc2NhbGU6IDEuMCwgc3BlZWQ6IDAsIG9wYWNpdHk6IDAuNTUsIHZhcmlhbnQ6IDAgfSxcbiAgICAgIHsgeDogdyAqIDAuODYsIHlGcmFjOiAwLjMxLCBzY2FsZTogMS4zNSwgc3BlZWQ6IDAsIG9wYWNpdHk6IDAuNTUsIHZhcmlhbnQ6IDEgfSxcbiAgICAgIHsgeDogdyAqIDAuMzQsIHlGcmFjOiAwLjU1OCwgc2NhbGU6IDAuODUsIHNwZWVkOiAwLCBvcGFjaXR5OiAwLjU1LCB2YXJpYW50OiAwIH0sXG4gICAgICB7IHg6IHcgKiAwLjg2LCB5RnJhYzogMC42NzcsIHNjYWxlOiAwLjk1LCBzcGVlZDogMCwgb3BhY2l0eTogMC41NSwgdmFyaWFudDogMSB9LFxuICAgICAgeyB4OiB3ICogMC4xNCwgeUZyYWM6IDAuODMzLCBzY2FsZTogMS4zLCBzcGVlZDogMCwgb3BhY2l0eTogMC41NSwgdmFyaWFudDogMCB9LFxuICAgIF07XG4gIH1cblxuICBwdWJsaWMgcmVzaXplKCk6IHZvaWQge1xuICAgIGNvbnN0IHdpZHRoID0gTWF0aC5tYXgoMzIwLCB3aW5kb3cuaW5uZXJXaWR0aCk7XG4gICAgY29uc3QgaGVpZ2h0ID0gTWF0aC5tYXgoMjQwLCB3aW5kb3cuaW5uZXJIZWlnaHQpO1xuICAgIGNvbnN0IGRwciA9IE1hdGgubWluKHdpbmRvdy5kZXZpY2VQaXhlbFJhdGlvIHx8IDEsIDIpO1xuXG4gICAgdGhpcy5jYW52YXMud2lkdGggPSBNYXRoLnJvdW5kKHdpZHRoICogZHByKTtcbiAgICB0aGlzLmNhbnZhcy5oZWlnaHQgPSBNYXRoLnJvdW5kKGhlaWdodCAqIGRwcik7XG4gICAgdGhpcy5jYW52YXMuc3R5bGUud2lkdGggPSBgJHt3aWR0aH1weGA7XG4gICAgdGhpcy5jYW52YXMuc3R5bGUuaGVpZ2h0ID0gYCR7aGVpZ2h0fXB4YDtcbiAgICB0aGlzLmN0eC5zZXRUcmFuc2Zvcm0oZHByLCAwLCAwLCBkcHIsIDAsIDApO1xuXG4gICAgdGhpcy5sYXlvdXQgPSBjb21wdXRlTGF5b3V0KHdpZHRoLCBoZWlnaHQpO1xuICAgIHRoaXMuYmlyZC54ID0gdGhpcy5sYXlvdXQuYmlyZFg7XG4gICAgdGhpcy5iaXJkLnkgPSBzZW1pdG9uZVRvWSh0aGlzLmJpcmQuc2VtaXRvbmUsIHRoaXMubGF5b3V0KTtcbiAgfVxuXG4gIHB1YmxpYyBzZWxlY3RPY3RhdmUob2N0YXZlSWQ6IHN0cmluZyk6IHZvaWQge1xuICAgIHRoaXMuc291bmQudW5sb2NrKCk7XG4gICAgdGhpcy5vY3RhdmUgPSBnZXRPY3RhdmVCeUlkKG9jdGF2ZUlkKTtcbiAgICB0aGlzLmN1cnJlbnROb3RlTGFiZWwgPSBtaWRpVG9Ob3RlTmFtZSh0aGlzLm9jdGF2ZS5yb290TWlkaSk7XG4gICAgdGhpcy5zb3VuZC5wbGF5UmVmZXJlbmNlUGl0Y2godGhpcy5vY3RhdmUucm9vdE1pZGksIDAuMzIsIDAuMyk7XG4gICAgdGhpcy5wZXJzaXN0U3RhdGUoKTtcbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICB9XG5cbiAgcHVibGljIHRvZ2dsZVNob3dOb3RlUmFpbCgpOiB2b2lkIHtcbiAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgIHRoaXMuc2hvd05vdGVSYWlsID0gIXRoaXMuc2hvd05vdGVSYWlsO1xuICAgIHRoaXMuc291bmQucGxheVVpVGFwKCk7XG4gICAgdGhpcy5wZXJzaXN0U3RhdGUoKTtcbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgIHRoaXMucmVuZGVyKCk7XG4gIH1cblxuICBwdWJsaWMgdG9nZ2xlQ2xpY2tUb0RyYWcoKTogdm9pZCB7XG4gICAgdGhpcy5zZXRDbGlja1RvRHJhZyghdGhpcy5jbGlja1RvRHJhZywgdHJ1ZSk7XG4gIH1cblxuICBwdWJsaWMgc2V0Q2xpY2tUb0RyYWcoZW5hYmxlZDogYm9vbGVhbiwgcGxheVNvdW5kID0gZmFsc2UpOiB2b2lkIHtcbiAgICBpZiAocGxheVNvdW5kKSB7XG4gICAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgICAgdGhpcy5zb3VuZC5wbGF5VWlUYXAoKTtcbiAgICB9XG4gICAgdGhpcy5jbGlja1RvRHJhZyA9IEJvb2xlYW4oZW5hYmxlZCk7XG4gICAgdGhpcy5wb2ludGVyRHJhZ2dpbmcgPSBmYWxzZTtcbiAgICB0aGlzLmFjdGl2ZVBvaW50ZXJJZCA9IG51bGw7XG4gICAgaWYgKFxuICAgICAgIXRoaXMuY2xpY2tUb0RyYWcgJiZcbiAgICAgICF0aGlzLnBpdGNoRGV0ZWN0b3IuaXNBY3RpdmUoKSAmJlxuICAgICAgKHRoaXMuc2NyZWVuID09PSAnY291bnRkb3duJyB8fCB0aGlzLnNjcmVlbiA9PT0gJ3BsYXlpbmcnKVxuICAgICkge1xuICAgICAgdGhpcy5zY3JlZW4gPSAndGl0bGUnO1xuICAgICAgdGhpcy5waXBlcyA9IFtdO1xuICAgICAgdGhpcy5iaXJkLnRhcmdldFNlbWl0b25lID0gNDtcbiAgICB9XG4gICAgdGhpcy5wZXJzaXN0U3RhdGUoKTtcbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgIHRoaXMucmVuZGVyKCk7XG4gIH1cblxuICBwdWJsaWMgZW5hYmxlTWljKCk6IFByb21pc2U8TWljU3RhdHVzPiB7XG4gICAgLy8gRG8gTk9UIGNyZWF0ZS9yZXN1bWUgYW4gb3V0cHV0LW9ubHkgQXVkaW9Db250ZXh0IGJlZm9yZSBnZXRVc2VyTWVkaWEgKGJyZWFrcyBpT1MgQXVkaW9TZXNzaW9uKVxuICAgIHJldHVybiB0aGlzLnBpdGNoRGV0ZWN0b3IucmVxdWVzdE1pYyhcbiAgICAgICgpID0+IHRoaXMuc291bmQudW5sb2NrKCksXG4gICAgICAoKSA9PiB0aGlzLmhhbmRsZU1pY1N0YXR1c0NoYW5nZSgpLFxuICAgICAgKCkgPT4gdGhpcy5zb3VuZC5zdXNwZW5kKCksXG4gICAgICAoKSA9PiB0aGlzLnNvdW5kLnJlc2V0Q29udGV4dCgpLFxuICAgICk7XG4gIH1cblxuICBwdWJsaWMgZ2V0UGl0Y2hEZXRlY3RvcigpOiBQaXRjaERldGVjdG9yIHtcbiAgICByZXR1cm4gdGhpcy5waXRjaERldGVjdG9yO1xuICB9XG5cbiAgcHVibGljIGFzeW5jIHJldHJ5TWljKCk6IFByb21pc2U8dm9pZD4ge1xuICAgIGF3YWl0IHRoaXMuZW5hYmxlTWljKCk7XG4gIH1cblxuICBwdWJsaWMgYXN5bmMgc3RhcnRSdW4oKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgLy8gR2F0ZSBnYW1lcGxheSBvbiBhbiBhY3RpdmUgbWljcm9waG9uZSB1bmxlc3MgQ2xpY2sgdG8gRHJhZyBkZWJ1ZyBtb2RlIG92ZXJyaWRlcyBpdFxuICAgIGlmICghdGhpcy5jYW5TdGFydFJ1bigpKSB7XG4gICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIHRoaXMuc291bmQudW5sb2NrKCk7XG4gICAgaWYgKCF0aGlzLmNsaWNrVG9EcmFnKSB7XG4gICAgICB0aGlzLnBpdGNoRGV0ZWN0b3IucmVzdW1lQ29udGV4dCgpO1xuICAgIH1cblxuICAgIHRoaXMucGF1c2VkID0gZmFsc2U7XG5cbiAgICAvLyBSZXNldCBydW4gc3RhdGUgaW1tZWRpYXRlbHkgc28gU3RhcnQgQ1RBIGRpc21pc3NlcyB0aGUgdGl0bGUgb3ZlcmxheSBjbGVhbmx5IG9uIGZpcnN0IHRhcFxuICAgIHRoaXMuc2NvcmUgPSAwO1xuICAgIHRoaXMucGlwZXMgPSBbXTtcbiAgICB0aGlzLnNwYXduVGltZXIgPSAwO1xuICAgIHRoaXMubGFzdFBpcGVTZW1pdG9uZSA9IC0xO1xuICAgIHRoaXMubGV2ZWxJbmRleCA9IDA7XG4gICAgdGhpcy5wcmV2TGV2ZWxJbmRleCA9IDA7XG4gICAgdGhpcy5sZXZlbENoYW5nZUF0ID0gLTk5O1xuICAgIHRoaXMubGFzdFNjb3JlQXQgPSAtOTk7XG4gICAgdGhpcy5jb3VudGRvd25UaW1lciA9IDMuMDtcbiAgICB0aGlzLmxhc3RDb3VudGRvd25CZWF0ID0gMztcbiAgICB0aGlzLnNjcmVlbiA9ICdjb3VudGRvd24nO1xuICAgIHRoaXMucG9pbnRlckRyYWdnaW5nID0gZmFsc2U7XG4gICAgdGhpcy5hY3RpdmVQb2ludGVySWQgPSBudWxsO1xuICAgIHRoaXMuYmlyZC5zZW1pdG9uZSA9IDA7XG4gICAgdGhpcy5iaXJkLnRhcmdldFNlbWl0b25lID0gMDtcbiAgICB0aGlzLmJpcmQueSA9IHNlbWl0b25lVG9ZKDAsIHRoaXMubGF5b3V0KTtcbiAgICB0aGlzLmJpcmQudGlsdCA9IDA7XG4gICAgdGhpcy5iaXJkLnNpbmdpbmcgPSBmYWxzZTtcbiAgICB0aGlzLmN1cnJlbnROb3RlTGFiZWwgPSBtaWRpVG9Ob3RlTmFtZSh0aGlzLm9jdGF2ZS5yb290TWlkaSk7XG5cbiAgICAvLyBQbGF5IGJlYXQgMyByZWZlcmVuY2UgcGl0Y2ggaW1tZWRpYXRlbHkgb24gc3RhcnRcbiAgICB0aGlzLnNvdW5kLnBsYXlSZWZlcmVuY2VQaXRjaCh0aGlzLm9jdGF2ZS5yb290TWlkaSwgMC41LCAwLjQ0KTtcbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICB9XG5cbiAgcHVibGljIGdvVG9UaXRsZSgpOiB2b2lkIHtcbiAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgIHRoaXMuc291bmQucGxheVVpVGFwKCk7XG4gICAgdGhpcy5wYXVzZWQgPSBmYWxzZTtcbiAgICB0aGlzLnNjcmVlbiA9ICd0aXRsZSc7XG4gICAgdGhpcy5waXBlcyA9IFtdO1xuICAgIHRoaXMucG9pbnRlckRyYWdnaW5nID0gZmFsc2U7XG4gICAgdGhpcy5hY3RpdmVQb2ludGVySWQgPSBudWxsO1xuICAgIHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSA9IDQ7XG4gICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgfVxuXG4gIHB1YmxpYyBzZXRQaXRjaFNlbWl0b25lKHNlbWl0b25lOiBudW1iZXIpOiB2b2lkIHtcbiAgICB0aGlzLmJpcmQudGFyZ2V0U2VtaXRvbmUgPSBNYXRoLnJvdW5kKE1hdGgubWF4KDAsIE1hdGgubWluKE5PVEVfQ09VTlQgLSAxLCBzZW1pdG9uZSkpKTtcbiAgICB0aGlzLmJpcmQuc2luZ2luZyA9IHRydWU7XG4gICAgdGhpcy5jdXJyZW50Tm90ZUxhYmVsID0gbWlkaVRvTm90ZU5hbWUodGhpcy5vY3RhdmUucm9vdE1pZGkgKyB0aGlzLmJpcmQudGFyZ2V0U2VtaXRvbmUpO1xuICB9XG5cbiAgcHVibGljIGdldFB1YmxpY1N0YXRlKCk6IEdhbWVQdWJsaWNTdGF0ZSB7XG4gICAgY29uc3QgdGFyZ2V0UGlwZSA9IHRoaXMuZ2V0TmV4dFRhcmdldFBpcGUoKTtcbiAgICBjb25zdCBjb3VudGRvd25WYWx1ZSA9IHRoaXMuc2NyZWVuID09PSAnY291bnRkb3duJyA/IE1hdGgubWF4KDEsIE1hdGguY2VpbCh0aGlzLmNvdW50ZG93blRpbWVyKSkgOiAwO1xuICAgIHJldHVybiB7XG4gICAgICBzY3JlZW46IHRoaXMuc2NyZWVuLFxuICAgICAgc2NvcmU6IHRoaXMuc2NvcmUsXG4gICAgICBoaWdoU2NvcmU6IHRoaXMuaGlnaFNjb3JlLFxuICAgICAgbGV2ZWw6IHRoaXMubGV2ZWxJbmRleCArIDEsXG4gICAgICBsaXZlczogdGhpcy5zY3JlZW4gPT09ICdnYW1lb3ZlcicgPyAwIDogMSxcbiAgICAgIG9jdGF2ZUlkOiB0aGlzLm9jdGF2ZS5pZCxcbiAgICAgIGNvdW50ZG93blZhbHVlLFxuICAgICAgY3VycmVudE5vdGU6IHRoaXMuY3VycmVudE5vdGVMYWJlbCB8fCBtaWRpVG9Ob3RlTmFtZSh0aGlzLm9jdGF2ZS5yb290TWlkaSArIE1hdGgucm91bmQodGhpcy5iaXJkLnNlbWl0b25lKSksXG4gICAgICB0YXJnZXROb3RlOiB0YXJnZXRQaXBlXG4gICAgICAgID8gbWlkaVRvTm90ZU5hbWUodGhpcy5vY3RhdmUucm9vdE1pZGkgKyB0YXJnZXRQaXBlLnRhcmdldFNlbWl0b25lKVxuICAgICAgICA6IG1pZGlUb05vdGVOYW1lKHRoaXMub2N0YXZlLnJvb3RNaWRpKSxcbiAgICAgIG1pY1N0YXR1czogdGhpcy5waXRjaERldGVjdG9yLmdldFN0YXR1cygpLFxuICAgICAgbWljRXJyb3I6IHRoaXMucGl0Y2hEZXRlY3Rvci5nZXRFcnJvcigpLFxuICAgICAgbWljQmxvY2tSZWFzb246IHRoaXMucGl0Y2hEZXRlY3Rvci5nZXRCbG9ja1JlYXNvbigpLFxuICAgICAgbWljTGV2ZWw6IHRoaXMucGl0Y2hEZXRlY3Rvci5nZXRMZXZlbCgpLFxuICAgICAgc2hvd05vdGVSYWlsOiB0aGlzLnNob3dOb3RlUmFpbCxcbiAgICAgIGNsaWNrVG9EcmFnOiB0aGlzLmNsaWNrVG9EcmFnLFxuICAgICAgcGxheWVyOiB7XG4gICAgICAgIHg6IE1hdGgucm91bmQodGhpcy5iaXJkLngpLFxuICAgICAgICB5OiBNYXRoLnJvdW5kKHRoaXMuYmlyZC55KSxcbiAgICAgICAgc2VtaXRvbmU6IE1hdGgucm91bmQodGhpcy5iaXJkLnNlbWl0b25lICogMTAwKSAvIDEwMCxcbiAgICAgIH0sXG4gICAgfTtcbiAgfVxuXG4gIHB1YmxpYyBzaW0oc2Vjb25kczogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3Qgc3RlcHMgPSBNYXRoLm1heCgxLCBNYXRoLnJvdW5kKHNlY29uZHMgKiA2MCkpO1xuICAgIGNvbnN0IGR0ID0gc2Vjb25kcyAvIHN0ZXBzO1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgc3RlcHM7IGkrKykge1xuICAgICAgdGhpcy51cGRhdGUoZHQpO1xuICAgIH1cbiAgICB0aGlzLnJlbmRlcigpO1xuICB9XG5cbiAgcHVibGljIHBhdXNlKCk6IHZvaWQge1xuICAgIHRoaXMucGF1c2VkID0gdHJ1ZTtcbiAgfVxuXG4gIHB1YmxpYyByZXN1bWUoKTogdm9pZCB7XG4gICAgdGhpcy5wYXVzZWQgPSBmYWxzZTtcbiAgICB0aGlzLmxhc3RGcmFtZU1zID0gcGVyZm9ybWFuY2Uubm93KCk7XG4gIH1cblxuICBwcml2YXRlIGdldE5leHRUYXJnZXRQaXBlKCk6IFBpcGUgfCBudWxsIHtcbiAgICBmb3IgKGNvbnN0IHBpcGUgb2YgdGhpcy5waXBlcykge1xuICAgICAgaWYgKCFwaXBlLmNsZWFyZWQpIHJldHVybiBwaXBlO1xuICAgIH1cbiAgICByZXR1cm4gbnVsbDtcbiAgfVxuXG4gIC8qKiBUaGUgYmlyZCBzaXRzIG9uIHdob2xlIHNlbWl0b25lczsgb25seSBqdW1wIHRvIGEgbmV3IG5vdGUgb25jZSB0aGUgdm9pY2UgaXMgY2xlYXJseSBjbG9zZXIgdG8gaXQuICovXG4gIHByaXZhdGUgc25hcEJpcmRUYXJnZXQoc2VtaXRvbmU6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IHMgPSBNYXRoLm1heCgwLCBNYXRoLm1pbihOT1RFX0NPVU5UIC0gMSwgc2VtaXRvbmUpKTtcbiAgICB0aGlzLmJpcmQudGFyZ2V0U2VtaXRvbmUgPSBzbmFwVGFyZ2V0KHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSwgcyk7XG4gIH1cblxuICBwcml2YXRlIGdldExldmVsKCkge1xuICAgIHJldHVybiBMRVZFTFNbdGhpcy5sZXZlbEluZGV4XTtcbiAgfVxuXG4gIC8qKiBQaXBlIHNjcm9sbCBzcGVlZCBpbiBweC9zIGZvciB0aGUgY3VycmVudCBsZXZlbC4gKi9cbiAgcHJpdmF0ZSBnZXRQaXBlU3BlZWQoKTogbnVtYmVyIHtcbiAgICByZXR1cm4gdGhpcy5nZXRMZXZlbCgpLnNwZWVkU3RlcHMgKiB0aGlzLmxheW91dC5zZW1pdG9uZVN0ZXA7XG4gIH1cblxuICBwcml2YXRlIHNwYXduUGlwZSh4UG9zOiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCBsZXZlbCA9IHRoaXMuZ2V0TGV2ZWwoKTtcbiAgICBjb25zdCBwb29sOiBudW1iZXJbXSA9IFtdO1xuICAgIGZvciAobGV0IG4gPSAwOyBuIDwgTk9URV9DT1VOVDsgbisrKSB7XG4gICAgICBpZiAobiA9PT0gdGhpcy5sYXN0UGlwZVNlbWl0b25lKSBjb250aW51ZTtcbiAgICAgIGlmICghbGV2ZWwuY2hyb21hdGljICYmICFOQVRVUkFMX1NFTUlUT05FUy5pbmNsdWRlcyhuKSkgY29udGludWU7XG4gICAgICBwb29sLnB1c2gobik7XG4gICAgfVxuICAgIGNvbnN0IHRhcmdldFNlbWkgPSBwb29sW01hdGguZmxvb3IoTWF0aC5yYW5kb20oKSAqIHBvb2wubGVuZ3RoKV07XG5cbiAgICB0aGlzLmxhc3RQaXBlU2VtaXRvbmUgPSB0YXJnZXRTZW1pO1xuICAgIHRoaXMucGlwZXMucHVzaCh7XG4gICAgICBpZDogdGhpcy5uZXh0UGlwZUlkKyssXG4gICAgICB4OiB4UG9zLFxuICAgICAgd2lkdGg6IHRoaXMubGF5b3V0LnBpcGVXaWR0aCxcbiAgICAgIHRhcmdldFNlbWl0b25lOiB0YXJnZXRTZW1pLFxuICAgICAgZ2FwSGFsZjogKGxldmVsLmdhcFN0ZXBzICogdGhpcy5sYXlvdXQuc2VtaXRvbmVTdGVwKSAvIDIsXG4gICAgICBjbGVhcmVkOiBmYWxzZSxcbiAgICAgIGNsZWFyZWRBdDogLTk5LFxuICAgIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGUoZHQ6IG51bWJlcik6IHZvaWQge1xuICAgIHRoaXMudGltZSArPSBkdDtcblxuICAgIC8vIDEuIEFsd2F5cyBkcmlmdCBjbG91ZHMgZ2VudGx5XG4gICAgZm9yIChjb25zdCBjbG91ZCBvZiB0aGlzLmNsb3Vkcykge1xuICAgICAgY2xvdWQueCAtPSBjbG91ZC5zcGVlZCAqIGR0O1xuICAgICAgaWYgKGNsb3VkLnggPCAtMTEwKSB7XG4gICAgICAgIGNsb3VkLnggPSB0aGlzLmxheW91dC53aWR0aCArIDExMDtcbiAgICAgICAgY2xvdWQueUZyYWMgPSAwLjEgKyBNYXRoLnJhbmRvbSgpICogMC43MjtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyAyLiBUaXRsZSBpZGxlIGFuaW1hdGlvblxuICAgIGlmICh0aGlzLnNjcmVlbiA9PT0gJ3RpdGxlJykge1xuICAgICAgdGhpcy5iaXJkLndpbmdQaGFzZSArPSBkdCAqIDcuNTtcbiAgICAgIHRoaXMuYmlyZC5zZW1pdG9uZSA9IDUuNSArIE1hdGguc2luKHRoaXMudGltZSAqIDIuMSkgKiAwLjQ1O1xuICAgICAgdGhpcy5iaXJkLnkgPSBzZW1pdG9uZVRvWSh0aGlzLmJpcmQuc2VtaXRvbmUsIHRoaXMubGF5b3V0KTtcbiAgICAgIHRoaXMuYmlyZC50aWx0ID0gTWF0aC5jb3ModGhpcy50aW1lICogMi4xKSAqIDAuMDg7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuc2NyZWVuID09PSAnZ2FtZW92ZXInKSB7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgLy8gMy4gUHJvY2VzcyB2b2NhbCBwaXRjaCBkZXRlY3Rpb24gKHNraXBwZWQgd2hlbiBDbGljayB0byBEcmFnIGRlYnVnIG92ZXJyaWRlIGlzIGFjdGl2ZSlcbiAgICBpZiAoIXRoaXMuY2xpY2tUb0RyYWcpIHtcbiAgICAgIGNvbnN0IHJlYWRpbmcgPSB0aGlzLnBpdGNoRGV0ZWN0b3IuZGV0ZWN0KHRoaXMub2N0YXZlLCB0aGlzLnRpbWUpO1xuICAgICAgaWYgKHJlYWRpbmcpIHtcbiAgICAgICAgdGhpcy5zbmFwQmlyZFRhcmdldChyZWFkaW5nLnNlbWl0b25lKTtcbiAgICAgICAgdGhpcy5iaXJkLnNpbmdpbmcgPSB0cnVlO1xuICAgICAgICB0aGlzLmxhc3RNaWNWb2ljZVRpbWUgPSB0aGlzLnRpbWU7XG4gICAgICAgIHRoaXMuY3VycmVudE5vdGVMYWJlbCA9IG1pZGlUb05vdGVOYW1lKHRoaXMub2N0YXZlLnJvb3RNaWRpICsgdGhpcy5iaXJkLnRhcmdldFNlbWl0b25lKTtcbiAgICAgIH0gZWxzZSBpZiAodGhpcy50aW1lIC0gdGhpcy5sYXN0TWljVm9pY2VUaW1lID4gMC4yNSkge1xuICAgICAgICB0aGlzLmJpcmQuc2luZ2luZyA9IGZhbHNlO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIFNtb290aCBiaXJkIHZlcnRpY2FsIGdsaWRlIHRvd2FyZCB0YXJnZXQgc2VtaXRvbmVcbiAgICBjb25zdCBwcmV2WSA9IHRoaXMuYmlyZC55O1xuICAgIGNvbnN0IGxlcnBSYXRlID0gMSAtIE1hdGguZXhwKC1CSVJEX1NNT09USElOR19SQVRFICogZHQpO1xuICAgIHRoaXMuYmlyZC5zZW1pdG9uZSArPSAodGhpcy5iaXJkLnRhcmdldFNlbWl0b25lIC0gdGhpcy5iaXJkLnNlbWl0b25lKSAqIGxlcnBSYXRlO1xuICAgIGNvbnN0IGlkbGVCb2IgPSB0aGlzLmJpcmQuc2luZ2luZyA/IDAgOiBNYXRoLnNpbih0aGlzLnRpbWUgKiA0LjIpICogMi41O1xuICAgIHRoaXMuYmlyZC55ID0gc2VtaXRvbmVUb1kodGhpcy5iaXJkLnNlbWl0b25lLCB0aGlzLmxheW91dCkgKyBpZGxlQm9iO1xuICAgIHRoaXMuYmlyZC52ZWxvY2l0eVkgPSAodGhpcy5iaXJkLnkgLSBwcmV2WSkgLyBNYXRoLm1heChkdCwgMC4wMDEpO1xuICAgIHRoaXMuYmlyZC50aWx0ID0gTWF0aC5tYXgoLTAuMzgsIE1hdGgubWluKDAuMzgsIHRoaXMuYmlyZC52ZWxvY2l0eVkgKiAwLjAwMTQpKTtcbiAgICB0aGlzLmJpcmQud2luZ1BoYXNlICs9IGR0ICogKHRoaXMuYmlyZC5zaW5naW5nID8gMTIuNSA6IDguNSk7XG5cbiAgICAvLyA0LiBDb3VudGRvd24gcGhhc2UgKDMgLT4gMiAtPiAxIC0+IHBsYXlpbmcpXG4gICAgaWYgKHRoaXMuc2NyZWVuID09PSAnY291bnRkb3duJykge1xuICAgICAgdGhpcy5jb3VudGRvd25UaW1lciAtPSBkdDtcbiAgICAgIGNvbnN0IGJlYXQgPSBNYXRoLmNlaWwodGhpcy5jb3VudGRvd25UaW1lcik7XG4gICAgICBpZiAoYmVhdCA8IHRoaXMubGFzdENvdW50ZG93bkJlYXQgJiYgYmVhdCA+PSAxKSB7XG4gICAgICAgIHRoaXMubGFzdENvdW50ZG93bkJlYXQgPSBiZWF0O1xuICAgICAgICB0aGlzLnNvdW5kLnBsYXlSZWZlcmVuY2VQaXRjaCh0aGlzLm9jdGF2ZS5yb290TWlkaSwgMC41LCAwLjQ0KTtcbiAgICAgICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICAgIH1cblxuICAgICAgaWYgKHRoaXMuY291bnRkb3duVGltZXIgPD0gMCkge1xuICAgICAgICB0aGlzLnNjcmVlbiA9ICdwbGF5aW5nJztcbiAgICAgICAgdGhpcy5jb3VudGRvd25UaW1lciA9IDA7XG4gICAgICAgIHRoaXMuc3Bhd25QaXBlKHRoaXMubGF5b3V0LndpZHRoKTtcbiAgICAgICAgdGhpcy5zcGF3blRpbWVyID0gUElQRV9JTlRFUlZBTF9TRUM7XG4gICAgICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgLy8gNS4gUGxheWluZyBwaGFzZTogc2Nyb2xsIHBpcGVzLCBjaGVjayBjb2xsaXNpb25zICYgY2xlYXJzXG4gICAgY29uc3Qgc3BlZWQgPSB0aGlzLmdldFBpcGVTcGVlZCgpO1xuXG4gICAgdGhpcy5zcGF3blRpbWVyIC09IGR0O1xuICAgIGlmICh0aGlzLnNwYXduVGltZXIgPD0gMCkge1xuICAgICAgdGhpcy5zcGF3blRpbWVyICs9IFBJUEVfSU5URVJWQUxfU0VDO1xuICAgICAgdGhpcy5zcGF3blBpcGUodGhpcy5sYXlvdXQud2lkdGgpO1xuICAgIH1cblxuICAgIGxldCBzdGF0ZUNoYW5nZWQgPSBmYWxzZTtcbiAgICBjb25zdCBiaXJkUiA9IHRoaXMubGF5b3V0LmJpcmRIaXRSYWRpdXM7XG5cbiAgICBmb3IgKGNvbnN0IHBpcGUgb2YgdGhpcy5waXBlcykge1xuICAgICAgcGlwZS54IC09IHNwZWVkICogZHQ7XG5cbiAgICAgIGNvbnN0IGdhcENlbnRlclkgPSBzZW1pdG9uZVRvWShwaXBlLnRhcmdldFNlbWl0b25lLCB0aGlzLmxheW91dCk7XG4gICAgICBjb25zdCBnYXBUb3AgPSBnYXBDZW50ZXJZIC0gcGlwZS5nYXBIYWxmO1xuICAgICAgY29uc3QgZ2FwQm90dG9tID0gZ2FwQ2VudGVyWSArIHBpcGUuZ2FwSGFsZjtcblxuICAgICAgLy8gQ2lyY2xlIHZzIHRvcC9ib3R0b20gcGlwZSBBQUJCIGNvbGxpc2lvbiBjaGVja1xuICAgICAgY29uc3QgaG9yaXpPdmVybGFwID1cbiAgICAgICAgdGhpcy5iaXJkLnggKyBiaXJkUiA+IHBpcGUueCAmJiB0aGlzLmJpcmQueCAtIGJpcmRSIDwgcGlwZS54ICsgcGlwZS53aWR0aDtcblxuICAgICAgaWYgKGhvcml6T3ZlcmxhcCkge1xuICAgICAgICBpZiAodGhpcy5iaXJkLnkgLSBiaXJkUiA8IGdhcFRvcCB8fCB0aGlzLmJpcmQueSArIGJpcmRSID4gZ2FwQm90dG9tKSB7XG4gICAgICAgICAgdGhpcy50cmlnZ2VyR2FtZU92ZXIoKTtcbiAgICAgICAgICByZXR1cm47XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgLy8gUGlwZSBjbGVhcjogY291bnRlZCBvbmNlIGl0cyByaWdodCBlZGdlIGlzIHdlbGwgYmVoaW5kIHRoZSBiaXJkIChtZWFzdXJlZCBmcm9tIHRoZSByZWZlcmVuY2UpLlxuICAgICAgaWYgKCFwaXBlLmNsZWFyZWQgJiYgcGlwZS54ICsgcGlwZS53aWR0aCA8IHRoaXMuYmlyZC54IC0gQ0xFQVJfRElTVEFOQ0VfU1RFUFMgKiB0aGlzLmxheW91dC5zZW1pdG9uZVN0ZXApIHtcbiAgICAgICAgcGlwZS5jbGVhcmVkID0gdHJ1ZTtcbiAgICAgICAgcGlwZS5jbGVhcmVkQXQgPSB0aGlzLnRpbWU7XG4gICAgICAgIHRoaXMubGFzdFNjb3JlQXQgPSB0aGlzLnRpbWU7XG4gICAgICAgIHRoaXMuc2NvcmUgKz0gMTtcbiAgICAgICAgY29uc3QgbmV3TGV2ZWwgPSBsZXZlbEluZGV4Rm9yU2NvcmUodGhpcy5zY29yZSk7XG4gICAgICAgIGlmIChuZXdMZXZlbCAhPT0gdGhpcy5sZXZlbEluZGV4KSB7XG4gICAgICAgICAgdGhpcy5wcmV2TGV2ZWxJbmRleCA9IHRoaXMubGV2ZWxJbmRleDtcbiAgICAgICAgICB0aGlzLmxldmVsSW5kZXggPSBuZXdMZXZlbDtcbiAgICAgICAgICB0aGlzLmxldmVsQ2hhbmdlQXQgPSB0aGlzLnRpbWU7XG4gICAgICAgIH1cbiAgICAgICAgaWYgKHRoaXMuc2NvcmUgPiB0aGlzLmhpZ2hTY29yZSkge1xuICAgICAgICAgIHRoaXMuaGlnaFNjb3JlID0gdGhpcy5zY29yZTtcbiAgICAgICAgICB0aGlzLnBlcnNpc3RTdGF0ZSgpO1xuICAgICAgICB9XG4gICAgICAgIHN0YXRlQ2hhbmdlZCA9IHRydWU7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gQ3VsbCBvZmYtc2NyZWVuIHBpcGVzXG4gICAgaWYgKHRoaXMucGlwZXMubGVuZ3RoID4gMCAmJiB0aGlzLnBpcGVzWzBdLnggKyB0aGlzLnBpcGVzWzBdLndpZHRoIDwgLTQwKSB7XG4gICAgICB0aGlzLnBpcGVzLnNoaWZ0KCk7XG4gICAgfVxuXG4gICAgaWYgKHN0YXRlQ2hhbmdlZCkge1xuICAgICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHRyaWdnZXJHYW1lT3ZlcigpOiB2b2lkIHtcbiAgICB0aGlzLnNjcmVlbiA9ICdnYW1lb3Zlcic7XG4gICAgdGhpcy5wb2ludGVyRHJhZ2dpbmcgPSBmYWxzZTtcbiAgICB0aGlzLmFjdGl2ZVBvaW50ZXJJZCA9IG51bGw7XG4gICAgdGhpcy5iaXJkLnNpbmdpbmcgPSBmYWxzZTtcbiAgICB0aGlzLnNvdW5kLnBsYXlHYW1lT3ZlcigpO1xuICAgIGlmICh0aGlzLnNjb3JlID4gdGhpcy5oaWdoU2NvcmUpIHtcbiAgICAgIHRoaXMuaGlnaFNjb3JlID0gdGhpcy5zY29yZTtcbiAgICB9XG4gICAgdGhpcy5wZXJzaXN0U3RhdGUoKTtcbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBwZXJzaXN0U3RhdGUoKTogdm9pZCB7XG4gICAgdm9pZCBzYXZlU3RhdGU8U2F2ZWREYXRhPigncGl0Y2hfd2luZ19zYXZlJywge1xuICAgICAgc2NoZW1hVmVyc2lvbjogMSxcbiAgICAgIGhpZ2hTY29yZTogdGhpcy5oaWdoU2NvcmUsXG4gICAgICBzZWxlY3RlZE9jdGF2ZUlkOiB0aGlzLm9jdGF2ZS5pZCxcbiAgICAgIHNob3dOb3RlUmFpbDogdGhpcy5zaG93Tm90ZVJhaWwsXG4gICAgICBjbGlja1RvRHJhZzogdGhpcy5jbGlja1RvRHJhZyxcbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyKCk6IHZvaWQge1xuICAgIGNvbnN0IGNvdW50ZG93blZhbHVlID0gdGhpcy5zY3JlZW4gPT09ICdjb3VudGRvd24nID8gTWF0aC5tYXgoMSwgTWF0aC5jZWlsKHRoaXMuY291bnRkb3duVGltZXIpKSA6IDA7XG4gICAgY29uc3QgY291bnRkb3duRnJhYyA9XG4gICAgICB0aGlzLnNjcmVlbiA9PT0gJ2NvdW50ZG93bicgPyAxIC0gKHRoaXMuY291bnRkb3duVGltZXIgLSBNYXRoLmZsb29yKHRoaXMuY291bnRkb3duVGltZXIpKSA6IDA7XG5cbiAgICB0aGlzLnJlbmRlcmVyLnJlbmRlcih7XG4gICAgICBzY3JlZW46IHRoaXMuc2NyZWVuLFxuICAgICAgbGF5b3V0OiB0aGlzLmxheW91dCxcbiAgICAgIG9jdGF2ZTogdGhpcy5vY3RhdmUsXG4gICAgICBiaXJkOiB0aGlzLmJpcmQsXG4gICAgICBwaXBlczogdGhpcy5waXBlcyxcbiAgICAgIGNsb3VkczogdGhpcy5jbG91ZHMsXG4gICAgICBzY29yZTogdGhpcy5zY29yZSxcbiAgICAgIGNvdW50ZG93blZhbHVlLFxuICAgICAgY291bnRkb3duRnJhYyxcbiAgICAgIGN1cnJlbnROb3RlOiB0aGlzLmN1cnJlbnROb3RlTGFiZWwsXG4gICAgICB0YXJnZXRQaXBlOiB0aGlzLmdldE5leHRUYXJnZXRQaXBlKCksXG4gICAgICBzaG93Tm90ZVJhaWw6IHRoaXMuc2hvd05vdGVSYWlsLFxuICAgICAgdGltZTogdGhpcy50aW1lLFxuICAgICAgbGV2ZWxJbmRleDogdGhpcy5sZXZlbEluZGV4LFxuICAgICAgcHJldkxldmVsSW5kZXg6IHRoaXMucHJldkxldmVsSW5kZXgsXG4gICAgICBsZXZlbEFnZTogdGhpcy50aW1lIC0gdGhpcy5sZXZlbENoYW5nZUF0LFxuICAgICAgc2NvcmVBZ2U6IHRoaXMudGltZSAtIHRoaXMubGFzdFNjb3JlQXQsXG4gICAgICBtaWNMZXZlbDogdGhpcy5jbGlja1RvRHJhZyA/IG51bGwgOiB0aGlzLnBpdGNoRGV0ZWN0b3IuaXNBY3RpdmUoKSA/IHRoaXMucGl0Y2hEZXRlY3Rvci5nZXRMZXZlbCgpIDogbnVsbCxcbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgc3RhcnRMb29wKCk6IHZvaWQge1xuICAgIHRoaXMubGFzdEZyYW1lTXMgPSBwZXJmb3JtYW5jZS5ub3coKTtcbiAgICBjb25zdCB0aWNrID0gKG5vd01zOiBudW1iZXIpID0+IHtcbiAgICAgIHRoaXMucmFmSWQgPSByZXF1ZXN0QW5pbWF0aW9uRnJhbWUodGljayk7XG4gICAgICBpZiAodGhpcy5wYXVzZWQpIHJldHVybjtcbiAgICAgIGNvbnN0IGR0ID0gTWF0aC5taW4oMC4wNSwgTWF0aC5tYXgoMC4wMDEsIChub3dNcyAtIHRoaXMubGFzdEZyYW1lTXMpIC8gMTAwMCkpO1xuICAgICAgdGhpcy5sYXN0RnJhbWVNcyA9IG5vd01zO1xuICAgICAgdGhpcy51cGRhdGUoZHQpO1xuICAgICAgdGhpcy5yZW5kZXIoKTtcbiAgICB9O1xuICAgIHRoaXMucmFmSWQgPSByZXF1ZXN0QW5pbWF0aW9uRnJhbWUodGljayk7XG4gIH1cblxuICBwcml2YXRlIGFwcGx5UG9pbnRlckRyYWdZKGNsaWVudFk6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IHJlY3QgPSB0aGlzLmNhbnZhcy5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTtcbiAgICBjb25zdCBsb2NhbFkgPSBjbGllbnRZIC0gcmVjdC50b3A7XG4gICAgY29uc3Qgc2VtaSA9IHlUb1NlbWl0b25lKGxvY2FsWSwgdGhpcy5sYXlvdXQpO1xuICAgIHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSA9IE1hdGgucm91bmQoc2VtaSk7XG4gICAgdGhpcy5iaXJkLnNpbmdpbmcgPSB0cnVlO1xuICAgIHRoaXMuY3VycmVudE5vdGVMYWJlbCA9IG1pZGlUb05vdGVOYW1lKHRoaXMub2N0YXZlLnJvb3RNaWRpICsgdGhpcy5iaXJkLnRhcmdldFNlbWl0b25lKTtcbiAgfVxuXG4gIHByaXZhdGUgYmluZElucHV0cygpOiB2b2lkIHtcbiAgICAvLyBBbGxvdyBTcGFjZS9FbnRlciB0byBzdGFydCBvciByZXN0YXJ0IHdoZW4gbWljIGlzIGFjdGl2ZSBvciBDbGljayB0byBEcmFnIG92ZXJyaWRlIGlzIE9OXG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ2tleWRvd24nLCAoZSkgPT4ge1xuICAgICAgaWYgKGUuY29kZSA9PT0gJ1NwYWNlJyB8fCBlLmNvZGUgPT09ICdFbnRlcicpIHtcbiAgICAgICAgaWYgKCh0aGlzLnNjcmVlbiA9PT0gJ3RpdGxlJyB8fCB0aGlzLnNjcmVlbiA9PT0gJ2dhbWVvdmVyJykgJiYgdGhpcy5jYW5TdGFydFJ1bigpKSB7XG4gICAgICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgICAgIHZvaWQgdGhpcy5zdGFydFJ1bigpO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfSk7XG5cbiAgICAvLyBDbGljay90b3VjaCBhbmQgZHJhZyB2ZXJ0aWNhbGx5IG9uIGNhbnZhcyB3aGVuIENsaWNrIHRvIERyYWcgZGVidWcgbW9kZSBpcyBPTlxuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJkb3duJywgKGUpID0+IHtcbiAgICAgIGlmICghdGhpcy5jbGlja1RvRHJhZyB8fCB0aGlzLnBhdXNlZCkgcmV0dXJuO1xuICAgICAgaWYgKHRoaXMuc2NyZWVuICE9PSAnY291bnRkb3duJyAmJiB0aGlzLnNjcmVlbiAhPT0gJ3BsYXlpbmcnKSByZXR1cm47XG4gICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICB0aGlzLnBvaW50ZXJEcmFnZ2luZyA9IHRydWU7XG4gICAgICB0aGlzLmFjdGl2ZVBvaW50ZXJJZCA9IGUucG9pbnRlcklkO1xuICAgICAgdHJ5IHtcbiAgICAgICAgdGhpcy5jYW52YXMuc2V0UG9pbnRlckNhcHR1cmUoZS5wb2ludGVySWQpO1xuICAgICAgfSBjYXRjaCB7fVxuICAgICAgdGhpcy5hcHBseVBvaW50ZXJEcmFnWShlLmNsaWVudFkpO1xuICAgIH0pO1xuXG4gICAgdGhpcy5jYW52YXMuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcm1vdmUnLCAoZSkgPT4ge1xuICAgICAgaWYgKCF0aGlzLmNsaWNrVG9EcmFnIHx8ICF0aGlzLnBvaW50ZXJEcmFnZ2luZyB8fCB0aGlzLnBhdXNlZCkgcmV0dXJuO1xuICAgICAgaWYgKHRoaXMuYWN0aXZlUG9pbnRlcklkICE9PSBudWxsICYmIGUucG9pbnRlcklkICE9PSB0aGlzLmFjdGl2ZVBvaW50ZXJJZCkgcmV0dXJuO1xuICAgICAgaWYgKHRoaXMuc2NyZWVuICE9PSAnY291bnRkb3duJyAmJiB0aGlzLnNjcmVlbiAhPT0gJ3BsYXlpbmcnKSByZXR1cm47XG4gICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICB0aGlzLmFwcGx5UG9pbnRlckRyYWdZKGUuY2xpZW50WSk7XG4gICAgfSk7XG5cbiAgICBjb25zdCBlbmREcmFnID0gKGU6IFBvaW50ZXJFdmVudCkgPT4ge1xuICAgICAgaWYgKHRoaXMuYWN0aXZlUG9pbnRlcklkICE9PSBudWxsICYmIGUucG9pbnRlcklkICE9PSB0aGlzLmFjdGl2ZVBvaW50ZXJJZCkgcmV0dXJuO1xuICAgICAgdGhpcy5wb2ludGVyRHJhZ2dpbmcgPSBmYWxzZTtcbiAgICAgIHRoaXMuYWN0aXZlUG9pbnRlcklkID0gbnVsbDtcbiAgICAgIGlmICh0aGlzLmNsaWNrVG9EcmFnKSB7XG4gICAgICAgIHRoaXMuYmlyZC5zaW5naW5nID0gZmFsc2U7XG4gICAgICB9XG4gICAgfTtcblxuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJ1cCcsIGVuZERyYWcpO1xuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJjYW5jZWwnLCBlbmREcmFnKTtcblxuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdyZXNpemUnLCAoKSA9PiB0aGlzLnJlc2l6ZSgpKTtcbiAgfVxuXG4gIHByaXZhdGUgZW1pdFN0YXRlKCk6IHZvaWQge1xuICAgIHRoaXMuY2FsbGJhY2tzLm9uU3RhdGVDaGFuZ2UodGhpcy5nZXRQdWJsaWNTdGF0ZSgpKTtcbiAgfVxuXG4gIHByaXZhdGUgcmVnaXN0ZXJXaW5kb3dIYW5kbGUoKTogdm9pZCB7XG4gICAgY29uc3Qgc2VsZiA9IHRoaXM7XG4gICAgd2luZG93LmdhbWUgPSB7XG4gICAgICBnZXQgc3RhdGUoKSB7XG4gICAgICAgIHJldHVybiBzZWxmLmdldFB1YmxpY1N0YXRlKCk7XG4gICAgICB9LFxuICAgICAgc2ltKHNlY29uZHM6IG51bWJlcikge1xuICAgICAgICBzZWxmLnNpbShzZWNvbmRzKTtcbiAgICAgIH0sXG4gICAgICBzZXRQaXRjaFNlbWl0b25lKHNlbWl0b25lOiBudW1iZXIpIHtcbiAgICAgICAgc2VsZi5zZXRQaXRjaFNlbWl0b25lKHNlbWl0b25lKTtcbiAgICAgIH0sXG4gICAgICBzZXRDbGlja1RvRHJhZyhlbmFibGVkOiBib29sZWFuKSB7XG4gICAgICAgIHNlbGYuc2V0Q2xpY2tUb0RyYWcoZW5hYmxlZCk7XG4gICAgICB9LFxuICAgICAgc3RhcnRHYW1lKCkge1xuICAgICAgICB2b2lkIHNlbGYuc3RhcnRSdW4oKTtcbiAgICAgIH0sXG4gICAgICBwYXVzZSgpIHtcbiAgICAgICAgc2VsZi5wYXVzZSgpO1xuICAgICAgfSxcbiAgICAgIHJlc3VtZSgpIHtcbiAgICAgICAgc2VsZi5yZXN1bWUoKTtcbiAgICAgIH0sXG4gICAgfTtcbiAgfVxuXG4gIHB1YmxpYyBkaXNwb3NlKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnJhZklkICE9PSBudWxsKSB7XG4gICAgICBjYW5jZWxBbmltYXRpb25GcmFtZSh0aGlzLnJhZklkKTtcbiAgICAgIHRoaXMucmFmSWQgPSBudWxsO1xuICAgIH1cbiAgICB0aGlzLnVuc3Vic2NyaWJlQXV0b1NhdmU/LigpO1xuICAgIHRoaXMucGl0Y2hEZXRlY3Rvci5kaXNwb3NlKCk7XG4gICAgdGhpcy5zb3VuZC5kaXNwb3NlKCk7XG4gIH1cbn1cbiIsICJpbXBvcnQgeyBQaXRjaERldGVjdG9yIH0gZnJvbSAnLi9waXRjaERldGVjdG9yJztcbmltcG9ydCB7IEJJUkRfU01PT1RISU5HX1JBVEUsIHNuYXBUYXJnZXQgfSBmcm9tICcuL2JpcmRDb250cm9sJztcbmltcG9ydCB7IG1pZGlUb05vdGVOYW1lLCBPY3RhdmVSYW5nZSwgUGl0Y2hSZWFkaW5nIH0gZnJvbSAnLi90eXBlcyc7XG5cbi8vIFdpZGUgZGV0ZWN0aW9uIHJhbmdlIChDMlx1MjAxM0M2KS4gVGhlIGdhbWUgaXMgYSBuYXJyb3dlciBzcGVjaWFsIGNhc2Ugb2YgdGhpcy5cbmNvbnN0IFRFU1RfUkFOR0U6IE9jdGF2ZVJhbmdlID0ge1xuICBpZDogJ3Rlc3QnLFxuICBsYWJlbDogJ0MyXHUyMDEzQzYnLFxuICByb290TWlkaTogMzYsXG4gIHRvcE1pZGk6IDg0LFxuICB2b2ljZUhpbnQ6ICdUZXN0Jyxcbn07XG5cbmNvbnN0IFRSQUNFX1NFQ09ORFMgPSA2O1xuLy8gVHJhY2Ugb3BhY2l0eSByZWFjaGVzIDEgb25jZSBjbGFyaXR5IGhhcyBzdGF5ZWQgPj0gQ0xBUklUWV9ISUdIIGZvciBTVVNUQUlOX1NFQy5cbmNvbnN0IENMQVJJVFlfSElHSCA9IDAuOTtcbmNvbnN0IFNVU1RBSU5fU0VDID0gMC4wNTtcbmNvbnN0IE1JTl9PUEFDSVRZID0gMC4yO1xuY29uc3QgTUFSR0lOX1BYID0gMzQ7IC8vIHJpZ2h0IG1hcmdpbiByZXNlcnZlZCBmb3IgdGhlIGJpcmQgZG90XG5cbi8vIE1pcnJvcnMgUGl0Y2hXaW5nR2FtZS51cGRhdGUoKSAoc2VtaXRvbmUgc25hcCwgZ2xpZGUsIGhvbGQsIHNpbmdpbmcgc3RhdGUpIG9uIGFic29sdXRlIHBpdGNoLCB3aXRoIG5vIG9jdGF2ZSBjbGFtcC5cbmNvbnN0IEJJUkRfU0lOR0lOR19IT0xEX1NFQyA9IDAuMjU7XG5jb25zdCBCSVJEX01JTl9EVCA9IDAuMDAxO1xuY29uc3QgQklSRF9NQVhfRFQgPSAwLjA1O1xuY29uc3QgVFJBQ0VfTE9XID0gNDg7IC8vIEMzXG5jb25zdCBUUkFDRV9ISUdIID0gODE7IC8vIEE1XG5cbmludGVyZmFjZSBUcmFjZVNhbXBsZSB7XG4gIHQ6IG51bWJlcjtcbiAgbWlkaTogbnVtYmVyIHwgbnVsbDtcbiAgb3BhY2l0eTogbnVtYmVyO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFBpdGNoVGVzdGVyRWxlbWVudHMge1xuICBub3RlRWw6IEhUTUxFbGVtZW50O1xuICBoekVsOiBIVE1MRWxlbWVudDtcbiAgbGV2ZWxGaWxsOiBIVE1MRWxlbWVudDtcbiAgY2xhcml0eUZpbGw6IEhUTUxFbGVtZW50O1xuICB0dW5lTmVlZGxlOiBIVE1MRWxlbWVudDtcbiAgY2FudmFzOiBIVE1MQ2FudmFzRWxlbWVudDtcbn1cblxuLyoqIExpdmUgcmVhZG91dCBvZiB3aGF0IHRoZSBwaXRjaCBkZXRlY3RvciBoZWFyczogbm90ZSwgSHosIGNlbnRzLCBjbGFyaXR5LCBsZXZlbCBhbmQgYSB0cmFjZS4gKi9cbmV4cG9ydCBjbGFzcyBQaXRjaFRlc3RlciB7XG4gIHByaXZhdGUgcmFmID0gMDtcbiAgcHJpdmF0ZSBzYW1wbGVzOiBUcmFjZVNhbXBsZVtdID0gW107XG4gIHByaXZhdGUgaGlnaFNpbmNlOiBudW1iZXIgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsYXN0RnJhbWVUID0gMDtcbiAgcHJpdmF0ZSBiaXJkOiB7IG1pZGk6IG51bWJlciB8IG51bGw7IHRhcmdldDogbnVtYmVyOyBzaW5naW5nOiBib29sZWFuOyBsYXN0Vm9pY2VUOiBudW1iZXIgfSA9IHtcbiAgICBtaWRpOiBudWxsLFxuICAgIHRhcmdldDogMCxcbiAgICBzaW5naW5nOiBmYWxzZSxcbiAgICBsYXN0Vm9pY2VUOiAtMTAsXG4gIH07XG5cbiAgLy8gTm90ZSBuYW1lIGlzIHNwbGl0IGludG8gZml4ZWQtd2lkdGggc2xvdHMgKGxldHRlciwgYWNjaWRlbnRhbCwgb2N0YXZlKSBzbyB0aGUgbGF5b3V0IG5ldmVyIHNoaWZ0cy5cbiAgcHJpdmF0ZSByZWFkb25seSBsZXR0ZXJFbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTtcbiAgcHJpdmF0ZSByZWFkb25seSBhY2NpZGVudGFsRWwgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7XG4gIHByaXZhdGUgcmVhZG9ubHkgb2N0YXZlRWwgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7XG5cbiAgY29uc3RydWN0b3IoXG4gICAgcHJpdmF0ZSByZWFkb25seSBkZXRlY3RvcjogUGl0Y2hEZXRlY3RvcixcbiAgICBwcml2YXRlIHJlYWRvbmx5IGVsczogUGl0Y2hUZXN0ZXJFbGVtZW50cyxcbiAgKSB7XG4gICAgZm9yIChjb25zdCBbZWwsIGNsc10gb2YgW1xuICAgICAgW3RoaXMubGV0dGVyRWwsICdwdC1zbG90IHB0LXNsb3QtbGV0dGVyJ10sXG4gICAgICBbdGhpcy5hY2NpZGVudGFsRWwsICdwdC1zbG90IHB0LXNsb3QtYWNjJ10sXG4gICAgICBbdGhpcy5vY3RhdmVFbCwgJ3B0LXNsb3QgcHQtc2xvdC1vY3QnXSxcbiAgICBdIGFzIGNvbnN0KSB7XG4gICAgICBlbC5jbGFzc05hbWUgPSBjbHM7XG4gICAgICBlbHMubm90ZUVsLmFwcGVuZENoaWxkKGVsKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHNldE5vdGUobWlkaTogbnVtYmVyIHwgbnVsbCk6IHZvaWQge1xuICAgIGNvbnN0IG0gPSBtaWRpID09PSBudWxsID8gbnVsbCA6IC9eKFtBLUddKSgjPykoLT9cXGQrKSQvLmV4ZWMobWlkaVRvTm90ZU5hbWUobWlkaSkpO1xuICAgIHRoaXMubGV0dGVyRWwudGV4dENvbnRlbnQgPSBtID8gbVsxXSA6ICdcdTIwMTMnO1xuICAgIHRoaXMuYWNjaWRlbnRhbEVsLnRleHRDb250ZW50ID0gbSA/IG1bMl0gOiAnJztcbiAgICB0aGlzLm9jdGF2ZUVsLnRleHRDb250ZW50ID0gbSA/IG1bM10gOiAnJztcbiAgfVxuXG4gIC8vIEZpeGVkLXdpZHRoIFwiMTA0Ni41IEh6XCIgKHJpZ2h0LWFsaWduZWQgaW4gYSBtb25vc3BhY2UgZm9udCkgc28gZGlnaXRzIGRvbid0IGp1bXAgYXJvdW5kLlxuICBwcml2YXRlIHNldEh6KGh6OiBudW1iZXIgfCBudWxsKTogdm9pZCB7XG4gICAgdGhpcy5lbHMuaHpFbC50ZXh0Q29udGVudCA9IGAkeyhoeiA9PT0gbnVsbCA/ICdcdTIwMTMnIDogaHoudG9GaXhlZCgxKSkucGFkU3RhcnQoNil9IEh6YDtcbiAgfVxuXG4gIHB1YmxpYyBpc1J1bm5pbmcoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMucmFmICE9PSAwO1xuICB9XG5cbiAgcHVibGljIHN0YXJ0KCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnJhZikgcmV0dXJuO1xuICAgIHRoaXMuc2FtcGxlcyA9IFtdO1xuICAgIHRoaXMuaGlnaFNpbmNlID0gbnVsbDtcbiAgICB0aGlzLmxhc3RGcmFtZVQgPSBwZXJmb3JtYW5jZS5ub3coKSAvIDEwMDA7XG4gICAgdGhpcy5iaXJkID0geyBtaWRpOiBudWxsLCB0YXJnZXQ6IDAsIHNpbmdpbmc6IGZhbHNlLCBsYXN0Vm9pY2VUOiAtMTAgfTtcbiAgICBjb25zdCB0aWNrID0gKCkgPT4ge1xuICAgICAgdGhpcy5yYWYgPSByZXF1ZXN0QW5pbWF0aW9uRnJhbWUodGljayk7XG4gICAgICB0aGlzLmZyYW1lKHBlcmZvcm1hbmNlLm5vdygpIC8gMTAwMCk7XG4gICAgfTtcbiAgICB0aGlzLnJhZiA9IHJlcXVlc3RBbmltYXRpb25GcmFtZSh0aWNrKTtcbiAgfVxuXG4gIHB1YmxpYyBzdG9wKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnJhZikgY2FuY2VsQW5pbWF0aW9uRnJhbWUodGhpcy5yYWYpO1xuICAgIHRoaXMucmFmID0gMDtcbiAgICB0aGlzLnNhbXBsZXMgPSBbXTtcbiAgICB0aGlzLmhpZ2hTaW5jZSA9IG51bGw7XG4gICAgdGhpcy5zaG93SWRsZSgpO1xuICAgIHRoaXMuZHJhd1RyYWNlKDApO1xuICB9XG5cbiAgcHVibGljIHNob3dJZGxlKCk6IHZvaWQge1xuICAgIHRoaXMuc2V0Tm90ZShudWxsKTtcbiAgICB0aGlzLnNldEh6KG51bGwpO1xuICAgIHRoaXMuZWxzLmxldmVsRmlsbC5zdHlsZS53aWR0aCA9ICcwJSc7XG4gICAgdGhpcy5lbHMuY2xhcml0eUZpbGwuc3R5bGUud2lkdGggPSAnMCUnO1xuICAgIHRoaXMuZWxzLnR1bmVOZWVkbGUuc3R5bGUubGVmdCA9ICc1MCUnO1xuICB9XG5cbiAgcHJpdmF0ZSBzdGVwQmlyZChyZWFkaW5nOiBQaXRjaFJlYWRpbmcgfCBudWxsLCBub3c6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IGR0ID0gTWF0aC5taW4oQklSRF9NQVhfRFQsIE1hdGgubWF4KEJJUkRfTUlOX0RULCBub3cgLSB0aGlzLmxhc3RGcmFtZVQpKTtcbiAgICB0aGlzLmxhc3RGcmFtZVQgPSBub3c7XG4gICAgY29uc3QgYiA9IHRoaXMuYmlyZDtcbiAgICBpZiAocmVhZGluZykge1xuICAgICAgaWYgKGIubWlkaSA9PT0gbnVsbCkge1xuICAgICAgICBiLnRhcmdldCA9IE1hdGgucm91bmQocmVhZGluZy5taWRpKTtcbiAgICAgICAgYi5taWRpID0gYi50YXJnZXQ7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBiLnRhcmdldCA9IHNuYXBUYXJnZXQoYi50YXJnZXQsIHJlYWRpbmcubWlkaSk7XG4gICAgICB9XG4gICAgICBiLnNpbmdpbmcgPSB0cnVlO1xuICAgICAgYi5sYXN0Vm9pY2VUID0gbm93O1xuICAgIH0gZWxzZSBpZiAobm93IC0gYi5sYXN0Vm9pY2VUID4gQklSRF9TSU5HSU5HX0hPTERfU0VDKSB7XG4gICAgICBiLnNpbmdpbmcgPSBmYWxzZTtcbiAgICB9XG4gICAgaWYgKGIubWlkaSAhPT0gbnVsbCkgYi5taWRpICs9IChiLnRhcmdldCAtIGIubWlkaSkgKiAoMSAtIE1hdGguZXhwKC1CSVJEX1NNT09USElOR19SQVRFICogZHQpKTtcbiAgfVxuXG4gIHByaXZhdGUgZnJhbWUobm93OiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCByZWFkaW5nID0gdGhpcy5kZXRlY3Rvci5kZXRlY3QoVEVTVF9SQU5HRSwgbm93KTtcbiAgICB0aGlzLnN0ZXBCaXJkKHJlYWRpbmcsIG5vdyk7XG4gICAgY29uc3QgbGV2ZWwgPSB0aGlzLmRldGVjdG9yLmdldExldmVsKCk7XG4gICAgdGhpcy5lbHMubGV2ZWxGaWxsLnN0eWxlLndpZHRoID0gYCR7TWF0aC5yb3VuZChsZXZlbCAqIDEwMCl9JWA7XG5cbiAgICBpZiAocmVhZGluZyAmJiByZWFkaW5nLmNsYXJpdHkgPj0gQ0xBUklUWV9ISUdIKSB7XG4gICAgICBpZiAodGhpcy5oaWdoU2luY2UgPT09IG51bGwpIHRoaXMuaGlnaFNpbmNlID0gbm93O1xuICAgIH0gZWxzZSB7XG4gICAgICB0aGlzLmhpZ2hTaW5jZSA9IG51bGw7XG4gICAgfVxuICAgIGNvbnN0IGhlbGQgPSB0aGlzLmhpZ2hTaW5jZSA9PT0gbnVsbCA/IDAgOiBub3cgLSB0aGlzLmhpZ2hTaW5jZTtcbiAgICBjb25zdCBvcGFjaXR5ID0gTUlOX09QQUNJVFkgKyAoMSAtIE1JTl9PUEFDSVRZKSAqIE1hdGgubWluKDEsIGhlbGQgLyBTVVNUQUlOX1NFQyk7XG5cbiAgICB0aGlzLnNhbXBsZXMucHVzaCh7IHQ6IG5vdywgbWlkaTogcmVhZGluZyA/IHJlYWRpbmcubWlkaSA6IG51bGwsIG9wYWNpdHkgfSk7XG4gICAgd2hpbGUgKHRoaXMuc2FtcGxlcy5sZW5ndGggJiYgbm93IC0gdGhpcy5zYW1wbGVzWzBdLnQgPiBUUkFDRV9TRUNPTkRTKSB0aGlzLnNhbXBsZXMuc2hpZnQoKTtcblxuICAgIGlmIChyZWFkaW5nKSB7XG4gICAgICBjb25zdCByb3VuZGVkID0gTWF0aC5yb3VuZChyZWFkaW5nLm1pZGkpO1xuICAgICAgY29uc3QgY2VudHMgPSBNYXRoLnJvdW5kKChyZWFkaW5nLm1pZGkgLSByb3VuZGVkKSAqIDEwMCk7XG4gICAgICB0aGlzLnNldE5vdGUocmVhZGluZy5taWRpKTtcbiAgICAgIHRoaXMuc2V0SHoocmVhZGluZy5mcmVxdWVuY3kpO1xuICAgICAgdGhpcy5lbHMuY2xhcml0eUZpbGwuc3R5bGUud2lkdGggPSBgJHtNYXRoLnJvdW5kKHJlYWRpbmcuY2xhcml0eSAqIDEwMCl9JWA7XG4gICAgICB0aGlzLmVscy50dW5lTmVlZGxlLnN0eWxlLmxlZnQgPSBgJHs1MCArIE1hdGgubWF4KC01MCwgTWF0aC5taW4oNTAsIGNlbnRzKSl9JWA7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMuc2V0Tm90ZShudWxsKTtcbiAgICAgIHRoaXMuc2V0SHoobnVsbCk7XG4gICAgICB0aGlzLmVscy5jbGFyaXR5RmlsbC5zdHlsZS53aWR0aCA9ICcwJSc7XG4gICAgICB0aGlzLmVscy50dW5lTmVlZGxlLnN0eWxlLmxlZnQgPSAnNTAlJztcbiAgICB9XG4gICAgdGhpcy5kcmF3VHJhY2Uobm93KTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd1RyYWNlKG5vdzogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3QgY2FudmFzID0gdGhpcy5lbHMuY2FudmFzO1xuICAgIGNvbnN0IGRwciA9IHdpbmRvdy5kZXZpY2VQaXhlbFJhdGlvIHx8IDE7XG4gICAgY29uc3QgdyA9IE1hdGgubWF4KDEsIE1hdGgucm91bmQoY2FudmFzLmNsaWVudFdpZHRoICogZHByKSk7XG4gICAgY29uc3QgaCA9IE1hdGgubWF4KDEsIE1hdGgucm91bmQoY2FudmFzLmNsaWVudEhlaWdodCAqIGRwcikpO1xuICAgIGlmIChjYW52YXMud2lkdGggIT09IHcgfHwgY2FudmFzLmhlaWdodCAhPT0gaCkge1xuICAgICAgY2FudmFzLndpZHRoID0gdztcbiAgICAgIGNhbnZhcy5oZWlnaHQgPSBoO1xuICAgIH1cbiAgICBjb25zdCBjdHggPSBjYW52YXMuZ2V0Q29udGV4dCgnMmQnKTtcbiAgICBpZiAoIWN0eCkgcmV0dXJuO1xuICAgIGN0eC5jbGVhclJlY3QoMCwgMCwgdywgaCk7XG5cbiAgICAvLyBGaXhlZCBzY2FsZTogc2VtaXRvbmUgbGluZXMsIHRoaWNrZXIgbGluZSArIGxhYmVsIGF0IGVhY2ggQyAod2hlcmUgdGhlIG9jdGF2ZSBudW1iZXIgY2hhbmdlcykuXG4gICAgY29uc3QgeSA9IChtaWRpOiBudW1iZXIpID0+IGggLSAoKG1pZGkgLSAoVFJBQ0VfTE9XIC0gMC41KSkgLyAoVFJBQ0VfSElHSCAtIFRSQUNFX0xPVyArIDEpKSAqIGg7XG4gICAgY3R4LmZvbnQgPSBgYm9sZCAke01hdGgucm91bmQoMTIgKiBkcHIpfXB4IHN5c3RlbS11aSwgc2Fucy1zZXJpZmA7XG4gICAgY3R4LnRleHRCYXNlbGluZSA9ICdib3R0b20nO1xuICAgIGZvciAobGV0IG0gPSBUUkFDRV9MT1c7IG0gPD0gVFJBQ0VfSElHSDsgbSsrKSB7XG4gICAgICBjb25zdCBpc0MgPSBtICUgMTIgPT09IDA7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBpc0MgPyAnIzdERDNGQycgOiAnI0UwRjJGRSc7XG4gICAgICBjdHgubGluZVdpZHRoID0gKGlzQyA/IDIgOiAxKSAqIGRwcjtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5tb3ZlVG8oMCwgeShtKSk7XG4gICAgICBjdHgubGluZVRvKHcsIHkobSkpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgaWYgKGlzQykge1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gJyMwMzY5QTEnO1xuICAgICAgICBjdHguZmlsbFRleHQobWlkaVRvTm90ZU5hbWUobSksIDYgKiBkcHIsIHkobSkgLSAzICogZHByKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICBjb25zdCBwbG90UmlnaHQgPSB3IC0gTUFSR0lOX1BYICogZHByO1xuICAgIGNvbnN0IHhPZiA9ICh0OiBudW1iZXIpID0+IHBsb3RSaWdodCAtICgobm93IC0gdCkgLyBUUkFDRV9TRUNPTkRTKSAqIHBsb3RSaWdodDtcbiAgICBjb25zdCBjbGFtcFkgPSAodjogbnVtYmVyKSA9PiBNYXRoLm1heCgwLCBNYXRoLm1pbihoLCB2KSk7XG5cbiAgICAvLyBUcmFjZTogb3BhY2l0eSByYW1wcyB0byAxIGFmdGVyIGNsYXJpdHkgc3RheXMgaGlnaCBmb3IgU1VTVEFJTl9TRUMsIHNvIHNoYWt5IGRldGVjdGlvbnMgbG9vayBmYWludC5cbiAgICBjdHgubGluZVdpZHRoID0gMi41ICogZHByO1xuICAgIGN0eC5saW5lSm9pbiA9ICdyb3VuZCc7XG4gICAgY3R4LmxpbmVDYXAgPSAncm91bmQnO1xuICAgIGZvciAobGV0IGkgPSAxOyBpIDwgdGhpcy5zYW1wbGVzLmxlbmd0aDsgaSsrKSB7XG4gICAgICBjb25zdCBwcmV2ID0gdGhpcy5zYW1wbGVzW2kgLSAxXTtcbiAgICAgIGNvbnN0IGN1ciA9IHRoaXMuc2FtcGxlc1tpXTtcbiAgICAgIGlmIChwcmV2Lm1pZGkgPT09IG51bGwgfHwgY3VyLm1pZGkgPT09IG51bGwpIGNvbnRpbnVlO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gYHJnYmEoMiwgMTMyLCAxOTksICR7Y3VyLm9wYWNpdHkudG9GaXhlZCgyKX0pYDtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5tb3ZlVG8oeE9mKHByZXYudCksIGNsYW1wWSh5KHByZXYubWlkaSkpKTtcbiAgICAgIGN0eC5saW5lVG8oeE9mKGN1ci50KSwgY2xhbXBZKHkoY3VyLm1pZGkpKSk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgfVxuXG4gICAgLy8gQmlyZCBkb3QgaW4gdGhlIHJpZ2h0IG1hcmdpbjogd2hlcmUgdGhlIGJpcmQgd291bGQgYmUsIGZpbGxlZCB3aGlsZSBcInNpbmdpbmdcIiwgaG9sbG93IHdoZW4gaWRsZS5cbiAgICBpZiAodGhpcy5yYWYgIT09IDAgJiYgdGhpcy5iaXJkLm1pZGkgIT09IG51bGwpIHtcbiAgICAgIGNvbnN0IGJpcmRNaWRpID0gdGhpcy5iaXJkLm1pZGk7XG4gICAgICBjb25zdCBjeCA9IHBsb3RSaWdodCArIChNQVJHSU5fUFggKiBkcHIpIC8gMjtcbiAgICAgIGNvbnN0IGN5ID0gY2xhbXBZKHkoYmlyZE1pZGkpKTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoY3gsIGN5LCA3ICogZHByLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBpZiAodGhpcy5iaXJkLnNpbmdpbmcpIHtcbiAgICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjRjk3MzE2JztcbiAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSAyLjUgKiBkcHI7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjRjk3MzE2JztcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgfVxuICAgIH1cblxuICB9XG59XG4iLCAiaW1wb3J0IHsgUGl0Y2hXaW5nR2FtZSB9IGZyb20gJy4vZ2FtZSc7XG5pbXBvcnQgeyBQaXRjaFRlc3RlciB9IGZyb20gJy4vcGl0Y2hUZXN0ZXInO1xuaW1wb3J0IHsgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbiB9IGZyb20gJy4vc291bmQnO1xuaW1wb3J0IHsgR2FtZVB1YmxpY1N0YXRlLCBNaWNCbG9ja1JlYXNvbiwgTWljU3RhdHVzLCBPQ1RBVkVfUkFOR0VTIH0gZnJvbSAnLi90eXBlcyc7XG5cbmZ1bmN0aW9uIGJ5SWQ8VCBleHRlbmRzIEhUTUxFbGVtZW50PihpZDogc3RyaW5nKTogVCB7XG4gIGNvbnN0IGVsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoaWQpO1xuICBpZiAoIWVsKSB7XG4gICAgdGhyb3cgbmV3IEVycm9yKGBNaXNzaW5nIHJlcXVpcmVkIERPTSBlbGVtZW50ICMke2lkfWApO1xuICB9XG4gIHJldHVybiBlbCBhcyBUO1xufVxuXG5mdW5jdGlvbiBmb3JtYXRNaWNTdGF0dXMoXG4gIHN0YXR1czogTWljU3RhdHVzLFxuICBtaWNFcnJvcjogc3RyaW5nLFxuICByZWFzb246IE1pY0Jsb2NrUmVhc29uLFxuKTogeyBodWRUZXh0OiBzdHJpbmc7IHRpdGxlVGV4dDogc3RyaW5nOyBoZWxwVGV4dDogc3RyaW5nOyB0b25lOiBzdHJpbmcgfSB7XG4gIHN3aXRjaCAoc3RhdHVzKSB7XG4gICAgY2FzZSAnYWN0aXZlJzpcbiAgICAgIHJldHVybiB7XG4gICAgICAgIGh1ZFRleHQ6ICdNaWM6IExpc3RlbmluZycsXG4gICAgICAgIHRpdGxlVGV4dDogJ01pYzogQWN0aXZlIFx1MjAxNCByZWFkeSB0byBzaW5nIScsXG4gICAgICAgIGhlbHBUZXh0OiAnJyxcbiAgICAgICAgdG9uZTogJ2FjdGl2ZScsXG4gICAgICB9O1xuICAgIGNhc2UgJ3JlcXVlc3RpbmcnOlxuICAgICAgcmV0dXJuIHtcbiAgICAgICAgaHVkVGV4dDogJ01pYzogV2FpdGluZyBmb3IgcGVybWlzc2lvbi4uLicsXG4gICAgICAgIHRpdGxlVGV4dDogJ01pYzogV2FpdGluZyBmb3IgcGVybWlzc2lvbi4uLicsXG4gICAgICAgIGhlbHBUZXh0OiAnJyxcbiAgICAgICAgdG9uZTogJ3BlbmRpbmcnLFxuICAgICAgfTtcbiAgICBjYXNlICdkZW5pZWQnOlxuICAgIGNhc2UgJ3VuYXZhaWxhYmxlJzoge1xuICAgICAgc3dpdGNoIChyZWFzb24pIHtcbiAgICAgICAgY2FzZSAnb3BhcXVlX29yaWdpbic6XG4gICAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICAgIGh1ZFRleHQ6ICdNaWM6IEJsb2NrZWQgYnkgZnJhbWUnLFxuICAgICAgICAgICAgdGl0bGVUZXh0OiAnTWljOiBCbG9ja2VkIGJ5IHNhbmRib3hlZCBmcmFtZScsXG4gICAgICAgICAgICBoZWxwVGV4dDpcbiAgICAgICAgICAgICAgJ0Nocm9tZSBibG9ja3MgbWljcm9waG9uZSBhY2Nlc3MgaW5zaWRlIGEgc2FuZGJveGVkL29wYXF1ZSBmcmFtZSBldmVuIHdoZW4gbWljIGlzIGFsbG93ZWQgaW4gYnJvd3NlciBzZXR0aW5ncy4gT3BlbiBvbiBhIHN0YW5kYWxvbmUgSFRUUFMgb3IgbG9jYWxob3N0IHBhZ2UgdG8gc2luZywgb3IgdXNlIERlYnVnIFx1MjE5MiBDbGljayB0byBEcmFnIGluIFNldHRpbmdzLicsXG4gICAgICAgICAgICB0b25lOiAnd2FybicsXG4gICAgICAgICAgfTtcbiAgICAgICAgY2FzZSAnaW5zZWN1cmVfY29udGV4dCc6XG4gICAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICAgIGh1ZFRleHQ6ICdNaWM6IEhUVFBTIHJlcXVpcmVkJyxcbiAgICAgICAgICAgIHRpdGxlVGV4dDogJ01pYzogSFRUUFMgcmVxdWlyZWQnLFxuICAgICAgICAgICAgaGVscFRleHQ6XG4gICAgICAgICAgICAgICdZb3VyIGJyb3dzZXIgcmVxdWlyZXMgYSBzZWN1cmUgSFRUUFMgKG9yIGxvY2FsaG9zdCkgcGFnZSBmb3IgbWljcm9waG9uZSBhY2Nlc3MuIE9wZW4gb3ZlciBIVFRQUyB0byBzaW5nLCBvciB1c2UgRGVidWcgXHUyMTkyIENsaWNrIHRvIERyYWcgaW4gU2V0dGluZ3MuJyxcbiAgICAgICAgICAgIHRvbmU6ICd3YXJuJyxcbiAgICAgICAgICB9O1xuICAgICAgICBjYXNlICdwZXJtaXNzaW9uc19wb2xpY3knOlxuICAgICAgICAgIHJldHVybiB7XG4gICAgICAgICAgICBodWRUZXh0OiAnTWljOiBCbG9ja2VkIGJ5IGZyYW1lJyxcbiAgICAgICAgICAgIHRpdGxlVGV4dDogJ01pYzogQmxvY2tlZCBieSBob3N0IGZyYW1lIHBvbGljeScsXG4gICAgICAgICAgICBoZWxwVGV4dDpcbiAgICAgICAgICAgICAgJ1RoZSBlbWJlZGRpbmcgcGFnZSBkb2VzIG5vdCBhbGxvdyBtaWNyb3Bob25lIGFjY2VzcyBpbiB0aGlzIGZyYW1lLiBPcGVuIHRoZSBnYW1lIHN0YW5kYWxvbmUgdG8gc2luZywgb3IgdXNlIERlYnVnIFx1MjE5MiBDbGljayB0byBEcmFnIGluIFNldHRpbmdzLicsXG4gICAgICAgICAgICB0b25lOiAnd2FybicsXG4gICAgICAgICAgfTtcbiAgICAgICAgY2FzZSAnYXVkaW9fc2Vzc2lvbic6XG4gICAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICAgIGh1ZFRleHQ6ICdNaWM6IEF1ZGlvIHNlc3Npb24gYmxvY2tlZCcsXG4gICAgICAgICAgICB0aXRsZVRleHQ6ICdNaWM6IEJsb2NrZWQgYnkgbW9iaWxlIGF1ZGlvIHNlc3Npb24nLFxuICAgICAgICAgICAgaGVscFRleHQ6XG4gICAgICAgICAgICAgICdUaGlzIG1vYmlsZSBicm93c2VyIG9yIGFwcCBhdWRpbyBzZXNzaW9uIGJsb2NrcyBtaWNyb3Bob25lIGNhcHR1cmUgaW5zaWRlIHRoaXMgdmlldy4gT3BlbiBkaXJlY3RseSBpbiBTYWZhcmkvQ2hyb21lIHRvIHNpbmcsIG9yIHVzZSBEZWJ1ZyBcdTIxOTIgQ2xpY2sgdG8gRHJhZyBpbiBTZXR0aW5ncy4nLFxuICAgICAgICAgICAgdG9uZTogJ3dhcm4nLFxuICAgICAgICAgIH07XG4gICAgICAgIGNhc2UgJ3Blcm1pc3Npb25fZGVuaWVkJzpcbiAgICAgICAgICByZXR1cm4ge1xuICAgICAgICAgICAgaHVkVGV4dDogJ01pYzogUGVybWlzc2lvbiBibG9ja2VkJyxcbiAgICAgICAgICAgIHRpdGxlVGV4dDogJ01pYzogUGVybWlzc2lvbiBibG9ja2VkIFx1MjAxNCB0YXAgdG8gcmV0cnknLFxuICAgICAgICAgICAgaGVscFRleHQ6XG4gICAgICAgICAgICAgICdBbGxvdyBtaWNyb3Bob25lIGFjY2VzcyBpbiB5b3VyIGJyb3dzZXIgc2l0ZSBzZXR0aW5ncyBhbmQgdGFwIGFib3ZlIHRvIHJldHJ5LCBvciB1c2UgRGVidWcgXHUyMTkyIENsaWNrIHRvIERyYWcgaW4gU2V0dGluZ3MuJyxcbiAgICAgICAgICAgIHRvbmU6ICd3YXJuJyxcbiAgICAgICAgICB9O1xuICAgICAgICBjYXNlICdub3RfZm91bmQnOlxuICAgICAgICAgIHJldHVybiB7XG4gICAgICAgICAgICBodWRUZXh0OiAnTWljOiBOb3QgZm91bmQnLFxuICAgICAgICAgICAgdGl0bGVUZXh0OiAnTWljOiBObyBtaWNyb3Bob25lIGZvdW5kIFx1MjAxNCB0YXAgdG8gcmV0cnknLFxuICAgICAgICAgICAgaGVscFRleHQ6XG4gICAgICAgICAgICAgICdDb25uZWN0IGEgbWljcm9waG9uZSBhbmQgdGFwIGFib3ZlIHRvIHJldHJ5LCBvciB1c2UgRGVidWcgXHUyMTkyIENsaWNrIHRvIERyYWcgaW4gU2V0dGluZ3MuJyxcbiAgICAgICAgICAgIHRvbmU6ICd3YXJuJyxcbiAgICAgICAgICB9O1xuICAgICAgICBjYXNlICdidXN5JzpcbiAgICAgICAgICByZXR1cm4ge1xuICAgICAgICAgICAgaHVkVGV4dDogJ01pYzogQnVzeScsXG4gICAgICAgICAgICB0aXRsZVRleHQ6ICdNaWM6IEJ1c3kgaW4gYW5vdGhlciBhcHAgXHUyMDE0IHRhcCB0byByZXRyeScsXG4gICAgICAgICAgICBoZWxwVGV4dDpcbiAgICAgICAgICAgICAgJ0Nsb3NlIG90aGVyIGFwcHMgdXNpbmcgeW91ciBtaWNyb3Bob25lIGFuZCB0YXAgYWJvdmUgdG8gcmV0cnksIG9yIHVzZSBEZWJ1ZyBcdTIxOTIgQ2xpY2sgdG8gRHJhZyBpbiBTZXR0aW5ncy4nLFxuICAgICAgICAgICAgdG9uZTogJ3dhcm4nLFxuICAgICAgICAgIH07XG4gICAgICAgIGRlZmF1bHQ6IHtcbiAgICAgICAgICBjb25zdCBkZXRhaWwgPSBtaWNFcnJvciA/IGAgKCR7bWljRXJyb3J9KWAgOiAnJztcbiAgICAgICAgICByZXR1cm4ge1xuICAgICAgICAgICAgaHVkVGV4dDogYE1pYzogVW5hdmFpbGFibGUke2RldGFpbH1gLFxuICAgICAgICAgICAgdGl0bGVUZXh0OiBgTWljOiBVbmF2YWlsYWJsZSR7ZGV0YWlsfSBcdTIwMTQgdGFwIHRvIHJldHJ5YCxcbiAgICAgICAgICAgIGhlbHBUZXh0OlxuICAgICAgICAgICAgICAnTWljcm9waG9uZSBjYXB0dXJlIGlzIHVuYXZhaWxhYmxlIGluIHRoaXMgYnJvd3NlciBjb250ZXh0LiBZb3UgY2FuIHN0aWxsIHBsYXkgdXNpbmcgRGVidWcgXHUyMTkyIENsaWNrIHRvIERyYWcgaW4gU2V0dGluZ3MuJyxcbiAgICAgICAgICAgIHRvbmU6ICd3YXJuJyxcbiAgICAgICAgICB9O1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuICAgIGRlZmF1bHQ6IHtcbiAgICAgIGNvbnN0IGRldGFpbCA9IG1pY0Vycm9yID8gYCAoJHttaWNFcnJvcn0pYCA6ICcnO1xuICAgICAgcmV0dXJuIHtcbiAgICAgICAgaHVkVGV4dDogJ01pYzogT2ZmJyxcbiAgICAgICAgdGl0bGVUZXh0OiBkZXRhaWwgPyBgTWljOiBPZmYke2RldGFpbH0gXHUyMDE0IHRhcCB0byBlbmFibGVgIDogJ1RhcCB0byBFbmFibGUgTWljcm9waG9uZScsXG4gICAgICAgIGhlbHBUZXh0OiAnJyxcbiAgICAgICAgdG9uZTogZGV0YWlsID8gJ3dhcm4nIDogJ2lkbGUnLFxuICAgICAgfTtcbiAgICB9XG4gIH1cbn1cblxuYXN5bmMgZnVuY3Rpb24gYm9vdHN0cmFwKCk6IFByb21pc2U8dm9pZD4ge1xuICBlbnN1cmVQbGF5QW5kUmVjb3JkQXVkaW9TZXNzaW9uKCk7XG4gIGlmIChkb2N1bWVudC5mb250cyAmJiBkb2N1bWVudC5mb250cy5yZWFkeSkge1xuICAgIGF3YWl0IGRvY3VtZW50LmZvbnRzLnJlYWR5LmNhdGNoKCgpID0+IHt9KTtcbiAgfVxuXG4gIGNvbnN0IGNhbnZhcyA9IGJ5SWQ8SFRNTENhbnZhc0VsZW1lbnQ+KCdnYW1lLWNhbnZhcycpO1xuICBjb25zdCB0aXRsZU92ZXJsYXkgPSBieUlkPEhUTUxEaXZFbGVtZW50PigndGl0bGUtb3ZlcmxheScpO1xuICBjb25zdCBnYW1lb3Zlck92ZXJsYXkgPSBieUlkPEhUTUxEaXZFbGVtZW50PignZ2FtZW92ZXItb3ZlcmxheScpO1xuICBjb25zdCBzZXR0aW5nc092ZXJsYXkgPSBieUlkPEhUTUxEaXZFbGVtZW50Pignc2V0dGluZ3Mtb3ZlcmxheScpO1xuICBjb25zdCBodWRCYXIgPSBieUlkPEhUTUxEaXZFbGVtZW50PignaHVkLWJhcicpO1xuICBjb25zdCBvY3RhdmVHcmlkID0gYnlJZDxIVE1MRGl2RWxlbWVudD4oJ29jdGF2ZS1ncmlkJyk7XG4gIGNvbnN0IHRpdGxlTWljQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ3RpdGxlLW1pYy1idG4nKTtcbiAgY29uc3QgdGl0bGVNaWNUZXh0ID0gYnlJZDxIVE1MU3BhbkVsZW1lbnQ+KCd0aXRsZS1taWMtdGV4dCcpO1xuICBjb25zdCBtaWNIZWxwQm94ID0gYnlJZDxIVE1MRGl2RWxlbWVudD4oJ21pYy1oZWxwLWJveCcpO1xuICBjb25zdCBtaWNIZWxwVGV4dCA9IGJ5SWQ8SFRNTFBhcmFncmFwaEVsZW1lbnQ+KCdtaWMtaGVscC10ZXh0Jyk7XG4gIGNvbnN0IG1pY0hlbHBEcmFnQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ21pYy1oZWxwLWRyYWctYnRuJyk7XG4gIGNvbnN0IG1pY0hlbHBTZXR0aW5nc0J0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdtaWMtaGVscC1zZXR0aW5ncy1idG4nKTtcbiAgY29uc3QgdGl0bGVTZXR0aW5nc0J0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCd0aXRsZS1zZXR0aW5ncy1idG4nKTtcbiAgY29uc3QgcGF1c2VCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PigncGF1c2UtYnRuJyk7XG4gIGNvbnN0IHRvZ2dsZU5vdGVSYWlsQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ3RvZ2dsZS1ub3RlLXJhaWwtYnRuJyk7XG4gIGNvbnN0IHRvZ2dsZUNsaWNrRHJhZ0J0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCd0b2dnbGUtY2xpY2stZHJhZy1idG4nKTtcbiAgY29uc3Qgc2V0dGluZ3NDbG9zZUJ0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdzZXR0aW5ncy1jbG9zZS1idG4nKTtcbiAgY29uc3Qgc3RhcnRCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50Pignc3RhcnQtYnRuJyk7XG4gIGNvbnN0IHJlc3RhcnRCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PigncmVzdGFydC1idG4nKTtcbiAgY29uc3QgaG9tZUJ0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdob21lLWJ0bicpO1xuICBjb25zdCBtaWNCYWRnZSA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdtaWMtYmFkZ2UnKTtcbiAgY29uc3QgbWljQmFkZ2VUZXh0ID0gYnlJZDxIVE1MU3BhbkVsZW1lbnQ+KCdtaWMtYmFkZ2UtdGV4dCcpO1xuICBjb25zdCB0aXRsZUJlc3QgPSBieUlkPEhUTUxEaXZFbGVtZW50PigndGl0bGUtYmVzdCcpO1xuICBjb25zdCBmaW5hbFNjb3JlRWwgPSBieUlkPEhUTUxTcGFuRWxlbWVudD4oJ2ZpbmFsLXNjb3JlJyk7XG4gIGNvbnN0IGJlc3RTY29yZUVsID0gYnlJZDxIVE1MU3BhbkVsZW1lbnQ+KCdiZXN0LXNjb3JlJyk7XG4gIGNvbnN0IGdhbWVvdmVyT2N0YXZlRWwgPSBieUlkPEhUTUxTcGFuRWxlbWVudD4oJ2dhbWVvdmVyLW9jdGF2ZScpO1xuXG4gIGNvbnN0IHB0VG9nZ2xlQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ3B0LXRvZ2dsZS1idG4nKTtcbiAgY29uc3QgcHRCYWNrQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ3B0LWJhY2stYnRuJyk7XG4gIGNvbnN0IG9wZW5QaXRjaFRlc3RCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50Pignb3Blbi1waXRjaC10ZXN0LWJ0bicpO1xuICBjb25zdCBwaXRjaFRlc3RPdmVybGF5ID0gYnlJZDxIVE1MRGl2RWxlbWVudD4oJ3BpdGNodGVzdC1vdmVybGF5Jyk7XG5cbiAgY29uc3Qgb2N0YXZlQnV0dG9ucyA9IG5ldyBNYXA8c3RyaW5nLCBIVE1MQnV0dG9uRWxlbWVudD4oKTtcbiAgbGV0IHNldHRpbmdzT3BlbiA9IGZhbHNlO1xuICBsZXQgcGl0Y2hUZXN0T3BlbiA9IGZhbHNlO1xuICBsZXQgdXNlclBhdXNlZCA9IGZhbHNlO1xuICBsZXQgcGF1c2VkRm9yU2V0dGluZ3MgPSBmYWxzZTtcblxuICAvLyBCdWlsZCBxdWljay10YXAgb2N0YXZlIHNlbGVjdG9yIHBpbGxzXG4gIGZvciAoY29uc3Qgb2N0IG9mIE9DVEFWRV9SQU5HRVMpIHtcbiAgICBjb25zdCBidG4gPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTtcbiAgICBidG4udHlwZSA9ICdidXR0b24nO1xuICAgIGJ0bi5jbGFzc05hbWUgPSAnb2N0YXZlLXBpbGwnO1xuICAgIGJ0bi5kYXRhc2V0Lm9jdGF2ZUlkID0gb2N0LmlkO1xuICAgIGJ0bi5pbm5lckhUTUwgPSBgPHNwYW4gY2xhc3M9XCJvY3RhdmUtbm90ZXNcIj4ke29jdC5sYWJlbH08L3NwYW4+PHNwYW4gY2xhc3M9XCJvY3RhdmUtaGludFwiPiR7b2N0LnZvaWNlSGludH08L3NwYW4+YDtcbiAgICBvY3RhdmVHcmlkLmFwcGVuZENoaWxkKGJ0bik7XG4gICAgb2N0YXZlQnV0dG9ucy5zZXQob2N0LmlkLCBidG4pO1xuICB9XG5cbiAgY29uc3QgdXBkYXRlVWkgPSAoc3RhdGU6IEdhbWVQdWJsaWNTdGF0ZSkgPT4ge1xuXG4gICAgdGl0bGVPdmVybGF5LmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsIHN0YXRlLnNjcmVlbiAhPT0gJ3RpdGxlJyB8fCBzZXR0aW5nc09wZW4pO1xuICAgIGdhbWVvdmVyT3ZlcmxheS5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCBzdGF0ZS5zY3JlZW4gIT09ICdnYW1lb3ZlcicgfHwgc2V0dGluZ3NPcGVuKTtcbiAgICBzZXR0aW5nc092ZXJsYXkuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgIXNldHRpbmdzT3BlbiB8fCBwaXRjaFRlc3RPcGVuKTtcbiAgICBwaXRjaFRlc3RPdmVybGF5LmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsICFzZXR0aW5nc09wZW4gfHwgIXBpdGNoVGVzdE9wZW4pO1xuICAgIGh1ZEJhci5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCBzdGF0ZS5zY3JlZW4gPT09ICd0aXRsZScpO1xuXG4gICAgY29uc3QgaW5SdW4gPSBzdGF0ZS5zY3JlZW4gPT09ICdjb3VudGRvd24nIHx8IHN0YXRlLnNjcmVlbiA9PT0gJ3BsYXlpbmcnO1xuICAgIHBhdXNlQnRuLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsICFpblJ1biB8fCBzZXR0aW5nc09wZW4pO1xuICAgIGlmICghaW5SdW4gJiYgdXNlclBhdXNlZCkge1xuICAgICAgdXNlclBhdXNlZCA9IGZhbHNlO1xuICAgICAgcGF1c2VCdG4uaW5uZXJIVE1MID0gUEFVU0VfSUNPTjtcbiAgICAgIHBhdXNlQnRuLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsICdQYXVzZScpO1xuICAgIH1cblxuICAgIC8vIFN5bmMgYWN0aXZlIG9jdGF2ZSBwaWxsXG4gICAgZm9yIChjb25zdCBbaWQsIGJ0bl0gb2Ygb2N0YXZlQnV0dG9ucykge1xuICAgICAgY29uc3QgYWN0aXZlID0gaWQgPT09IHN0YXRlLm9jdGF2ZUlkO1xuICAgICAgYnRuLmNsYXNzTGlzdC50b2dnbGUoJ3NlbGVjdGVkJywgYWN0aXZlKTtcbiAgICAgIGJ0bi5zZXRBdHRyaWJ1dGUoJ2FyaWEtcHJlc3NlZCcsIGFjdGl2ZSA/ICd0cnVlJyA6ICdmYWxzZScpO1xuICAgIH1cblxuICAgIC8vIEJlc3Qgc2NvcmUgYmFkZ2Ugb24gdGl0bGVcbiAgICBpZiAoc3RhdGUuaGlnaFNjb3JlID4gMCkge1xuICAgICAgdGl0bGVCZXN0LnRleHRDb250ZW50ID0gYEJlc3QgU2NvcmU6ICR7c3RhdGUuaGlnaFNjb3JlfWA7XG4gICAgICB0aXRsZUJlc3QuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRpdGxlQmVzdC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICB9XG5cbiAgICAvLyBHYW1lIG92ZXIgc3RhdHNcbiAgICBmaW5hbFNjb3JlRWwudGV4dENvbnRlbnQgPSBTdHJpbmcoc3RhdGUuc2NvcmUpO1xuICAgIGJlc3RTY29yZUVsLnRleHRDb250ZW50ID0gU3RyaW5nKHN0YXRlLmhpZ2hTY29yZSk7XG4gICAgZ2FtZW92ZXJPY3RhdmVFbC50ZXh0Q29udGVudCA9IHN0YXRlLm9jdGF2ZUlkLnJlcGxhY2UoJy0nLCAnXHUyMDEzJyk7XG5cbiAgICAvLyBTZXR0aW5ncyB0b2dnbGVzXG4gICAgdG9nZ2xlTm90ZVJhaWxCdG4udGV4dENvbnRlbnQgPSBzdGF0ZS5zaG93Tm90ZVJhaWwgPyAnT04nIDogJ09GRic7XG4gICAgdG9nZ2xlTm90ZVJhaWxCdG4uc2V0QXR0cmlidXRlKCdhcmlhLXByZXNzZWQnLCBzdGF0ZS5zaG93Tm90ZVJhaWwgPyAndHJ1ZScgOiAnZmFsc2UnKTtcblxuICAgIHRvZ2dsZUNsaWNrRHJhZ0J0bi50ZXh0Q29udGVudCA9IHN0YXRlLmNsaWNrVG9EcmFnID8gJ09OJyA6ICdPRkYnO1xuICAgIHRvZ2dsZUNsaWNrRHJhZ0J0bi5zZXRBdHRyaWJ1dGUoJ2FyaWEtcHJlc3NlZCcsIHN0YXRlLmNsaWNrVG9EcmFnID8gJ3RydWUnIDogJ2ZhbHNlJyk7XG5cbiAgICAvLyBNaWMgc3RhdHVzIGJ1dHRvbiAodGl0bGUpIGFuZCBIVUQgYmFkZ2VcbiAgICBjb25zdCBtaWNSZWFkeSA9IHN0YXRlLm1pY1N0YXR1cyA9PT0gJ2FjdGl2ZSc7XG4gICAgY29uc3QgY2FuU3RhcnQgPSBzdGF0ZS5jbGlja1RvRHJhZyB8fCBtaWNSZWFkeTtcblxuICAgIGlmIChzdGF0ZS5jbGlja1RvRHJhZykge1xuICAgICAgdGl0bGVNaWNUZXh0LnRleHRDb250ZW50ID0gJ0RlYnVnOiBDbGljayB0byBEcmFnIChNaWMgT3ZlcnJpZGRlbiknO1xuICAgICAgdGl0bGVNaWNCdG4uZGF0YXNldC50b25lID0gJ2FjdGl2ZSc7XG4gICAgICBtaWNCYWRnZVRleHQudGV4dENvbnRlbnQgPSAnRGVidWc6IENsaWNrIHRvIERyYWcnO1xuICAgICAgbWljQmFkZ2UuZGF0YXNldC50b25lID0gJ2FjdGl2ZSc7XG4gICAgICBtaWNIZWxwQm94LmNsYXNzTGlzdC5hZGQoJ2hpZGRlbicpO1xuICAgIH0gZWxzZSB7XG4gICAgICBjb25zdCBpbmZvID0gZm9ybWF0TWljU3RhdHVzKHN0YXRlLm1pY1N0YXR1cywgc3RhdGUubWljRXJyb3IsIHN0YXRlLm1pY0Jsb2NrUmVhc29uKTtcbiAgICAgIHRpdGxlTWljVGV4dC50ZXh0Q29udGVudCA9IGluZm8udGl0bGVUZXh0O1xuICAgICAgdGl0bGVNaWNCdG4uZGF0YXNldC50b25lID0gaW5mby50b25lO1xuICAgICAgbWljQmFkZ2VUZXh0LnRleHRDb250ZW50ID0gaW5mby5odWRUZXh0O1xuICAgICAgbWljQmFkZ2UuZGF0YXNldC50b25lID0gaW5mby50b25lO1xuICAgICAgaWYgKGluZm8uaGVscFRleHQpIHtcbiAgICAgICAgbWljSGVscFRleHQudGV4dENvbnRlbnQgPSBpbmZvLmhlbHBUZXh0O1xuICAgICAgICBtaWNIZWxwQm94LmNsYXNzTGlzdC5yZW1vdmUoJ2hpZGRlbicpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgbWljSGVscEJveC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBUaGUgbGV2ZWwgbWV0ZXIgb24gdGhlIGNhbnZhcyByZXBsYWNlcyB0aGUgXCJNaWM6IExpc3RlbmluZ1wiIHBpbGw7IGtlZXAgdGhlIHBpbGwgZm9yIGVycm9ycy9yZXRyeS5cbiAgICBtaWNCYWRnZS5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCBtaWNSZWFkeSAmJiAhc3RhdGUuY2xpY2tUb0RyYWcpO1xuXG4gICAgLy8gR2F0ZSBTdGFydCAmIFJlc3RhcnQgb24gYWN0aXZlIG1pYyB1bmxlc3MgQ2xpY2sgdG8gRHJhZyBkZWJ1ZyBtb2RlIG92ZXJyaWRlcyBpdFxuICAgIHN0YXJ0QnRuLmRpc2FibGVkID0gIWNhblN0YXJ0O1xuICAgIHN0YXJ0QnRuLnRleHRDb250ZW50ID0gJ1NUQVJUJztcbiAgICByZXN0YXJ0QnRuLmRpc2FibGVkID0gIWNhblN0YXJ0O1xuICB9O1xuXG4gIGNvbnN0IGdhbWUgPSBuZXcgUGl0Y2hXaW5nR2FtZShjYW52YXMsIHsgb25TdGF0ZUNoYW5nZTogdXBkYXRlVWkgfSk7XG5cbiAgY29uc3QgcGl0Y2hUZXN0ZXIgPSBuZXcgUGl0Y2hUZXN0ZXIoZ2FtZS5nZXRQaXRjaERldGVjdG9yKCksIHtcbiAgICBub3RlRWw6IGJ5SWQ8SFRNTEVsZW1lbnQ+KCdwdC1ub3RlJyksXG4gICAgaHpFbDogYnlJZDxIVE1MRWxlbWVudD4oJ3B0LWh6JyksXG4gICAgbGV2ZWxGaWxsOiBieUlkPEhUTUxFbGVtZW50PigncHQtbGV2ZWwnKSxcbiAgICBjbGFyaXR5RmlsbDogYnlJZDxIVE1MRWxlbWVudD4oJ3B0LWNsYXJpdHknKSxcbiAgICB0dW5lTmVlZGxlOiBieUlkPEhUTUxFbGVtZW50PigncHQtbmVlZGxlJyksXG4gICAgY2FudmFzOiBieUlkPEhUTUxDYW52YXNFbGVtZW50PigncHQtY2FudmFzJyksXG4gIH0pO1xuXG4gIGNvbnN0IHNldFRlc3RCdXR0b24gPSAocnVubmluZzogYm9vbGVhbiwgbGFiZWw/OiBzdHJpbmcpID0+IHtcbiAgICBwdFRvZ2dsZUJ0bi50ZXh0Q29udGVudCA9IGxhYmVsID8/IChydW5uaW5nID8gJ1NUT1AgVEVTVCcgOiAnU1RBUlQgVEVTVCcpO1xuICAgIHB0VG9nZ2xlQnRuLnNldEF0dHJpYnV0ZSgnYXJpYS1wcmVzc2VkJywgcnVubmluZyA/ICd0cnVlJyA6ICdmYWxzZScpO1xuICB9O1xuXG4gIGNvbnN0IHN0b3BQaXRjaFRlc3QgPSAoKSA9PiB7XG4gICAgcGl0Y2hUZXN0ZXIuc3RvcCgpO1xuICAgIHNldFRlc3RCdXR0b24oZmFsc2UpO1xuICB9O1xuXG4gIG9wZW5QaXRjaFRlc3RCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgcGl0Y2hUZXN0T3BlbiA9IHRydWU7XG4gICAgdXBkYXRlVWkoZ2FtZS5nZXRQdWJsaWNTdGF0ZSgpKTtcbiAgfSk7XG5cbiAgcHRCYWNrQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgIHBpdGNoVGVzdE9wZW4gPSBmYWxzZTtcbiAgICBzdG9wUGl0Y2hUZXN0KCk7XG4gICAgdXBkYXRlVWkoZ2FtZS5nZXRQdWJsaWNTdGF0ZSgpKTtcbiAgfSk7XG5cbiAgcHRUb2dnbGVCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgaWYgKHBpdGNoVGVzdGVyLmlzUnVubmluZygpKSB7XG4gICAgICBzdG9wUGl0Y2hUZXN0KCk7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIHBpdGNoVGVzdGVyLnNob3dJZGxlKCk7XG4gICAgc2V0VGVzdEJ1dHRvbihmYWxzZSwgJ1JFUVVFU1RJTkcgTUlDXHUyMDI2Jyk7XG4gICAgdm9pZCBnYW1lLmVuYWJsZU1pYygpLnRoZW4oKHN0YXR1cykgPT4ge1xuICAgICAgaWYgKHN0YXR1cyA9PT0gJ2FjdGl2ZScpIHtcbiAgICAgICAgcGl0Y2hUZXN0ZXIuc3RhcnQoKTtcbiAgICAgICAgc2V0VGVzdEJ1dHRvbih0cnVlKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGNvbnN0IHN0ID0gZ2FtZS5nZXRQdWJsaWNTdGF0ZSgpO1xuICAgICAgICBzZXRUZXN0QnV0dG9uKGZhbHNlLCBgTUlDIFVOQVZBSUxBQkxFICgke3N0Lm1pY0Vycm9yIHx8IHN0YXR1c30pIFx1MjAxMyBSRVRSWWApO1xuICAgICAgfVxuICAgIH0pO1xuICB9KTtcblxuICBjb25zdCBvcGVuU2V0dGluZ3MgPSAoKSA9PiB7XG4gICAgc2V0dGluZ3NPcGVuID0gdHJ1ZTtcbiAgICBjb25zdCBzdCA9IGdhbWUuZ2V0UHVibGljU3RhdGUoKTtcbiAgICBpZiAoc3Quc2NyZWVuID09PSAnY291bnRkb3duJyB8fCBzdC5zY3JlZW4gPT09ICdwbGF5aW5nJykge1xuICAgICAgZ2FtZS5wYXVzZSgpO1xuICAgICAgcGF1c2VkRm9yU2V0dGluZ3MgPSB0cnVlO1xuICAgIH1cbiAgICB1cGRhdGVVaShzdCk7XG4gIH07XG5cbiAgY29uc3QgY2xvc2VTZXR0aW5ncyA9ICgpID0+IHtcbiAgICBpZiAoIXNldHRpbmdzT3BlbikgcmV0dXJuO1xuICAgIHNldHRpbmdzT3BlbiA9IGZhbHNlO1xuICAgIHBpdGNoVGVzdE9wZW4gPSBmYWxzZTtcbiAgICBzdG9wUGl0Y2hUZXN0KCk7XG4gICAgaWYgKHBhdXNlZEZvclNldHRpbmdzKSB7XG4gICAgICBwYXVzZWRGb3JTZXR0aW5ncyA9IGZhbHNlO1xuICAgICAgZ2FtZS5yZXN1bWUoKTtcbiAgICB9XG4gICAgdXBkYXRlVWkoZ2FtZS5nZXRQdWJsaWNTdGF0ZSgpKTtcbiAgfTtcblxuICBmb3IgKGNvbnN0IFtpZCwgYnRuXSBvZiBvY3RhdmVCdXR0b25zKSB7XG4gICAgYnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4gZ2FtZS5zZWxlY3RPY3RhdmUoaWQpKTtcbiAgfVxuXG4gIHRpdGxlTWljQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgIGlmIChnYW1lLmdldFB1YmxpY1N0YXRlKCkuY2xpY2tUb0RyYWcpIHJldHVybjtcbiAgICB2b2lkIGdhbWUuZW5hYmxlTWljKCk7XG4gIH0pO1xuXG4gIG1pY0hlbHBEcmFnQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgIGdhbWUuc2V0Q2xpY2tUb0RyYWcodHJ1ZSwgdHJ1ZSk7XG4gIH0pO1xuXG4gIG1pY0hlbHBTZXR0aW5nc0J0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIG9wZW5TZXR0aW5ncyk7XG4gIHRpdGxlU2V0dGluZ3NCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBvcGVuU2V0dGluZ3MpO1xuICBzZXR0aW5nc0Nsb3NlQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgY2xvc2VTZXR0aW5ncyk7XG5cbiAgdG9nZ2xlTm90ZVJhaWxCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgZ2FtZS50b2dnbGVTaG93Tm90ZVJhaWwoKTtcbiAgfSk7XG5cbiAgdG9nZ2xlQ2xpY2tEcmFnQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgIGdhbWUudG9nZ2xlQ2xpY2tUb0RyYWcoKTtcbiAgfSk7XG5cbiAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ2tleWRvd24nLCAoZSkgPT4ge1xuICAgIGlmIChlLmNvZGUgPT09ICdFc2NhcGUnICYmIHNldHRpbmdzT3Blbikge1xuICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgaWYgKHBpdGNoVGVzdE9wZW4pIHtcbiAgICAgICAgcHRCYWNrQnRuLmNsaWNrKCk7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICAgIGNsb3NlU2V0dGluZ3MoKTtcbiAgICB9XG4gIH0pO1xuXG4gIHN0YXJ0QnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgIGlmIChzdGFydEJ0bi5kaXNhYmxlZCkgcmV0dXJuO1xuICAgIHNldHRpbmdzT3BlbiA9IGZhbHNlO1xuICAgIHBhdXNlZEZvclNldHRpbmdzID0gZmFsc2U7XG4gICAgdm9pZCBnYW1lLnN0YXJ0UnVuKCk7XG4gIH0pO1xuXG4gIHJlc3RhcnRCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgaWYgKHJlc3RhcnRCdG4uZGlzYWJsZWQpIHJldHVybjtcbiAgICBzZXR0aW5nc09wZW4gPSBmYWxzZTtcbiAgICBwYXVzZWRGb3JTZXR0aW5ncyA9IGZhbHNlO1xuICAgIHZvaWQgZ2FtZS5zdGFydFJ1bigpO1xuICB9KTtcblxuICBjb25zdCBnb0hvbWUgPSAoKSA9PiB7XG4gICAgc2V0dGluZ3NPcGVuID0gZmFsc2U7XG4gICAgcGF1c2VkRm9yU2V0dGluZ3MgPSBmYWxzZTtcbiAgICBnYW1lLmdvVG9UaXRsZSgpO1xuICB9O1xuICBob21lQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgZ29Ib21lKTtcblxuICBjb25zdCBQQVVTRV9JQ09OID0gJzxzdmcgdmlld0JveD1cIjAgMCAyNCAyNFwiIGFyaWEtaGlkZGVuPVwidHJ1ZVwiPjxyZWN0IHg9XCI1XCIgeT1cIjRcIiB3aWR0aD1cIjVcIiBoZWlnaHQ9XCIxNlwiIHJ4PVwiMS41XCIvPjxyZWN0IHg9XCIxNFwiIHk9XCI0XCIgd2lkdGg9XCI1XCIgaGVpZ2h0PVwiMTZcIiByeD1cIjEuNVwiLz48L3N2Zz4nO1xuICBjb25zdCBQTEFZX0lDT04gPSAnPHN2ZyB2aWV3Qm94PVwiMCAwIDI0IDI0XCIgYXJpYS1oaWRkZW49XCJ0cnVlXCI+PHBhdGggZD1cIk03IDQuNXYxNWExIDEgMCAwIDAgMS41Ljg2bDEyLTcuNWExIDEgMCAwIDAgMC0xLjcybC0xMi03LjVBMSAxIDAgMCAwIDcgNC41elwiLz48L3N2Zz4nO1xuICBjb25zdCBzZXRQYXVzZWQgPSAocGF1c2VkOiBib29sZWFuKSA9PiB7XG4gICAgdXNlclBhdXNlZCA9IHBhdXNlZDtcbiAgICBpZiAocGF1c2VkKSBnYW1lLnBhdXNlKCk7XG4gICAgZWxzZSBnYW1lLnJlc3VtZSgpO1xuICAgIHBhdXNlQnRuLmlubmVySFRNTCA9IHBhdXNlZCA/IFBMQVlfSUNPTiA6IFBBVVNFX0lDT047XG4gICAgcGF1c2VCdG4uc2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJywgcGF1c2VkID8gJ1Jlc3VtZScgOiAnUGF1c2UnKTtcbiAgfTtcbiAgcGF1c2VCdG4uaW5uZXJIVE1MID0gUEFVU0VfSUNPTjtcbiAgcGF1c2VCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiBzZXRQYXVzZWQoIXVzZXJQYXVzZWQpKTtcblxuICBtaWNCYWRnZS5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICBpZiAoZ2FtZS5nZXRQdWJsaWNTdGF0ZSgpLmNsaWNrVG9EcmFnKSByZXR1cm47XG4gICAgdm9pZCBnYW1lLnJldHJ5TWljKCk7XG4gIH0pO1xuXG4gIGF3YWl0IGdhbWUuaW5pdCgpO1xufVxuXG52b2lkIGJvb3RzdHJhcCgpO1xuIl0sCiAgIm1hcHBpbmdzIjogIjs7QUFBQSxNQUFJLDBCQUEwQjtBQUM5QixNQUFJLG1CQUFtQyxvQkFBSSxRQUFRO0FBQ25ELFdBQVMsZ0JBQWdCO0FBQ3ZCLFdBQU8sV0FBVztBQUFBLEVBQ3BCO0FBQ0EsV0FBUyxnQkFBZ0IsU0FBUyxJQUFJO0FBQ3BDLFFBQUksaUJBQWlCLElBQUksT0FBTyxHQUFHO0FBQ2pDLGFBQU8sUUFBUSxPQUFPLElBQUksTUFBTSx3QkFBd0IsQ0FBQztBQUFBLElBQzNEO0FBQ0EsV0FBTyxJQUFJLFFBQVEsQ0FBQyxTQUFTLFdBQVc7QUFDdEMsVUFBSSxVQUFVO0FBQ2QsWUFBTSxRQUFRLFdBQVcsTUFBTTtBQUM3QixZQUFJLFFBQVM7QUFDYixrQkFBVTtBQUNWLHlCQUFpQixJQUFJLE9BQU87QUFDNUIsZ0JBQVE7QUFBQSxVQUNOO0FBQUEsUUFDRjtBQUNBLGVBQU8sSUFBSSxNQUFNLHdCQUF3QixDQUFDO0FBQUEsTUFDNUMsR0FBRyx1QkFBdUI7QUFDMUIsY0FBUSxRQUFRLEVBQUUsS0FBSyxFQUFFLEVBQUU7QUFBQSxRQUN6QixDQUFDLFVBQVU7QUFDVCx1QkFBYSxLQUFLO0FBQ2xCLGNBQUksQ0FBQyxTQUFTO0FBQ1osc0JBQVU7QUFDVixvQkFBUSxLQUFLO0FBQUEsVUFDZjtBQUFBLFFBQ0Y7QUFBQSxRQUNBLENBQUMsUUFBUTtBQUNQLHVCQUFhLEtBQUs7QUFDbEIsY0FBSSxDQUFDLFNBQVM7QUFDWixzQkFBVTtBQUNWLG1CQUFPLEdBQUc7QUFBQSxVQUNaO0FBQUEsUUFDRjtBQUFBLE1BQ0Y7QUFBQSxJQUNGLENBQUM7QUFBQSxFQUNIO0FBQ0EsV0FBUyxpQkFBaUIsS0FBSyxjQUFjO0FBQzNDLFFBQUk7QUFDRixZQUFNLE1BQU0sV0FBVyxjQUFjLFFBQVEsR0FBRztBQUNoRCxVQUFJLFFBQVEsUUFBUSxRQUFRLE9BQVcsUUFBTztBQUM5QyxhQUFPLEtBQUssTUFBTSxHQUFHO0FBQUEsSUFDdkIsUUFBUTtBQUNOLGFBQU87QUFBQSxJQUNUO0FBQUEsRUFDRjtBQUNBLFdBQVMsa0JBQWtCLEtBQUssT0FBTztBQUNyQyxRQUFJO0FBQ0YsVUFBSSxVQUFVLFFBQVc7QUFDdkIsbUJBQVcsY0FBYyxXQUFXLEdBQUc7QUFDdkM7QUFBQSxNQUNGO0FBQ0EsWUFBTSxhQUFhLEtBQUssVUFBVSxLQUFLO0FBQ3ZDLFVBQUksZUFBZSxRQUFXO0FBQzVCLG1CQUFXLGNBQWMsUUFBUSxLQUFLLFVBQVU7QUFBQSxNQUNsRDtBQUFBLElBQ0YsUUFBUTtBQUFBLElBQ1I7QUFBQSxFQUNGO0FBQ0EsaUJBQXNCLFVBQVUsS0FBSyxjQUFjO0FBQ2pELFVBQU0sVUFBVSxjQUFjLEdBQUc7QUFDakMsUUFBSSxTQUFTLEtBQUs7QUFDaEIsVUFBSTtBQUNGLGNBQU0sUUFBUSxNQUFNO0FBQUEsVUFDbEI7QUFBQSxVQUNBLE1BQU0sUUFBUSxJQUFJLEtBQUssWUFBWTtBQUFBLFFBQ3JDO0FBQ0EsZUFBTyxVQUFVLFFBQVEsVUFBVSxTQUFZLGVBQWU7QUFBQSxNQUNoRSxRQUFRO0FBQUEsTUFDUjtBQUFBLElBQ0Y7QUFDQSxXQUFPLGlCQUFpQixLQUFLLFlBQVk7QUFBQSxFQUMzQztBQUNBLGlCQUFzQixVQUFVLEtBQUssT0FBTztBQUMxQyxVQUFNLFVBQVUsY0FBYyxHQUFHO0FBQ2pDLFFBQUksU0FBUyxLQUFLO0FBQ2hCLFVBQUk7QUFDRixlQUFPLE1BQU0sZ0JBQWdCLFNBQVMsTUFBTSxRQUFRLElBQUksS0FBSyxLQUFLLENBQUM7QUFBQSxNQUNyRSxRQUFRO0FBQUEsTUFDUjtBQUFBLElBQ0Y7QUFDQSxzQkFBa0IsS0FBSyxLQUFLO0FBQzVCLFdBQU87QUFBQSxFQUNUO0FBQ0EsV0FBUyw2QkFBNkIsTUFBTSxTQUFTO0FBQ25ELFFBQUksU0FBUyxVQUFhLFNBQVMsS0FBTTtBQUN6QyxRQUFJLFFBQVEsS0FBSztBQUNmLHdCQUFrQixRQUFRLEtBQUssSUFBSTtBQUFBLElBQ3JDLFdBQVcsT0FBTyxTQUFTLFlBQVksQ0FBQyxNQUFNLFFBQVEsSUFBSSxHQUFHO0FBQzNELGlCQUFXLENBQUMsR0FBRyxDQUFDLEtBQUssT0FBTyxRQUFRLElBQUksR0FBRztBQUN6QyxZQUFJLE1BQU0sT0FBVyxtQkFBa0IsR0FBRyxDQUFDO0FBQUEsTUFDN0M7QUFBQSxJQUNGO0FBQUEsRUFDRjtBQUNBLGlCQUFlLHNCQUFzQixNQUFNLFNBQVM7QUFDbEQsUUFBSSxTQUFTLFVBQWEsU0FBUyxLQUFNO0FBQ3pDLFFBQUksUUFBUSxLQUFLO0FBQ2YsWUFBTSxVQUFVLFFBQVEsS0FBSyxJQUFJO0FBQUEsSUFDbkMsV0FBVyxPQUFPLFNBQVMsWUFBWSxDQUFDLE1BQU0sUUFBUSxJQUFJLEdBQUc7QUFDM0QsWUFBTSxRQUFRO0FBQUEsUUFDWixPQUFPLFFBQVEsSUFBSSxFQUFFLE9BQU8sQ0FBQyxDQUFDLEVBQUUsQ0FBQyxNQUFNLE1BQU0sTUFBUyxFQUFFLElBQUksQ0FBQyxDQUFDLEdBQUcsQ0FBQyxNQUFNLFVBQVUsR0FBRyxDQUFDLENBQUM7QUFBQSxNQUN6RjtBQUFBLElBQ0Y7QUFBQSxFQUNGO0FBQ08sV0FBUyxpQkFBaUIsVUFBVSxVQUFVLENBQUMsR0FBRztBQUN2RCxVQUFNLFVBQVUsY0FBYyxHQUFHO0FBQ2pDLFFBQUksU0FBUyxjQUFjLENBQUMsaUJBQWlCLElBQUksT0FBTyxHQUFHO0FBQ3pELGFBQU8sUUFBUSxXQUFXLE9BQU8sV0FBVztBQUMxQyxjQUFNLE9BQU8sTUFBTSxTQUFTLE1BQU07QUFDbEMsWUFBSSxpQkFBaUIsSUFBSSxPQUFPLEdBQUc7QUFDakMsZ0JBQU0sc0JBQXNCLE1BQU0sT0FBTztBQUN6QyxpQkFBTztBQUFBLFFBQ1Q7QUFDQSxxQ0FBNkIsTUFBTSxPQUFPO0FBQzFDLGVBQU87QUFBQSxNQUNULEdBQUcsT0FBTztBQUFBLElBQ1o7QUFDQSxRQUFJLFdBQVc7QUFDZixVQUFNLE1BQU0sT0FBTyxXQUFXO0FBQzVCLFVBQUksU0FBVTtBQUNkLFVBQUk7QUFDRixjQUFNLE9BQU8sTUFBTSxTQUFTLE1BQU07QUFDbEMsY0FBTSxzQkFBc0IsTUFBTSxPQUFPO0FBQUEsTUFDM0MsU0FBUyxPQUFPO0FBQ2QsZ0JBQVEsTUFBTSx3QkFBd0IsS0FBSztBQUFBLE1BQzdDO0FBQUEsSUFDRjtBQUNBLFVBQU0sUUFBUSxJQUFJLGdCQUFnQjtBQUNsQyxVQUFNLGVBQWUsRUFBRSxRQUFRLE1BQU0sT0FBTztBQUM1QyxVQUFNLE1BQU0sV0FBVztBQUN2QixVQUFNLE1BQU0sV0FBVztBQUN2QixTQUFLO0FBQUEsTUFDSDtBQUFBLE1BQ0EsTUFBTTtBQUNKLFlBQUksS0FBSyxvQkFBb0IsU0FBVSxNQUFLLElBQUksa0JBQWtCO0FBQUEsTUFDcEU7QUFBQSxNQUNBO0FBQUEsSUFDRjtBQUNBLFNBQUssaUJBQWlCLFlBQVksTUFBTSxLQUFLLElBQUksVUFBVSxHQUFHLFlBQVk7QUFDMUUsVUFBTSxjQUFjLFFBQVEsY0FBYztBQUMxQyxRQUFJLFFBQVE7QUFDWixRQUFJLE9BQU8sU0FBUyxXQUFXLEtBQUssY0FBYyxHQUFHO0FBQ25ELFlBQU0sWUFBWSxLQUFLLElBQUksS0FBSyxXQUFXO0FBQzNDLGNBQVEsWUFBWSxNQUFNLEtBQUssSUFBSSxVQUFVLEdBQUcsU0FBUztBQUFBLElBQzNEO0FBQ0EsV0FBTyxNQUFNO0FBQ1gsaUJBQVc7QUFDWCxZQUFNLE1BQU07QUFDWixVQUFJLFVBQVUsS0FBTSxlQUFjLEtBQUs7QUFBQSxJQUN6QztBQUFBLEVBQ0Y7OztBQy9ITyxNQUFNLGdCQUErQjtBQUFBLElBQzFDLEVBQUUsSUFBSSxTQUFTLE9BQU8sY0FBUyxVQUFVLElBQUksU0FBUyxJQUFJLFdBQVcsTUFBTTtBQUFBLElBQzNFLEVBQUUsSUFBSSxTQUFTLE9BQU8sY0FBUyxVQUFVLElBQUksU0FBUyxJQUFJLFdBQVcsV0FBVztBQUFBLElBQ2hGLEVBQUUsSUFBSSxTQUFTLE9BQU8sY0FBUyxVQUFVLElBQUksU0FBUyxJQUFJLFdBQVcsT0FBTztBQUFBLElBQzVFLEVBQUUsSUFBSSxTQUFTLE9BQU8sY0FBUyxVQUFVLElBQUksU0FBUyxJQUFJLFdBQVcsU0FBUztBQUFBLElBQzlFLEVBQUUsSUFBSSxTQUFTLE9BQU8sY0FBUyxVQUFVLElBQUksU0FBUyxJQUFJLFdBQVcsUUFBUTtBQUFBLElBQzdFLEVBQUUsSUFBSSxTQUFTLE9BQU8sY0FBUyxVQUFVLElBQUksU0FBUyxJQUFJLFdBQVcsT0FBTztBQUFBLEVBQzlFO0FBRU8sTUFBTSxvQkFBb0I7QUFFakMsTUFBTSxhQUFhLENBQUMsS0FBSyxNQUFNLEtBQUssTUFBTSxLQUFLLEtBQUssTUFBTSxLQUFLLE1BQU0sS0FBSyxNQUFNLEdBQUc7QUFFNUUsV0FBUyxXQUFXLE1BQXNCO0FBQy9DLFdBQU8sTUFBTSxLQUFLLElBQUksSUFBSSxPQUFPLE1BQU0sRUFBRTtBQUFBLEVBQzNDO0FBRU8sV0FBUyxXQUFXLE1BQXNCO0FBQy9DLFdBQU8sS0FBSyxLQUFLLEtBQUssS0FBSyxPQUFPLEdBQUc7QUFBQSxFQUN2QztBQUVPLFdBQVMsZUFBZSxNQUFzQjtBQUNuRCxVQUFNLFVBQVUsS0FBSyxNQUFNLElBQUk7QUFDL0IsVUFBTSxXQUFZLFVBQVUsS0FBTSxNQUFNO0FBQ3hDLFVBQU0sU0FBUyxLQUFLLE1BQU0sVUFBVSxFQUFFLElBQUk7QUFDMUMsV0FBTyxHQUFHLFdBQVcsT0FBTyxDQUFDLEdBQUcsTUFBTTtBQUFBLEVBQ3hDO0FBRU8sV0FBUyxpQkFBaUIsTUFBc0I7QUFDckQsVUFBTSxVQUFVLEtBQUssTUFBTSxJQUFJO0FBQy9CLFVBQU0sV0FBWSxVQUFVLEtBQU0sTUFBTTtBQUN4QyxXQUFPLFdBQVcsT0FBTztBQUFBLEVBQzNCO0FBRU8sV0FBUyxjQUFjLE1BQXVCO0FBQ25ELFVBQU0sV0FBWSxLQUFLLE1BQU0sSUFBSSxJQUFJLEtBQU0sTUFBTTtBQUNqRCxXQUFPLFlBQVksS0FBSyxZQUFZLEtBQUssWUFBWSxLQUFLLFlBQVksS0FBSyxZQUFZLEtBQUssWUFBWSxLQUFLLFlBQVk7QUFBQSxFQUMzSDtBQUVPLFdBQVMsY0FBYyxJQUF5QjtBQUNyRCxXQUFPLGNBQWMsS0FBSyxDQUFDLE1BQU0sRUFBRSxPQUFPLEVBQUUsS0FBSyxjQUFjLENBQUM7QUFBQSxFQUNsRTtBQWlETyxNQUFNLHFCQUFnQztBQUFBLElBQzNDLGVBQWU7QUFBQSxJQUNmLFdBQVc7QUFBQSxJQUNYLGtCQUFrQjtBQUFBLElBQ2xCLGNBQWM7QUFBQSxJQUNkLGFBQWE7QUFBQSxFQUNmOzs7QUNsSE8sV0FBUyxrQ0FBd0M7QUFDdEQsUUFBSSxPQUFPLGNBQWMsZUFBZSxFQUFFLGtCQUFrQixXQUFZO0FBQ3hFLFVBQU0sTUFBTTtBQUNaLFFBQUksQ0FBQyxJQUFJLGFBQWM7QUFDdkIsUUFBSTtBQUNGLFVBQUksSUFBSSxhQUFhLFNBQVMsbUJBQW1CO0FBQy9DLFlBQUksYUFBYSxPQUFPO0FBQUEsTUFDMUI7QUFBQSxJQUNGLFFBQVE7QUFBQSxJQUVSO0FBQUEsRUFDRjtBQVVPLE1BQU0sZUFBTixNQUFtQjtBQUFBLElBQ2hCLE1BQTJCO0FBQUEsSUFDM0IsVUFBMkI7QUFBQSxJQUVuQyxjQUFjO0FBQ1osc0NBQWdDO0FBQUEsSUFDbEM7QUFBQSxJQUVRLGdCQUFxQztBQUMzQyxVQUFJLEtBQUssT0FBTyxLQUFLLElBQUksVUFBVSxVQUFVO0FBQzNDLGVBQU8sS0FBSztBQUFBLE1BQ2Q7QUFDQSxzQ0FBZ0M7QUFDaEMsWUFBTSxXQUNKLFdBQVcsZ0JBQ1YsV0FBdUU7QUFDMUUsVUFBSSxDQUFDLFNBQVUsUUFBTztBQUN0QixVQUFJO0FBQ0YsY0FBTSxNQUFNLElBQUksU0FBUztBQUN6QixjQUFNLE9BQU8sSUFBSSxXQUFXO0FBQzVCLGFBQUssS0FBSyxRQUFRO0FBQ2xCLGFBQUssUUFBUSxJQUFJLFdBQVc7QUFDNUIsYUFBSyxNQUFNO0FBQ1gsYUFBSyxVQUFVO0FBQ2YsZUFBTztBQUFBLE1BQ1QsUUFBUTtBQUNOLGFBQUssTUFBTTtBQUNYLGFBQUssVUFBVTtBQUNmLGVBQU87QUFBQSxNQUNUO0FBQUEsSUFDRjtBQUFBLElBRU8sU0FBOEI7QUFDbkMsc0NBQWdDO0FBQ2hDLFlBQU0sTUFBTSxLQUFLLGNBQWM7QUFDL0IsVUFBSSxPQUFPLElBQUksVUFBVSxhQUFhO0FBQ3BDLGFBQUssSUFBSSxPQUFPLEVBQUUsTUFBTSxNQUFNO0FBQUEsUUFBQyxDQUFDO0FBQUEsTUFDbEM7QUFDQSxhQUFPO0FBQUEsSUFDVDtBQUFBLElBRU8sYUFBa0M7QUFDdkMsYUFBTyxLQUFLLE9BQU8sS0FBSyxJQUFJLFVBQVUsV0FBVyxLQUFLLE1BQU07QUFBQSxJQUM5RDtBQUFBLElBRU8sVUFBZ0I7QUFDckIsVUFBSSxLQUFLLE9BQU8sS0FBSyxJQUFJLFVBQVUsV0FBVztBQUM1QyxhQUFLLEtBQUssSUFBSSxRQUFRLEVBQUUsTUFBTSxNQUFNO0FBQUEsUUFBQyxDQUFDO0FBQUEsTUFDeEM7QUFBQSxJQUNGO0FBQUEsSUFFQSxNQUFhLGVBQThCO0FBQ3pDLFlBQU0sU0FBUyxLQUFLO0FBQ3BCLFdBQUssTUFBTTtBQUNYLFdBQUssVUFBVTtBQUNmLFVBQUksVUFBVSxPQUFPLFVBQVUsVUFBVTtBQUN2QyxjQUFNLE9BQU8sTUFBTSxFQUFFLE1BQU0sTUFBTTtBQUFBLFFBQUMsQ0FBQztBQUFBLE1BQ3JDO0FBQ0Esc0NBQWdDO0FBQUEsSUFDbEM7QUFBQTtBQUFBO0FBQUE7QUFBQTtBQUFBLElBTU8sbUJBQW1CLE1BQWMsY0FBYyxNQUFNLFNBQVMsTUFBWTtBQUMvRSxZQUFNLE1BQU0sS0FBSyxXQUFXO0FBQzVCLFlBQU0sT0FBTyxLQUFLO0FBQ2xCLFVBQUksQ0FBQyxPQUFPLENBQUMsS0FBTTtBQUNuQixVQUFJLElBQUksVUFBVSxhQUFhO0FBQzdCLGFBQUssSUFBSSxPQUFPLEVBQUUsTUFBTSxNQUFNO0FBQUEsUUFBQyxDQUFDO0FBQUEsTUFDbEM7QUFFQSxZQUFNLE1BQU0sSUFBSTtBQUNoQixZQUFNLE9BQU8sV0FBVyxJQUFJO0FBRzVCLFlBQU0sTUFBTSxJQUFJLFdBQVc7QUFDM0IsVUFBSSxLQUFLLGVBQWUsTUFBUSxHQUFHO0FBQ25DLFVBQUksS0FBSyx3QkFBd0IsUUFBUSxNQUFNLElBQUk7QUFDbkQsVUFBSSxLQUFLLDZCQUE2QixTQUFTLE1BQU0sTUFBTSxjQUFjLElBQUk7QUFDN0UsVUFBSSxLQUFLLDZCQUE2QixNQUFRLE1BQU0sV0FBVztBQUMvRCxVQUFJLFFBQVEsSUFBSTtBQUdoQixZQUFNLE9BQU8sSUFBSSxpQkFBaUI7QUFDbEMsV0FBSyxPQUFPO0FBQ1osV0FBSyxVQUFVLGVBQWUsTUFBTSxHQUFHO0FBQ3ZDLFlBQU0sS0FBSyxJQUFJLFdBQVc7QUFDMUIsU0FBRyxLQUFLLFFBQVE7QUFDaEIsV0FBSyxRQUFRLEVBQUUsRUFBRSxRQUFRLEdBQUc7QUFHNUIsWUFBTSxPQUFPLElBQUksaUJBQWlCO0FBQ2xDLFdBQUssT0FBTztBQUNaLFdBQUssVUFBVSxlQUFlLE1BQU0sR0FBRztBQUN2QyxZQUFNLEtBQUssSUFBSSxXQUFXO0FBQzFCLFNBQUcsS0FBSyxRQUFRO0FBQ2hCLFdBQUssUUFBUSxFQUFFLEVBQUUsUUFBUSxHQUFHO0FBRzVCLFlBQU0sT0FBTyxJQUFJLGlCQUFpQjtBQUNsQyxXQUFLLE9BQU87QUFDWixXQUFLLFVBQVUsZUFBZSxPQUFPLEdBQUcsR0FBRztBQUMzQyxZQUFNLEtBQUssSUFBSSxXQUFXO0FBQzFCLFNBQUcsS0FBSyxlQUFlLE1BQU0sR0FBRztBQUNoQyxTQUFHLEtBQUssNkJBQTZCLE1BQU8sTUFBTSxjQUFjLElBQUk7QUFDcEUsV0FBSyxRQUFRLEVBQUUsRUFBRSxRQUFRLEdBQUc7QUFFNUIsV0FBSyxNQUFNLEdBQUc7QUFDZCxXQUFLLE1BQU0sR0FBRztBQUNkLFdBQUssTUFBTSxHQUFHO0FBQ2QsV0FBSyxLQUFLLE1BQU0sY0FBYyxJQUFJO0FBQ2xDLFdBQUssS0FBSyxNQUFNLGNBQWMsSUFBSTtBQUNsQyxXQUFLLEtBQUssTUFBTSxjQUFjLElBQUk7QUFBQSxJQUNwQztBQUFBO0FBQUE7QUFBQTtBQUFBLElBS08sWUFBa0I7QUFDdkIsWUFBTSxNQUFNLEtBQUssV0FBVztBQUM1QixZQUFNLE9BQU8sS0FBSztBQUNsQixVQUFJLENBQUMsT0FBTyxDQUFDLEtBQU07QUFDbkIsVUFBSSxJQUFJLFVBQVUsYUFBYTtBQUM3QixhQUFLLElBQUksT0FBTyxFQUFFLE1BQU0sTUFBTTtBQUFBLFFBQUMsQ0FBQztBQUFBLE1BQ2xDO0FBRUEsWUFBTSxNQUFNLElBQUk7QUFDaEIsWUFBTSxNQUFNLElBQUksaUJBQWlCO0FBQ2pDLFlBQU0sT0FBTyxJQUFJLFdBQVc7QUFDNUIsVUFBSSxPQUFPO0FBQ1gsVUFBSSxVQUFVLGVBQWUsS0FBSyxHQUFHO0FBQ3JDLFVBQUksVUFBVSw2QkFBNkIsS0FBSyxNQUFNLEtBQUs7QUFFM0QsV0FBSyxLQUFLLGVBQWUsTUFBTSxHQUFHO0FBQ2xDLFdBQUssS0FBSyw2QkFBNkIsTUFBUSxNQUFNLElBQUk7QUFFekQsVUFBSSxRQUFRLElBQUksRUFBRSxRQUFRLElBQUk7QUFDOUIsVUFBSSxNQUFNLEdBQUc7QUFDYixVQUFJLEtBQUssTUFBTSxJQUFJO0FBQUEsSUFDckI7QUFBQTtBQUFBO0FBQUE7QUFBQSxJQUtPLGVBQXFCO0FBQzFCLFlBQU0sTUFBTSxLQUFLLFdBQVc7QUFDNUIsWUFBTSxPQUFPLEtBQUs7QUFDbEIsVUFBSSxDQUFDLE9BQU8sQ0FBQyxLQUFNO0FBQ25CLFVBQUksSUFBSSxVQUFVLGFBQWE7QUFDN0IsYUFBSyxJQUFJLE9BQU8sRUFBRSxNQUFNLE1BQU07QUFBQSxRQUFDLENBQUM7QUFBQSxNQUNsQztBQUVBLFlBQU0sTUFBTSxJQUFJO0FBR2hCLFlBQU0sT0FBTyxJQUFJLGlCQUFpQjtBQUNsQyxZQUFNLFdBQVcsSUFBSSxXQUFXO0FBQ2hDLFdBQUssT0FBTztBQUNaLFdBQUssVUFBVSxlQUFlLEtBQUssR0FBRztBQUN0QyxXQUFLLFVBQVUsNkJBQTZCLElBQUksTUFBTSxJQUFJO0FBQzFELGVBQVMsS0FBSyxlQUFlLE1BQU0sR0FBRztBQUN0QyxlQUFTLEtBQUssNkJBQTZCLE1BQVEsTUFBTSxJQUFJO0FBQzdELFdBQUssUUFBUSxRQUFRLEVBQUUsUUFBUSxJQUFJO0FBQ25DLFdBQUssTUFBTSxHQUFHO0FBQ2QsV0FBSyxLQUFLLE1BQU0sSUFBSTtBQUdwQixZQUFNLFFBQVEsQ0FBQyxLQUFLLEdBQUc7QUFDdkIsWUFBTSxRQUFRLENBQUMsTUFBTSxRQUFRO0FBQzNCLGNBQU0sUUFBUSxNQUFNLE9BQU8sTUFBTTtBQUNqQyxjQUFNLE1BQU0sSUFBSSxpQkFBaUI7QUFDakMsY0FBTSxPQUFPLElBQUksV0FBVztBQUM1QixZQUFJLE9BQU87QUFDWCxZQUFJLFVBQVUsZUFBZSxNQUFNLEtBQUs7QUFDeEMsWUFBSSxVQUFVLDZCQUE2QixPQUFPLE1BQU0sUUFBUSxJQUFJO0FBQ3BFLGFBQUssS0FBSyxlQUFlLE1BQVEsS0FBSztBQUN0QyxhQUFLLEtBQUssd0JBQXdCLE1BQU0sUUFBUSxJQUFJO0FBQ3BELGFBQUssS0FBSyw2QkFBNkIsTUFBUSxRQUFRLElBQUk7QUFDM0QsWUFBSSxRQUFRLElBQUksRUFBRSxRQUFRLElBQUk7QUFDOUIsWUFBSSxNQUFNLEtBQUs7QUFDZixZQUFJLEtBQUssUUFBUSxJQUFJO0FBQUEsTUFDdkIsQ0FBQztBQUFBLElBQ0g7QUFBQSxJQUVPLFVBQWdCO0FBQ3JCLFlBQU0sU0FBUyxLQUFLO0FBQ3BCLFdBQUssTUFBTTtBQUNYLFdBQUssVUFBVTtBQUNmLFVBQUksVUFBVSxPQUFPLFVBQVUsVUFBVTtBQUN2QyxhQUFLLE9BQU8sTUFBTSxFQUFFLE1BQU0sTUFBTTtBQUFBLFFBQUMsQ0FBQztBQUFBLE1BQ3BDO0FBQUEsSUFDRjtBQUFBLEVBQ0Y7OztBQ3JOTyxNQUFNLGdCQUFOLE1BQW9CO0FBQUEsSUFDakIsV0FBZ0M7QUFBQSxJQUNoQyxXQUFnQztBQUFBLElBQ2hDLFNBQTZCO0FBQUEsSUFDN0IsU0FBNEM7QUFBQSxJQUM1QyxTQUFvQyxJQUFJLGFBQWEsSUFBSTtBQUFBLElBQ3pELFNBQW9CO0FBQUEsSUFDcEIsWUFBWTtBQUFBLElBQ1osY0FBOEI7QUFBQSxJQUM5QixVQUFVO0FBQUEsSUFDVixpQkFBNEM7QUFBQSxJQUM1QyxjQUF3QixDQUFDO0FBQUEsSUFDekIsY0FBbUM7QUFBQSxJQUNuQyxnQkFBZ0I7QUFBQSxJQUVqQixZQUF1QjtBQUM1QixhQUFPLEtBQUs7QUFBQSxJQUNkO0FBQUEsSUFFTyxXQUFtQjtBQUN4QixhQUFPLEtBQUs7QUFBQSxJQUNkO0FBQUEsSUFFTyxpQkFBaUM7QUFDdEMsYUFBTyxLQUFLO0FBQUEsSUFDZDtBQUFBLElBRU8sV0FBbUI7QUFDeEIsVUFBSSxLQUFLLFdBQVcsU0FBVSxRQUFPO0FBQ3JDLGFBQU8sS0FBSyxJQUFJLEdBQUcsS0FBSyxJQUFJLEdBQUcsS0FBSyxVQUFVLEVBQUUsQ0FBQztBQUFBLElBQ25EO0FBQUEsSUFFTyxXQUFvQjtBQUN6QixhQUFPLEtBQUssV0FBVyxZQUFZLEtBQUssYUFBYTtBQUFBLElBQ3ZEO0FBQUEsSUFFUSx5QkFBb0U7QUFDMUUsWUFBTSxpQkFDSixPQUFPLFdBQVcsZ0JBQ2pCLE9BQU8sV0FBVyxVQUFVLE9BQU8sVUFBVSxXQUFXO0FBQzNELFVBQUksZ0JBQWdCO0FBQ2xCLGVBQU8sRUFBRSxRQUFRLGlCQUFpQixPQUFPLDRDQUE0QztBQUFBLE1BQ3ZGO0FBRUEsVUFBSSxPQUFPLFdBQVcsZUFBZSxPQUFPLG9CQUFvQixPQUFPO0FBQ3JFLGVBQU8sRUFBRSxRQUFRLG9CQUFvQixPQUFPLHlCQUF5QjtBQUFBLE1BQ3ZFO0FBRUEsWUFBTSxnQkFDSixPQUFPLGFBQWEsZUFDbkIsU0FDRSxtQkFBbUIsZ0JBQWdCLFlBQVksTUFBTTtBQUMxRCxVQUFJLGVBQWU7QUFDakIsZUFBTyxFQUFFLFFBQVEsc0JBQXNCLE9BQU8sMEJBQTBCO0FBQUEsTUFDMUU7QUFFQSxVQUNFLE9BQU8sY0FBYyxlQUNyQixDQUFDLFVBQVUsZ0JBQ1gsT0FBTyxVQUFVLGFBQWEsaUJBQWlCLFlBQy9DO0FBQ0EsZUFBTyxFQUFFLFFBQVEsZUFBZSxPQUFPLDJCQUEyQjtBQUFBLE1BQ3BFO0FBRUEsYUFBTyxFQUFFLFFBQVEsUUFBUSxPQUFPLEdBQUc7QUFBQSxJQUNyQztBQUFBLElBRVEsY0FBYyxLQU1wQjtBQUNBLFlBQU0sT0FBTyxlQUFlLFFBQVEsSUFBSSxPQUFPO0FBQy9DLFlBQU0sVUFBVSxlQUFlLFFBQVEsSUFBSSxVQUFVLE9BQU8sT0FBTyxFQUFFO0FBQ3JFLFlBQU0sV0FBVyxRQUFRLFlBQVk7QUFDckMsWUFBTSxNQUFNLEtBQUssdUJBQXVCO0FBRXhDLFlBQU0sb0JBQW9CLHFDQUFxQyxLQUFLLE9BQU87QUFDM0UsVUFBSSxtQkFBbUI7QUFDckIsZUFBTztBQUFBLFVBQ0wsUUFBUTtBQUFBLFVBQ1IsUUFBUTtBQUFBLFVBQ1IsT0FBTztBQUFBLFVBQ1A7QUFBQSxVQUNBO0FBQUEsUUFDRjtBQUFBLE1BQ0Y7QUFFQSxZQUFNLHNCQUNKLFNBQVMsbUJBQ1QsU0FBUyxTQUFTLHlCQUF5QixLQUMzQyxTQUFTLFNBQVMsZUFBZTtBQUVuQyxVQUFJLHFCQUFxQjtBQUN2QixZQUFJLElBQUksV0FBVyxvQkFBb0I7QUFDckMsaUJBQU87QUFBQSxZQUNMLFFBQVE7QUFBQSxZQUNSLFFBQVE7QUFBQSxZQUNSLE9BQU87QUFBQSxZQUNQO0FBQUEsWUFDQTtBQUFBLFVBQ0Y7QUFBQSxRQUNGO0FBQ0EsWUFBSSxJQUFJLFdBQVcsd0JBQXdCLFNBQVMsU0FBUyxRQUFRLEdBQUc7QUFDdEUsaUJBQU87QUFBQSxZQUNMLFFBQVE7QUFBQSxZQUNSLFFBQVE7QUFBQSxZQUNSLE9BQU87QUFBQSxZQUNQO0FBQUEsWUFDQTtBQUFBLFVBQ0Y7QUFBQSxRQUNGO0FBQ0EsZUFBTztBQUFBLFVBQ0wsUUFBUTtBQUFBLFVBQ1IsUUFBUTtBQUFBLFVBQ1IsT0FBTztBQUFBLFVBQ1A7QUFBQSxVQUNBO0FBQUEsUUFDRjtBQUFBLE1BQ0Y7QUFFQSxVQUFJLFNBQVMscUJBQXFCLFNBQVMseUJBQXlCO0FBQ2xFLFlBQUksSUFBSSxXQUFXLHdCQUF3QixTQUFTLFNBQVMsUUFBUSxHQUFHO0FBQ3RFLGlCQUFPO0FBQUEsWUFDTCxRQUFRO0FBQUEsWUFDUixRQUFRO0FBQUEsWUFDUixPQUFPO0FBQUEsWUFDUDtBQUFBLFlBQ0E7QUFBQSxVQUNGO0FBQUEsUUFDRjtBQUNBLFlBQUksSUFBSSxXQUFXLGlCQUFpQjtBQUNsQyxpQkFBTztBQUFBLFlBQ0wsUUFBUTtBQUFBLFlBQ1IsUUFBUTtBQUFBLFlBQ1IsT0FBTztBQUFBLFlBQ1A7QUFBQSxZQUNBO0FBQUEsVUFDRjtBQUFBLFFBQ0Y7QUFDQSxlQUFPO0FBQUEsVUFDTCxRQUFRO0FBQUEsVUFDUixRQUFRO0FBQUEsVUFDUixPQUFPO0FBQUEsVUFDUDtBQUFBLFVBQ0E7QUFBQSxRQUNGO0FBQUEsTUFDRjtBQUVBLFVBQUksU0FBUyxtQkFBbUIsU0FBUyx3QkFBd0I7QUFDL0QsZUFBTztBQUFBLFVBQ0wsUUFBUTtBQUFBLFVBQ1IsUUFBUTtBQUFBLFVBQ1IsT0FBTztBQUFBLFVBQ1A7QUFBQSxVQUNBO0FBQUEsUUFDRjtBQUFBLE1BQ0Y7QUFFQSxVQUFJLFNBQVMsc0JBQXNCLFNBQVMsbUJBQW1CO0FBQzdELGVBQU87QUFBQSxVQUNMLFFBQVE7QUFBQSxVQUNSLFFBQVE7QUFBQSxVQUNSLE9BQU87QUFBQSxVQUNQO0FBQUEsVUFDQTtBQUFBLFFBQ0Y7QUFBQSxNQUNGO0FBRUEsYUFBTztBQUFBLFFBQ0wsUUFBUTtBQUFBLFFBQ1IsUUFBUSxJQUFJLFdBQVcsU0FBUyxJQUFJLFNBQVM7QUFBQSxRQUM3QyxPQUFPLFdBQVcsSUFBSSxTQUFTO0FBQUEsUUFDL0I7QUFBQSxRQUNBO0FBQUEsTUFDRjtBQUFBLElBQ0Y7QUFBQSxJQUVPLG9CQUErQjtBQUNwQyxZQUFNLE1BQU0sS0FBSyx1QkFBdUI7QUFDeEMsVUFBSSxJQUFJLFdBQVcsUUFBUTtBQUN6QixhQUFLLFNBQVMsSUFBSSxXQUFXLHVCQUF1QixXQUFXO0FBQy9ELGFBQUssY0FBYyxJQUFJO0FBQ3ZCLGFBQUssWUFBWSxJQUFJO0FBQUEsTUFDdkIsV0FBVyxLQUFLLFdBQVcsZUFBZTtBQUN4QyxhQUFLLFNBQVM7QUFDZCxhQUFLLGNBQWM7QUFDbkIsYUFBSyxZQUFZO0FBQUEsTUFDbkI7QUFDQSxhQUFPLEtBQUs7QUFBQSxJQUNkO0FBQUEsSUFFTyxnQkFBc0I7QUFDM0Isc0NBQWdDO0FBQ2hDLFVBQUksS0FBSyxZQUFZLEtBQUssU0FBUyxVQUFVLGFBQWE7QUFDeEQsYUFBSyxLQUFLLFNBQVMsT0FBTyxFQUFFLE1BQU0sTUFBTTtBQUFBLFFBQUMsQ0FBQztBQUFBLE1BQzVDO0FBQUEsSUFDRjtBQUFBLElBRU8sV0FDTCxvQkFDQSxnQkFDQSxtQkFDQSxvQkFDb0I7QUFFcEIsWUFBTSxlQUNKLEtBQUssUUFBUSxlQUFlLEVBQUUsS0FBSyxDQUFDLE1BQU0sRUFBRSxlQUFlLE1BQU0sS0FBSztBQUN4RSxVQUFJLEtBQUssV0FBVyxZQUFZLGdCQUFnQixLQUFLLFVBQVU7QUFDN0Qsd0NBQWdDO0FBQ2hDLFlBQUksS0FBSyxZQUFZLEtBQUssU0FBUyxVQUFVLGFBQWE7QUFDeEQsZUFBSyxLQUFLLFNBQVMsT0FBTyxFQUFFLE1BQU0sTUFBTTtBQUFBLFVBQUMsQ0FBQztBQUFBLFFBQzVDO0FBQ0EsZUFBTyxRQUFRLFFBQVEsUUFBUTtBQUFBLE1BQ2pDO0FBRUEsVUFDRSxPQUFPLGNBQWMsZUFDckIsQ0FBQyxVQUFVLGdCQUNYLE9BQU8sVUFBVSxhQUFhLGlCQUFpQixZQUMvQztBQUNBLGNBQU0sTUFBTSxLQUFLLHVCQUF1QjtBQUN4QyxhQUFLLFNBQVM7QUFDZCxhQUFLLGNBQWMsSUFBSSxXQUFXLFNBQVMsSUFBSSxTQUFTO0FBQ3hELGFBQUssWUFBWSxJQUFJLFNBQVM7QUFDOUIsZ0JBQVEsS0FBSywyQ0FBMkMsS0FBSyxTQUFTO0FBQ3RFLHlCQUFpQjtBQUNqQixlQUFPLFFBQVEsUUFBUSxLQUFLLE1BQU07QUFBQSxNQUNwQztBQUlBLDBCQUFvQjtBQUNwQixzQ0FBZ0M7QUFHaEMsVUFBSTtBQUNKLFVBQUk7QUFDRixxQkFBYSxVQUFVLGFBQWEsYUFBYSxFQUFFLE9BQU8sS0FBSyxDQUFDO0FBQUEsTUFDbEUsU0FBUyxTQUFTO0FBQ2hCLGNBQU0sYUFBYSxLQUFLLGNBQWMsT0FBTztBQUM3QyxhQUFLLFNBQVMsV0FBVztBQUN6QixhQUFLLGNBQWMsV0FBVztBQUM5QixhQUFLLFlBQVksV0FBVztBQUM1QixhQUFLLFVBQVU7QUFDZixnQkFBUSxLQUFLLG9DQUFvQyxXQUFXLFFBQVEsU0FBUyxXQUFXLE9BQU87QUFDL0YseUJBQWlCO0FBQ2pCLGVBQU8sUUFBUSxRQUFRLEtBQUssTUFBTTtBQUFBLE1BQ3BDO0FBRUEsV0FBSyxTQUFTO0FBQ2QsV0FBSyxjQUFjO0FBQ25CLFdBQUssWUFBWTtBQUNqQix1QkFBaUI7QUFFakIsWUFBTSxrQkFBa0IsWUFBZ0M7QUFDdEQsWUFBSTtBQUNGLGNBQUk7QUFDSixjQUFJO0FBQ0YscUJBQVMsTUFBTTtBQUFBLFVBQ2pCLFNBQVMsVUFBVTtBQUNqQixrQkFBTSxXQUFXLG9CQUFvQixRQUFRLFNBQVMsVUFBVSxPQUFPLFlBQVksRUFBRTtBQUNyRixrQkFBTSxvQkFBb0IsNEJBQTRCLEtBQUssUUFBUTtBQUNuRSxnQkFBSSxDQUFDLG1CQUFtQjtBQUN0QixvQkFBTTtBQUFBLFlBQ1I7QUFFQSxnQkFBSSxLQUFLLFlBQVksS0FBSyxTQUFTLFVBQVUsVUFBVTtBQUNyRCxvQkFBTSxLQUFLLFNBQVMsTUFBTSxFQUFFLE1BQU0sTUFBTTtBQUFBLGNBQUMsQ0FBQztBQUMxQyxtQkFBSyxXQUFXO0FBQUEsWUFDbEI7QUFDQSxrQkFBTSxxQkFBcUI7QUFDM0IsZ0JBQUksT0FBTyxjQUFjLGVBQWUsa0JBQWtCLFdBQVc7QUFDbkUsb0JBQU0sTUFBTTtBQUNaLGtCQUFJLElBQUksY0FBYztBQUNwQixvQkFBSTtBQUNGLHNCQUFJLGFBQWEsT0FBTztBQUFBLGdCQUMxQixRQUFRO0FBQUEsZ0JBQUM7QUFBQSxjQUNYO0FBQUEsWUFDRjtBQUNBLHFCQUFTLE1BQU0sVUFBVSxhQUFhLGFBQWEsRUFBRSxPQUFPLEtBQUssQ0FBQztBQUFBLFVBQ3BFO0FBRUEsMENBQWdDO0FBQ2hDLGdCQUFNLE1BQ0osT0FBTyxnQkFDTixPQUFtRTtBQUN0RSxnQkFBTSxZQUFZLHFCQUFxQixLQUFLLEtBQUssYUFBYSxNQUFNLElBQUksSUFBSSxJQUFJO0FBQ2hGLGNBQUksQ0FBQyxXQUFXO0FBQ2Qsa0JBQU0sSUFBSSxNQUFNLDBCQUEwQjtBQUFBLFVBQzVDO0FBQ0EsY0FBSSxVQUFVLFVBQVUsYUFBYTtBQUNuQyxrQkFBTSxVQUFVLE9BQU8sRUFBRSxNQUFNLE1BQU07QUFBQSxZQUFDLENBQUM7QUFBQSxVQUN6QztBQUdBLGNBQUksS0FBSyxRQUFRO0FBQ2YsZ0JBQUk7QUFDRixtQkFBSyxPQUFPLFdBQVc7QUFBQSxZQUN6QixRQUFRO0FBQUEsWUFBQztBQUFBLFVBQ1g7QUFDQSxjQUFJLEtBQUssUUFBUTtBQUNmLHVCQUFXLFNBQVMsS0FBSyxPQUFPLFVBQVUsR0FBRztBQUMzQyxvQkFBTSxLQUFLO0FBQUEsWUFDYjtBQUFBLFVBQ0Y7QUFFQSxnQkFBTSxXQUFXLFVBQVUsZUFBZTtBQUMxQyxtQkFBUyxVQUFVO0FBQ25CLG1CQUFTLHdCQUF3QjtBQUVqQyxnQkFBTSxTQUFTLFVBQVUsd0JBQXdCLE1BQU07QUFDdkQsaUJBQU8sUUFBUSxRQUFRO0FBRXZCLHFCQUFXLFNBQVMsT0FBTyxlQUFlLEdBQUc7QUFDM0Msa0JBQU0saUJBQWlCLFNBQVMsTUFBTTtBQUNwQyxrQkFBSSxLQUFLLFdBQVcsUUFBUTtBQUMxQixxQkFBSyxTQUFTO0FBQ2QscUJBQUssY0FBYztBQUNuQixxQkFBSyxZQUFZO0FBQ2pCLHFCQUFLLFVBQVU7QUFDZixpQ0FBaUI7QUFBQSxjQUNuQjtBQUFBLFlBQ0YsQ0FBQztBQUFBLFVBQ0g7QUFFQSxlQUFLLFdBQVc7QUFDaEIsZUFBSyxXQUFXO0FBQ2hCLGVBQUssU0FBUztBQUNkLGVBQUssU0FBUztBQUNkLGVBQUssU0FBUyxJQUFJLGFBQWEsU0FBUyxPQUFPO0FBQy9DLGVBQUssY0FBYyxDQUFDO0FBQ3BCLGVBQUssVUFBVTtBQUNmLGVBQUssWUFBWTtBQUNqQixlQUFLLGNBQWM7QUFDbkIsZUFBSyxTQUFTO0FBQ2QsMkJBQWlCO0FBQ2pCLGlCQUFPLEtBQUs7QUFBQSxRQUNkLFNBQVMsS0FBSztBQUNaLGdCQUFNLGFBQWEsS0FBSyxjQUFjLEdBQUc7QUFDekMsY0FBSSxXQUFXO0FBQ2YsY0FBSTtBQUNGLHVCQUFXLE9BQU8sV0FBVyxlQUFlLE9BQU8sU0FBUyxPQUFPO0FBQUEsVUFDckUsUUFBUTtBQUNOLHVCQUFXO0FBQUEsVUFDYjtBQUNBLGtCQUFRLEtBQUssb0NBQW9DLFdBQVcsUUFBUSxTQUFTLFdBQVcsU0FBUztBQUFBLFlBQy9GLFFBQVEsT0FBTyxXQUFXLGNBQWMsT0FBTyxTQUFTO0FBQUEsWUFDeEQsaUJBQWlCLE9BQU8sV0FBVyxjQUFjLE9BQU8sa0JBQWtCO0FBQUEsWUFDMUU7QUFBQSxZQUNBLGFBQWEsV0FBVztBQUFBLFVBQzFCLENBQUM7QUFFRCxlQUFLLFNBQVMsV0FBVztBQUN6QixlQUFLLGNBQWMsV0FBVztBQUM5QixlQUFLLFlBQVksV0FBVztBQUM1QixlQUFLLFVBQVU7QUFDZiwyQkFBaUI7QUFDakIsaUJBQU8sS0FBSztBQUFBLFFBQ2QsVUFBRTtBQUNBLGVBQUssaUJBQWlCO0FBQUEsUUFDeEI7QUFBQSxNQUNGLEdBQUc7QUFFSCxXQUFLLGlCQUFpQjtBQUN0QixhQUFPO0FBQUEsSUFDVDtBQUFBLElBRU8sT0FBTyxRQUFxQixRQUFxQztBQUN0RSxVQUFJLEtBQUssV0FBVyxZQUFZLENBQUMsS0FBSyxZQUFZLENBQUMsS0FBSyxVQUFVO0FBQ2hFLGFBQUssVUFBVTtBQUNmLGVBQU87QUFBQSxNQUNUO0FBRUEsVUFBSSxLQUFLLFNBQVMsVUFBVSxhQUFhO0FBQ3ZDLGFBQUssVUFBVTtBQUNmLGVBQU87QUFBQSxNQUNUO0FBRUEsV0FBSyxTQUFTLHVCQUF1QixLQUFLLE1BQU07QUFHaEQsVUFBSSxRQUFRO0FBQ1osWUFBTSxNQUFNLEtBQUssT0FBTztBQUN4QixlQUFTLElBQUksR0FBRyxJQUFJLEtBQUssS0FBSztBQUM1QixjQUFNLElBQUksS0FBSyxPQUFPLENBQUM7QUFDdkIsaUJBQVMsSUFBSTtBQUFBLE1BQ2Y7QUFDQSxZQUFNLE1BQU0sS0FBSyxLQUFLLFFBQVEsR0FBRztBQUNqQyxXQUFLLFVBQVU7QUFFZixVQUFJLE1BQU0sTUFBTztBQUNmLFlBQUksU0FBUyxLQUFLLGdCQUFnQixNQUFNO0FBQ3RDLGVBQUssWUFBWSxTQUFTO0FBQzFCLGVBQUssY0FBYztBQUFBLFFBQ3JCO0FBQ0EsZUFBTztBQUFBLE1BQ1Q7QUFHQSxZQUFNLGFBQWEsS0FBSyxTQUFTO0FBQ2pDLFlBQU0sVUFBVSxXQUFXLE9BQU8sV0FBVyxDQUFDO0FBQzlDLFlBQU0sVUFBVSxXQUFXLE9BQU8sVUFBVSxDQUFDO0FBQzdDLFlBQU0sU0FBUyxLQUFLLElBQUksR0FBRyxLQUFLLE1BQU0sYUFBYSxPQUFPLENBQUM7QUFDM0QsWUFBTSxTQUFTLEtBQUssSUFBSSxLQUFLLE1BQU0sTUFBTSxDQUFDLElBQUksR0FBRyxLQUFLLEtBQUssYUFBYSxPQUFPLENBQUM7QUFFaEYsVUFBSSxVQUFVLFNBQVMsR0FBRztBQUN4QixlQUFPO0FBQUEsTUFDVDtBQUdBLFlBQU0sU0FBUyxTQUFTO0FBQ3hCLFlBQU0sT0FBTyxJQUFJLGFBQWEsTUFBTTtBQUNwQyxZQUFNLFVBQVUsS0FBSyxNQUFNLE1BQU0sQ0FBQztBQUVsQyxlQUFTLE1BQU0sR0FBRyxNQUFNLFFBQVEsT0FBTztBQUNyQyxZQUFJLE1BQU07QUFDVixpQkFBUyxJQUFJLEdBQUcsSUFBSSxTQUFTLEtBQUs7QUFDaEMsZ0JBQU0sSUFBSSxLQUFLLE9BQU8sQ0FBQyxJQUFJLEtBQUssT0FBTyxJQUFJLEdBQUc7QUFDOUMsaUJBQU8sSUFBSTtBQUFBLFFBQ2I7QUFDQSxhQUFLLEdBQUcsSUFBSTtBQUFBLE1BQ2Q7QUFFQSxZQUFNLFFBQVEsSUFBSSxhQUFhLE1BQU07QUFDckMsWUFBTSxDQUFDLElBQUk7QUFDWCxVQUFJLGFBQWE7QUFDakIsZUFBUyxNQUFNLEdBQUcsTUFBTSxRQUFRLE9BQU87QUFDckMsc0JBQWMsS0FBSyxHQUFHO0FBQ3RCLGNBQU0sR0FBRyxJQUFJLGFBQWEsSUFBSyxLQUFLLEdBQUcsSUFBSSxNQUFPLGFBQWE7QUFBQSxNQUNqRTtBQUdBLFlBQU0sWUFBWTtBQUNsQixVQUFJLFVBQVU7QUFDZCxlQUFTLE1BQU0sUUFBUSxPQUFPLFFBQVEsT0FBTztBQUMzQyxZQUFJLE1BQU0sR0FBRyxJQUFJLFdBQVc7QUFDMUIsaUJBQU8sTUFBTSxLQUFLLFVBQVUsTUFBTSxNQUFNLENBQUMsSUFBSSxNQUFNLEdBQUcsR0FBRztBQUN2RDtBQUFBLFVBQ0Y7QUFDQSxvQkFBVTtBQUNWO0FBQUEsUUFDRjtBQUFBLE1BQ0Y7QUFHQSxVQUFJLFlBQVksSUFBSTtBQUNsQixZQUFJLFNBQVM7QUFDYixpQkFBUyxNQUFNLFFBQVEsT0FBTyxRQUFRLE9BQU87QUFDM0MsY0FBSSxNQUFNLEdBQUcsSUFBSSxRQUFRO0FBQ3ZCLHFCQUFTLE1BQU0sR0FBRztBQUNsQixzQkFBVTtBQUFBLFVBQ1o7QUFBQSxRQUNGO0FBQUEsTUFDRjtBQUVBLFVBQUksWUFBWSxJQUFJO0FBQ2xCLGVBQU87QUFBQSxNQUNUO0FBR0EsVUFBSSxhQUFhO0FBQ2pCLFVBQUksVUFBVSxLQUFLLFVBQVUsU0FBUyxHQUFHO0FBQ3ZDLGNBQU0sS0FBSyxNQUFNLFVBQVUsQ0FBQztBQUM1QixjQUFNLEtBQUssTUFBTSxPQUFPO0FBQ3hCLGNBQU0sS0FBSyxNQUFNLFVBQVUsQ0FBQztBQUM1QixjQUFNLFFBQVEsS0FBSyxJQUFJLEtBQUssS0FBSztBQUNqQyxZQUFJLEtBQUssSUFBSSxLQUFLLElBQUksTUFBTTtBQUMxQix1QkFBYSxXQUFXLEtBQUssTUFBTTtBQUFBLFFBQ3JDO0FBQUEsTUFDRjtBQUVBLFlBQU0sWUFBWSxhQUFhO0FBQy9CLFlBQU0sVUFBVSxLQUFLLElBQUksR0FBRyxLQUFLLElBQUksR0FBRyxJQUFJLE1BQU0sT0FBTyxDQUFDLENBQUM7QUFDM0QsVUFBSSxDQUFDLE9BQU8sU0FBUyxTQUFTLEtBQUssWUFBWSxVQUFVLE9BQU8sWUFBWSxVQUFVLEtBQUs7QUFDekYsZUFBTztBQUFBLE1BQ1Q7QUFFQSxZQUFNLFVBQVUsV0FBVyxTQUFTO0FBR3BDLFdBQUssWUFBWSxLQUFLLE9BQU87QUFDN0IsVUFBSSxLQUFLLFlBQVksU0FBUyxHQUFHO0FBQy9CLGFBQUssWUFBWSxNQUFNO0FBQUEsTUFDekI7QUFDQSxZQUFNLFNBQVMsQ0FBQyxHQUFHLEtBQUssV0FBVyxFQUFFLEtBQUssQ0FBQyxHQUFHLE1BQU0sSUFBSSxDQUFDO0FBQ3pELFlBQU0sZUFBZSxPQUFPLEtBQUssTUFBTSxPQUFPLFNBQVMsQ0FBQyxDQUFDO0FBRXpELFlBQU0sV0FBVyxlQUFlLE9BQU87QUFDdkMsWUFBTSxrQkFBa0IsS0FBSyxNQUFNLFFBQVE7QUFDM0MsWUFBTSxXQUFXLEtBQUssT0FBTyxXQUFXLG1CQUFtQixHQUFHO0FBRTlELFdBQUssZ0JBQWdCO0FBQ3JCLFdBQUssY0FBYztBQUFBLFFBQ2pCO0FBQUEsUUFDQSxNQUFNO0FBQUEsUUFDTjtBQUFBLFFBQ0E7QUFBQSxRQUNBO0FBQUEsUUFDQTtBQUFBLE1BQ0Y7QUFDQSxhQUFPLEtBQUs7QUFBQSxJQUNkO0FBQUEsSUFFTyxVQUFnQjtBQUNyQixVQUFJLEtBQUssUUFBUTtBQUNmLFlBQUk7QUFDRixlQUFLLE9BQU8sV0FBVztBQUFBLFFBQ3pCLFFBQVE7QUFBQSxRQUFDO0FBQ1QsYUFBSyxTQUFTO0FBQUEsTUFDaEI7QUFDQSxVQUFJLEtBQUssUUFBUTtBQUNmLG1CQUFXLFNBQVMsS0FBSyxPQUFPLFVBQVUsR0FBRztBQUMzQyxnQkFBTSxLQUFLO0FBQUEsUUFDYjtBQUNBLGFBQUssU0FBUztBQUFBLE1BQ2hCO0FBQ0EsV0FBSyxXQUFXO0FBQ2hCLFdBQUssV0FBVztBQUNoQixXQUFLLFNBQVM7QUFBQSxJQUNoQjtBQUFBLEVBQ0Y7OztBQ2xoQk8sTUFBTSxzQkFBc0I7QUFHNUIsTUFBTSxrQkFBa0I7QUFPeEIsV0FBUyxXQUFXLGVBQXVCLE9BQXVCO0FBQ3ZFLFdBQU8sS0FBSyxJQUFJLFFBQVEsYUFBYSxJQUFJLGtCQUFrQixLQUFLLE1BQU0sS0FBSyxJQUFJO0FBQUEsRUFDakY7OztBQ0dPLE1BQU0sU0FBd0I7QUFBQSxJQUNuQyxFQUFFLFVBQVUsR0FBRyxZQUFZLE9BQU8sVUFBVSxPQUFPLFdBQVcsT0FBTyxRQUFRLG9CQUFvQixXQUFXLG1CQUFtQjtBQUFBLElBQy9ILEVBQUUsVUFBVSxHQUFHLFlBQVksT0FBTyxVQUFVLE9BQU8sV0FBVyxPQUFPLFFBQVEsb0JBQW9CLFdBQVcsbUJBQW1CO0FBQUEsSUFDL0gsRUFBRSxVQUFVLElBQUksWUFBWSxPQUFPLFVBQVUsT0FBTyxXQUFXLE9BQU8sUUFBUSxvQkFBb0IsV0FBVyxtQkFBbUI7QUFBQSxJQUNoSSxFQUFFLFVBQVUsSUFBSSxZQUFZLE9BQU8sVUFBVSxPQUFPLFdBQVcsTUFBTSxRQUFRLG9CQUFvQixXQUFXLG1CQUFtQjtBQUFBLElBQy9ILEVBQUUsVUFBVSxJQUFJLFlBQVksT0FBTyxVQUFVLE9BQU8sV0FBVyxNQUFNLFFBQVEsb0JBQW9CLFdBQVcsbUJBQW1CO0FBQUEsSUFDL0gsRUFBRSxVQUFVLElBQUksWUFBWSxPQUFPLFVBQVUsT0FBTyxXQUFXLE1BQU0sUUFBUSxvQkFBb0IsV0FBVyxtQkFBbUI7QUFBQSxFQUNqSTtBQUdPLE1BQU0sb0JBQW9CO0FBRzFCLE1BQU0sYUFBYTtBQUVuQixNQUFNLG9CQUFvQixDQUFDLEdBQUcsR0FBRyxHQUFHLEdBQUcsR0FBRyxHQUFHLEVBQUU7QUFFL0MsV0FBUyxtQkFBbUIsT0FBdUI7QUFDeEQsUUFBSSxNQUFNO0FBQ1YsYUFBUyxJQUFJLEdBQUcsSUFBSSxPQUFPLFFBQVEsS0FBSztBQUN0QyxVQUFJLFNBQVMsT0FBTyxDQUFDLEVBQUUsU0FBVSxPQUFNO0FBQUEsSUFDekM7QUFDQSxXQUFPO0FBQUEsRUFDVDs7O0FDM0JBLE1BQU0sVUFBVTtBQUNoQixNQUFNLGFBQWE7QUFDbkIsTUFBTSxxQkFBcUI7QUFDM0IsTUFBTSxtQkFBbUI7QUFDekIsTUFBTSx1QkFBdUI7QUFzQ3RCLFdBQVMsY0FBYyxPQUFlLFFBQStCO0FBQzFFLFVBQU0sVUFBVSxTQUFTLE9BQU8sUUFBUTtBQUl4QyxVQUFNLGVBQWUsU0FBUztBQUM5QixVQUFNLGFBQWEsU0FBUztBQUM1QixVQUFNLFVBQVUsY0FBYyxhQUFhLEtBQUs7QUFDaEQsVUFBTSxhQUFhLGFBQWE7QUFFaEMsVUFBTSxhQUFhLFFBQVEsTUFBTSxLQUFLO0FBQ3RDLFVBQU0sUUFBUSxRQUFRO0FBRXRCLFVBQU0sZ0JBQWdCLGVBQWU7QUFDckMsVUFBTSxrQkFBa0IsS0FBSyxJQUFJLEtBQUssS0FBSyxJQUFJLEtBQUssZUFBZSxJQUFJLENBQUM7QUFDeEUsVUFBTSxZQUFZLGVBQWU7QUFFakMsV0FBTztBQUFBLE1BQ0w7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLElBQ0Y7QUFBQSxFQUNGO0FBRU8sV0FBUyxZQUFZLFVBQWtCLFFBQStCO0FBQzNFLFVBQU0sVUFBVSxLQUFLLElBQUksT0FBTyxLQUFLLElBQUksYUFBYSxJQUFJLE1BQU0sUUFBUSxDQUFDO0FBQ3pFLFdBQU8sT0FBTyxhQUFhLFVBQVUsT0FBTztBQUFBLEVBQzlDO0FBRU8sV0FBUyxZQUFZLEdBQVcsUUFBK0I7QUFDcEUsVUFBTSxPQUFPLE9BQU8sYUFBYSxLQUFLLE9BQU87QUFDN0MsV0FBTyxLQUFLLElBQUksR0FBRyxLQUFLLElBQUksYUFBYSxHQUFHLEdBQUcsQ0FBQztBQUFBLEVBQ2xEO0FBRU8sTUFBTSxlQUFOLE1BQW1CO0FBQUEsSUFDaEI7QUFBQSxJQUVSLFlBQVksS0FBK0I7QUFDekMsV0FBSyxNQUFNO0FBQUEsSUFDYjtBQUFBLElBRU8sT0FBTyxPQUFpQztBQUM3QyxZQUFNLEVBQUUsSUFBSSxJQUFJO0FBQ2hCLFlBQU0sRUFBRSxRQUFRLE9BQU8sSUFBSTtBQUUzQixVQUFJLEtBQUs7QUFDVCxXQUFLLFFBQVEsS0FBSztBQUNsQixXQUFLLFdBQVcsTUFBTSxRQUFRLE1BQU07QUFFcEMsVUFBSSxNQUFNLGlCQUFpQixXQUFXLGVBQWUsV0FBVyxhQUFhLFdBQVcsYUFBYTtBQUNuRyxhQUFLLGVBQWUsS0FBSztBQUFBLE1BQzNCO0FBRUEsVUFBSSxXQUFXLGFBQWEsV0FBVyxZQUFZO0FBQ2pELGFBQUssVUFBVSxLQUFLO0FBQUEsTUFDdEI7QUFFQSxXQUFLLGFBQWEsS0FBSztBQUV2QixVQUFJLE1BQU0saUJBQWlCLFdBQVcsZUFBZSxXQUFXLFlBQVk7QUFDMUUsYUFBSyxrQkFBa0IsS0FBSztBQUFBLE1BQzlCO0FBRUEsVUFBSSxXQUFXLGFBQWE7QUFDMUIsYUFBSyxjQUFjLEtBQUs7QUFBQSxNQUMxQjtBQUVBLFVBQUksV0FBVyxlQUFlLFdBQVcsV0FBVztBQUNsRCxhQUFLLGlCQUFpQixLQUFLO0FBQUEsTUFDN0I7QUFFQSxVQUFJLFdBQVcsV0FBVztBQUN4QixhQUFLLGdCQUFnQixLQUFLO0FBQUEsTUFDNUI7QUFFQSxVQUFJLFFBQVE7QUFBQSxJQUNkO0FBQUEsSUFFUSxZQUFZLEtBQWEsUUFBZ0IsUUFBZ0M7QUFDL0UsWUFBTSxPQUFPLEtBQUssSUFBSSxxQkFBcUIsR0FBRyxHQUFHLEdBQUcsTUFBTTtBQUMxRCxXQUFLLGFBQWEsR0FBRyxHQUFHO0FBQ3hCLFdBQUssYUFBYSxHQUFHLE1BQU07QUFDM0IsYUFBTztBQUFBLElBQ1Q7QUFBQTtBQUFBLElBR1EsUUFBUSxPQUFpQztBQUMvQyxZQUFNLEVBQUUsSUFBSSxJQUFJO0FBQ2hCLFlBQU0sRUFBRSxRQUFRLFlBQVksZ0JBQWdCLFNBQVMsSUFBSTtBQUN6RCxZQUFNLE1BQU0sT0FBTyxVQUFVO0FBQzdCLFlBQU0sT0FBTyxPQUFPLGNBQWM7QUFFbEMsWUFBTSxJQUFJLEtBQUssSUFBSSxHQUFHLEtBQUssSUFBSSxHQUFHLFdBQVcsZ0JBQWdCLENBQUM7QUFDOUQsVUFBSSxLQUFLLEtBQUssZUFBZSxnQkFBZ0I7QUFDM0MsWUFBSSxZQUFZLEtBQUssWUFBWSxJQUFJLFFBQVEsSUFBSSxXQUFXLE9BQU8sTUFBTTtBQUN6RSxZQUFJLFNBQVMsR0FBRyxHQUFHLE9BQU8sT0FBTyxPQUFPLE1BQU07QUFDOUM7QUFBQSxNQUNGO0FBRUEsVUFBSSxZQUFZLEtBQUssWUFBWSxLQUFLLFFBQVEsS0FBSyxXQUFXLE9BQU8sTUFBTTtBQUMzRSxVQUFJLFNBQVMsR0FBRyxHQUFHLE9BQU8sT0FBTyxPQUFPLE1BQU07QUFFOUMsWUFBTSxRQUFRLE9BQU8sU0FBUyxJQUFJO0FBQ2xDLFVBQUksWUFBWSxLQUFLLFlBQVksSUFBSSxRQUFRLElBQUksV0FBVyxPQUFPLE1BQU07QUFDekUsVUFBSSxTQUFTLE9BQU8sR0FBRyxPQUFPLFFBQVEsT0FBTyxPQUFPLE1BQU07QUFFMUQsWUFBTSxPQUFPLElBQUkscUJBQXFCLFFBQVEsSUFBSSxHQUFHLFFBQVEsSUFBSSxDQUFDO0FBQ2xFLFdBQUssYUFBYSxHQUFHLHdCQUF3QjtBQUM3QyxXQUFLLGFBQWEsS0FBSywwQkFBMEI7QUFDakQsV0FBSyxhQUFhLEdBQUcsd0JBQXdCO0FBQzdDLFVBQUksWUFBWTtBQUNoQixVQUFJLFNBQVMsUUFBUSxJQUFJLEdBQUcsSUFBSSxPQUFPLE1BQU07QUFBQSxJQUMvQztBQUFBLElBRVEsV0FBVyxRQUFpQixRQUE2QjtBQUMvRCxZQUFNLEVBQUUsSUFBSSxJQUFJO0FBQ2hCLGlCQUFXLFNBQVMsUUFBUTtBQUMxQixZQUFJLEtBQUs7QUFDVCxZQUFJLFVBQVUsTUFBTSxHQUFHLE1BQU0sUUFBUSxPQUFPLE1BQU07QUFDbEQsWUFBSSxNQUFNLE1BQU0sT0FBTyxNQUFNLEtBQUs7QUFDbEMsWUFBSSxjQUFjLE1BQU07QUFDeEIsWUFBSSxZQUFZO0FBQ2hCLGFBQUssZUFBZSxLQUFLLE1BQU0sU0FBUyxHQUFHLENBQUM7QUFDNUMsWUFBSSxLQUFLO0FBQ1QsWUFBSSxRQUFRO0FBQUEsTUFDZDtBQUFBLElBQ0Y7QUFBQSxJQUVRLGVBQ04sS0FDQSxTQUNBLElBQ0EsSUFDTTtBQUNOLFVBQUksVUFBVTtBQUNkLFVBQUksVUFBVSxNQUFNLEdBQUc7QUFDckIsWUFBSSxJQUFJLE1BQU0sSUFBSSxJQUFJLElBQUksSUFBSSxHQUFHLEtBQUssS0FBSyxDQUFDO0FBQzVDLFlBQUksSUFBSSxNQUFNLElBQUksS0FBSyxJQUFJLElBQUksR0FBRyxLQUFLLEtBQUssQ0FBQztBQUM3QyxZQUFJLElBQUksS0FBSyxJQUFJLEtBQUssSUFBSSxJQUFJLEdBQUcsS0FBSyxLQUFLLENBQUM7QUFDNUMsWUFBSSxJQUFJLEtBQUssSUFBSSxLQUFLLElBQUksSUFBSSxHQUFHLEtBQUssS0FBSyxDQUFDO0FBQzVDLFlBQUksS0FBSyxNQUFNLElBQUksSUFBSSxJQUFJLElBQUksRUFBRTtBQUFBLE1BQ25DLE9BQU87QUFDTCxZQUFJLElBQUksTUFBTSxJQUFJLEtBQUssSUFBSSxJQUFJLEdBQUcsS0FBSyxLQUFLLENBQUM7QUFDN0MsWUFBSSxJQUFJLEtBQUssSUFBSSxLQUFLLElBQUksSUFBSSxHQUFHLEtBQUssS0FBSyxDQUFDO0FBQzVDLFlBQUksSUFBSSxLQUFLLElBQUksSUFBSSxJQUFJLElBQUksR0FBRyxLQUFLLEtBQUssQ0FBQztBQUMzQyxZQUFJLEtBQUssTUFBTSxJQUFJLElBQUksSUFBSSxJQUFJLEVBQUU7QUFBQSxNQUNuQztBQUNBLFVBQUksVUFBVTtBQUFBLElBQ2hCO0FBQUEsSUFFUSxlQUFlLE9BQWlDO0FBQ3RELFlBQU0sRUFBRSxJQUFJLElBQUk7QUFDaEIsWUFBTSxFQUFFLFFBQVEsUUFBUSxZQUFZLEtBQUssSUFBSTtBQUM3QyxZQUFNLG1CQUFtQixhQUFhLFdBQVcsaUJBQWlCO0FBQ2xFLFlBQU0sa0JBQWtCLEtBQUssTUFBTSxLQUFLLFFBQVE7QUFHaEQsVUFBSSxLQUFLO0FBQ1QsVUFBSSxZQUFZO0FBQ2hCLFVBQUksU0FBUyxHQUFHLE9BQU8sVUFBVSxJQUFJLE9BQU8sWUFBWSxPQUFPLGFBQWEsRUFBRTtBQUc5RSxVQUFJLGNBQWMsTUFBTSxXQUFXLFdBQVc7QUFDNUMsY0FBTSxVQUFVLFlBQVksa0JBQWtCLE1BQU07QUFDcEQsWUFBSSxLQUFLO0FBQ1QsWUFBSSxjQUFjO0FBQ2xCLFlBQUksWUFBWTtBQUNoQixZQUFJLFlBQVksQ0FBQyxHQUFHLENBQUMsQ0FBQztBQUN0QixZQUFJLFVBQVU7QUFDZCxZQUFJLE9BQU8sT0FBTyxZQUFZLE9BQU87QUFDckMsWUFBSSxPQUFPLFdBQVcsR0FBRyxPQUFPO0FBQ2hDLFlBQUksT0FBTztBQUNYLFlBQUksUUFBUTtBQUFBLE1BQ2Q7QUFFQSxZQUFNLFdBQVcsT0FBTyxVQUFVLEtBQUs7QUFDdkMsVUFBSSxPQUFPLE9BQU8sUUFBUTtBQUMxQixVQUFJLFlBQVk7QUFDaEIsVUFBSSxlQUFlO0FBRW5CLGVBQVMsSUFBSSxHQUFHLElBQUksWUFBWSxLQUFLO0FBQ25DLGNBQU0sSUFBSSxZQUFZLEdBQUcsTUFBTTtBQUMvQixjQUFNLE9BQU8sT0FBTyxXQUFXO0FBQy9CLGNBQU0sVUFBVSxjQUFjLElBQUk7QUFDbEMsY0FBTSxXQUFXLGVBQWUsUUFBUSxNQUFNLG9CQUFvQixNQUFNLFdBQVc7QUFDbkYsY0FBTSxpQkFBaUIsTUFBTSxXQUFXLGVBQWUsTUFBTTtBQUM3RCxjQUFNLFlBQVksTUFBTSxtQkFBbUIsS0FBSztBQUdoRCxZQUFJLFdBQVcsWUFBWSxnQkFBZ0I7QUFDekMsY0FBSSxjQUNGLFlBQVksaUJBQ1IsNEJBQ0E7QUFDTixjQUFJLFlBQVksWUFBWSxpQkFBaUIsTUFBTTtBQUNuRCxjQUFJLFVBQVU7QUFDZCxjQUFJLE9BQU8sT0FBTyxhQUFhLEdBQUcsQ0FBQztBQUNuQyxjQUFJLE9BQU8sT0FBTyxZQUFZLENBQUM7QUFDL0IsY0FBSSxPQUFPO0FBQUEsUUFDYixPQUFPO0FBQ0wsY0FBSSxjQUFjO0FBQ2xCLGNBQUksWUFBWTtBQUNoQixjQUFJLFVBQVU7QUFDZCxjQUFJLE9BQU8sT0FBTyxhQUFhLEdBQUcsQ0FBQztBQUNuQyxjQUFJLE9BQU8sT0FBTyxZQUFZLENBQUM7QUFDL0IsY0FBSSxPQUFPO0FBQUEsUUFDYjtBQUdBLGNBQU0sWUFBWSxXQUFXLFlBQVksYUFBYTtBQUN0RCxZQUFJLFdBQVc7QUFDYixnQkFBTSxRQUFRLGVBQWUsSUFBSTtBQUNqQyxjQUFJLFlBQVksZ0JBQWdCO0FBQzlCLGdCQUFJLFlBQVk7QUFDaEIsaUJBQUssVUFBVSxLQUFLLEdBQUcsSUFBSSxHQUFHLE9BQU8sYUFBYSxJQUFJLElBQUksQ0FBQztBQUMzRCxnQkFBSSxLQUFLO0FBQ1QsZ0JBQUksWUFBWTtBQUNoQixnQkFBSSxTQUFTLE9BQU8sT0FBTyxhQUFhLEdBQUcsSUFBSSxHQUFHO0FBQUEsVUFDcEQsV0FBVyxXQUFXO0FBQ3BCLGdCQUFJLFlBQVk7QUFDaEIsZ0JBQUksU0FBUyxPQUFPLE9BQU8sYUFBYSxHQUFHLElBQUksR0FBRztBQUFBLFVBQ3BELE9BQU87QUFDTCxnQkFBSSxZQUFZO0FBQ2hCLGdCQUFJLFNBQVMsT0FBTyxPQUFPLGFBQWEsR0FBRyxJQUFJLEdBQUc7QUFBQSxVQUNwRDtBQUFBLFFBQ0Y7QUFBQSxNQUNGO0FBRUEsVUFBSSxRQUFRO0FBQUEsSUFDZDtBQUFBLElBRVEsVUFBVSxPQUFpQztBQUNqRCxZQUFNLEVBQUUsSUFBSSxJQUFJO0FBQ2hCLFlBQU0sRUFBRSxPQUFPLFFBQVEsUUFBUSxLQUFLLElBQUk7QUFDeEMsWUFBTSxTQUFTLEtBQUssSUFBSSxHQUFHLE9BQU8sWUFBWSxDQUFDO0FBQy9DLFlBQU0sWUFBWTtBQUVsQixpQkFBVyxRQUFRLE9BQU87QUFDeEIsY0FBTSxhQUFhLFlBQVksS0FBSyxnQkFBZ0IsTUFBTTtBQUMxRCxjQUFNLFNBQVMsYUFBYSxLQUFLO0FBQ2pDLGNBQU0sWUFBWSxhQUFhLEtBQUs7QUFFcEMsWUFBSSxLQUFLO0FBQ1QsWUFBSSxLQUFLLFNBQVM7QUFFaEIsY0FBSSxZQUFZO0FBQ2hCLGNBQUksY0FBYztBQUNsQixjQUFJLGFBQWE7QUFBQSxRQUNuQixPQUFPO0FBQ0wsY0FBSSxZQUFZO0FBQUEsUUFDbEI7QUFDQSxhQUFLLFVBQVUsS0FBSyxLQUFLLEdBQUcsQ0FBQyxXQUFXLEtBQUssT0FBTyxTQUFTLFdBQVcsTUFBTTtBQUM5RSxZQUFJLEtBQUs7QUFDVCxhQUFLLFVBQVUsS0FBSyxLQUFLLEdBQUcsV0FBVyxLQUFLLE9BQU8sT0FBTyxTQUFTLFlBQVksV0FBVyxNQUFNO0FBQ2hHLFlBQUksS0FBSztBQUNULFlBQUksUUFBUTtBQUdaLGNBQU0sV0FBVyxpQkFBaUIsT0FBTyxXQUFXLEtBQUssY0FBYztBQUN2RSxZQUFJLEtBQUs7QUFDVCxZQUFJLE9BQU8sT0FBTyxLQUFLLE1BQU0sT0FBTyxlQUFlLElBQUksQ0FBQyxNQUFNLE9BQU87QUFDckUsWUFBSSxZQUFZO0FBQ2hCLFlBQUksWUFBWTtBQUNoQixZQUFJLGVBQWU7QUFDbkIsWUFBSSxTQUFTLFVBQVUsS0FBSyxJQUFJLEtBQUssUUFBUSxHQUFHLGFBQWEsQ0FBQztBQUM5RCxZQUFJLFFBQVE7QUFBQSxNQUNkO0FBQUEsSUFFRjtBQUFBLElBRVEsYUFBYSxPQUFpQztBQUNwRCxZQUFNLEVBQUUsSUFBSSxJQUFJO0FBQ2hCLFlBQU0sRUFBRSxNQUFNLE9BQU8sSUFBSTtBQUN6QixZQUFNLFFBQVEsT0FBTztBQUVyQixVQUFJLEtBQUs7QUFDVCxVQUFJLFVBQVUsS0FBSyxHQUFHLEtBQUssQ0FBQztBQUM1QixVQUFJLE9BQU8sS0FBSyxJQUFJO0FBQ3BCLFVBQUksTUFBTSxPQUFPLEtBQUs7QUFDdEIsVUFBSSxXQUFXO0FBQ2YsVUFBSSxVQUFVO0FBRWQsWUFBTSxPQUFPO0FBQ2IsWUFBTSxVQUFVO0FBR2hCLFVBQUksWUFBWTtBQUNoQixVQUFJLGNBQWM7QUFDbEIsVUFBSSxZQUFZO0FBQ2hCLFVBQUksVUFBVTtBQUNkLFVBQUksT0FBTyxLQUFLLEVBQUU7QUFDbEIsVUFBSSxPQUFPLEtBQUssR0FBRztBQUNuQixVQUFJLGlCQUFpQixLQUFLLElBQUksS0FBSyxFQUFFO0FBQ3JDLFVBQUksT0FBTyxLQUFLLENBQUM7QUFDakIsVUFBSSxPQUFPLEtBQUssQ0FBQztBQUNqQixVQUFJLGlCQUFpQixLQUFLLEdBQUcsS0FBSyxFQUFFO0FBQ3BDLFVBQUksT0FBTyxLQUFLLENBQUM7QUFDakIsVUFBSSxVQUFVO0FBQ2QsVUFBSSxLQUFLO0FBQ1QsVUFBSSxPQUFPO0FBR1gsVUFBSSxVQUFVO0FBQ2QsVUFBSSxPQUFPLEtBQUssR0FBRztBQUNuQixVQUFJLE9BQU8sSUFBSSxHQUFHO0FBQ2xCLFVBQUksaUJBQWlCLElBQUksS0FBSyxJQUFJLEdBQUc7QUFDckMsVUFBSSxPQUFPLElBQUksRUFBRTtBQUNqQixVQUFJLGlCQUFpQixJQUFJLElBQUksSUFBSSxFQUFFO0FBQ25DLFVBQUksT0FBTyxLQUFLLEVBQUU7QUFDbEIsVUFBSSxpQkFBaUIsS0FBSyxJQUFJLEtBQUssRUFBRTtBQUNyQyxVQUFJLE9BQU8sS0FBSyxHQUFHO0FBQ25CLFVBQUksaUJBQWlCLEtBQUssS0FBSyxLQUFLLEdBQUc7QUFDdkMsVUFBSSxVQUFVO0FBQ2QsVUFBSSxLQUFLO0FBQ1QsVUFBSSxPQUFPO0FBR1gsVUFBSSxZQUFZO0FBQ2hCLFVBQUksWUFBWTtBQUNoQixVQUFJLFVBQVU7QUFDZCxVQUFJLE9BQU8sSUFBSSxFQUFFO0FBQ2pCLFVBQUksT0FBTyxJQUFJLEVBQUU7QUFDakIsVUFBSSxPQUFPLElBQUksQ0FBQztBQUNoQixVQUFJLFVBQVU7QUFDZCxVQUFJLEtBQUs7QUFDVCxVQUFJLE9BQU87QUFHWCxVQUFJLFlBQVk7QUFDaEIsVUFBSSxVQUFVO0FBQ2QsVUFBSSxJQUFJLE1BQU0sTUFBTSxLQUFLLEdBQUcsS0FBSyxLQUFLLENBQUM7QUFDdkMsVUFBSSxLQUFLO0FBR1QsWUFBTSxPQUFPLEtBQUssSUFBSSxLQUFLLFNBQVMsSUFBSTtBQUN4QyxVQUFJLEtBQUs7QUFDVCxVQUFJLFVBQVUsSUFBSSxFQUFFO0FBQ3BCLFVBQUksT0FBTyxNQUFNLElBQUk7QUFDckIsVUFBSSxZQUFZO0FBQ2hCLFVBQUksY0FBYztBQUNsQixVQUFJLFlBQVk7QUFDaEIsVUFBSSxVQUFVO0FBQ2QsVUFBSSxRQUFRLEdBQUcsR0FBRyxJQUFJLEtBQUssR0FBRyxHQUFHLEtBQUssS0FBSyxDQUFDO0FBQzVDLFVBQUksS0FBSztBQUNULFVBQUksT0FBTztBQUNYLFVBQUksUUFBUTtBQUVaLFVBQUksUUFBUTtBQUFBLElBQ2Q7QUFBQSxJQUVRLGtCQUFrQixPQUFpQztBQUN6RCxZQUFNLEVBQUUsSUFBSSxJQUFJO0FBQ2hCLFlBQU0sRUFBRSxNQUFNLGFBQWEsWUFBWSxPQUFPLElBQUk7QUFDbEQsVUFBSSxDQUFDLFlBQWE7QUFFbEIsWUFBTSxZQUNKLGVBQWUsUUFBUSxLQUFLLElBQUksS0FBSyxXQUFXLFdBQVcsY0FBYyxLQUFLO0FBRWhGLFlBQU0sU0FBUyxLQUFLO0FBQ3BCLFlBQU0sU0FBUyxLQUFLLElBQUksT0FBTyxVQUFVLEdBQUcsS0FBSyxJQUFJLEtBQUssT0FBTyxrQkFBa0IsRUFBRTtBQUVyRixVQUFJLEtBQUs7QUFDVCxZQUFNLFdBQVcsT0FBTyxVQUFVLEtBQUs7QUFDdkMsVUFBSSxPQUFPLE9BQU8sUUFBUTtBQUMxQixZQUFNLFFBQVEsSUFBSSxZQUFZLFdBQVcsRUFBRTtBQUMzQyxZQUFNLFFBQVEsS0FBSyxJQUFJLElBQUksUUFBUSxFQUFFO0FBQ3JDLFlBQU0sUUFBUTtBQUVkLFVBQUksWUFBWSxZQUFZLFlBQVk7QUFDeEMsV0FBSyxVQUFVLEtBQUssU0FBUyxRQUFRLEdBQUcsU0FBUyxRQUFRLEdBQUcsT0FBTyxPQUFPLElBQUk7QUFDOUUsVUFBSSxLQUFLO0FBRVQsVUFBSSxjQUFjLFlBQVksWUFBWTtBQUMxQyxVQUFJLFlBQVk7QUFDaEIsV0FBSyxVQUFVLEtBQUssU0FBUyxRQUFRLEdBQUcsU0FBUyxRQUFRLEdBQUcsT0FBTyxPQUFPLElBQUk7QUFDOUUsVUFBSSxPQUFPO0FBRVgsVUFBSSxZQUFZLFlBQVksWUFBWTtBQUN4QyxVQUFJLFlBQVk7QUFDaEIsVUFBSSxlQUFlO0FBQ25CLFVBQUksU0FBUyxhQUFhLFFBQVEsU0FBUyxHQUFHO0FBQzlDLFVBQUksUUFBUTtBQUFBLElBQ2Q7QUFBQSxJQUVRLGNBQWMsT0FBaUM7QUFDckQsWUFBTSxFQUFFLElBQUksSUFBSTtBQUNoQixZQUFNLEVBQUUsUUFBUSxnQkFBZ0IsT0FBTyxJQUFJO0FBQzNDLFVBQUksa0JBQWtCLEVBQUc7QUFFekIsWUFBTSxLQUFLLE9BQU8sUUFBUTtBQUMxQixZQUFNLEtBQUssT0FBTyxTQUFTO0FBRTNCLFVBQUksS0FBSztBQUNULFVBQUksT0FBTyxPQUFPLEtBQUssTUFBTSxPQUFPLFNBQVMsS0FBSyxDQUFDLE1BQU0sT0FBTztBQUNoRSxVQUFJLFlBQVk7QUFDaEIsVUFBSSxZQUFZO0FBQ2hCLFVBQUksZUFBZTtBQUNuQixVQUFJLFNBQVMsT0FBTyxjQUFjLEdBQUcsSUFBSSxFQUFFO0FBRzNDLFlBQU0sUUFBUSxtQkFBbUIsaUJBQWlCLE9BQU8sUUFBUSxDQUFDO0FBQ2xFLFlBQU0sS0FBSyxLQUFLLE1BQU0sT0FBTyxTQUFTLE1BQU07QUFDNUMsVUFBSSxPQUFPLE9BQU8sRUFBRSxNQUFNLE9BQU87QUFDakMsVUFBSSxZQUFZO0FBQ2hCLFlBQU0sS0FBSyxPQUFPLFNBQVM7QUFDM0IsWUFBTSxRQUFRLElBQUksWUFBWSxLQUFLLEVBQUU7QUFDckMsWUFBTSxRQUFRLEtBQUs7QUFDbkIsWUFBTSxTQUFTLE1BQU0sUUFBUSxRQUFRLEtBQUs7QUFDMUMsVUFBSSxZQUFZO0FBQ2hCLFVBQUksU0FBUyxPQUFPLFFBQVEsRUFBRTtBQUU5QixZQUFNLEtBQUssU0FBUyxRQUFRO0FBQzVCLFVBQUksVUFBVTtBQUNkLFVBQUksT0FBTyxJQUFJLEtBQUssS0FBSyxJQUFJO0FBQzdCLFVBQUksT0FBTyxLQUFLLEtBQUssS0FBSyxLQUFLLEtBQUssSUFBSTtBQUN4QyxVQUFJLE9BQU8sS0FBSyxLQUFLLE1BQU0sS0FBSyxLQUFLLEdBQUc7QUFDeEMsVUFBSSxPQUFPLEtBQUssS0FBSyxNQUFNLEtBQUssS0FBSyxHQUFHO0FBQ3hDLFVBQUksT0FBTyxLQUFLLEtBQUssS0FBSyxLQUFLLEtBQUssSUFBSTtBQUN4QyxVQUFJLE9BQU8sSUFBSSxLQUFLLEtBQUssSUFBSTtBQUM3QixVQUFJLFVBQVU7QUFDZCxVQUFJLEtBQUs7QUFDVCxVQUFJLGNBQWM7QUFDbEIsVUFBSSxZQUFZLEtBQUssSUFBSSxLQUFLLEtBQUssR0FBRztBQUN0QyxVQUFJLFVBQVU7QUFDZCxVQUFJLFVBQVU7QUFDZCxVQUFJLElBQUksS0FBSyxLQUFLLE1BQU0sSUFBSSxLQUFLLE1BQU0sTUFBTSxHQUFHO0FBQ2hELFVBQUksT0FBTztBQUNYLFVBQUksUUFBUTtBQUFBLElBQ2Q7QUFBQSxJQUVRLGlCQUFpQixPQUFpQztBQUN4RCxZQUFNLEVBQUUsSUFBSSxJQUFJO0FBQ2hCLFlBQU0sRUFBRSxRQUFRLE9BQU8sU0FBUyxJQUFJO0FBRXBDLFlBQU0sT0FBTyxPQUFPLFVBQVUsS0FBSztBQUNuQyxZQUFNLFlBQVksT0FBTyxVQUFVLEtBQUs7QUFDeEMsWUFBTSxlQUFlLE9BQU8sVUFBVSxLQUFLLE1BQU0sWUFBWTtBQUM3RCxZQUFNLElBQUksT0FBTyxRQUFRLGNBQWM7QUFDdkMsWUFBTSxJQUFJLE9BQU8sVUFBVSxLQUFLO0FBR2hDLFlBQU0sUUFBUSxLQUFLLElBQUksR0FBRyxJQUFJLFdBQVcsR0FBRztBQUU1QyxVQUFJLEtBQUs7QUFDVCxVQUFJLFlBQVk7QUFDaEIsV0FBSyxVQUFVLEtBQUssR0FBRyxHQUFHLE1BQU0sTUFBTSxFQUFFO0FBQ3hDLFVBQUksS0FBSztBQUNULFVBQUksUUFBUSxHQUFHO0FBQ2IsWUFBSSxZQUFZLHVCQUF1QixPQUFPLE9BQU8sUUFBUSxDQUFDLENBQUM7QUFDL0QsYUFBSyxVQUFVLEtBQUssR0FBRyxHQUFHLE1BQU0sTUFBTSxFQUFFO0FBQ3hDLFlBQUksS0FBSztBQUFBLE1BQ1g7QUFFQSxVQUFJLFlBQVk7QUFDaEIsVUFBSSxlQUFlO0FBQ25CLFVBQUksWUFBWTtBQUNoQixVQUFJLE9BQU8sT0FBTyxPQUFPLFVBQVUsS0FBSyxFQUFFLE1BQU0sT0FBTztBQUN2RCxVQUFJLFNBQVMsU0FBUyxJQUFJLE9BQU8sR0FBRyxJQUFJLE9BQU8sSUFBSTtBQUNuRCxVQUFJLFlBQVk7QUFDaEIsVUFBSSxPQUFPLE9BQU8sT0FBTyxVQUFVLEtBQUssRUFBRSxNQUFNLE9BQU87QUFDdkQsVUFBSSxTQUFTLE9BQU8sS0FBSyxHQUFHLElBQUksT0FBTyxHQUFHLElBQUksT0FBTyxJQUFJO0FBQ3pELFVBQUksUUFBUTtBQUVaLFVBQUksTUFBTSxhQUFhLE1BQU07QUFDM0IsYUFBSyxnQkFBZ0IsSUFBSSxJQUFJLEdBQUcsTUFBTSxNQUFNLFFBQVE7QUFBQSxNQUN0RDtBQUFBLElBQ0Y7QUFBQTtBQUFBLElBR1EsZ0JBQWdCLE9BQWlDO0FBQ3ZELFlBQU0sRUFBRSxJQUFJLElBQUk7QUFDaEIsWUFBTSxFQUFFLFFBQVEsVUFBVSxXQUFXLElBQUk7QUFDekMsVUFBSSxlQUFlLEtBQUssV0FBVyxLQUFLLFdBQVcscUJBQXNCO0FBRXpFLFlBQU0sT0FBTyxLQUFLLElBQUksR0FBRyxXQUFXLE9BQU8sdUJBQXVCLFlBQVksSUFBSTtBQUNsRixZQUFNLFFBQVEsU0FBUyxhQUFhLENBQUM7QUFDckMsWUFBTSxLQUFLLEtBQUssTUFBTSxPQUFPLFNBQVMsTUFBTTtBQUU1QyxVQUFJLEtBQUs7QUFDVCxVQUFJLGNBQWMsS0FBSyxJQUFJLEdBQUcsSUFBSTtBQUNsQyxVQUFJLE9BQU8sT0FBTyxFQUFFLE1BQU0sT0FBTztBQUNqQyxZQUFNLElBQUksSUFBSSxZQUFZLEtBQUssRUFBRSxRQUFRLEtBQUs7QUFDOUMsWUFBTSxJQUFJLEtBQUs7QUFDZixZQUFNLElBQUksT0FBTyxRQUFRLElBQUksSUFBSTtBQUNqQyxZQUFNLElBQUksT0FBTyxTQUFTLFFBQVEsSUFBSTtBQUN0QyxVQUFJLFlBQVk7QUFDaEIsV0FBSyxVQUFVLEtBQUssR0FBRyxHQUFHLEdBQUcsR0FBRyxJQUFJLENBQUM7QUFDckMsVUFBSSxLQUFLO0FBQ1QsVUFBSSxZQUFZO0FBQ2hCLFVBQUksWUFBWTtBQUNoQixVQUFJLGVBQWU7QUFDbkIsVUFBSSxTQUFTLE9BQU8sT0FBTyxRQUFRLEdBQUcsSUFBSSxJQUFJLElBQUksQ0FBQztBQUNuRCxVQUFJLFFBQVE7QUFBQSxJQUNkO0FBQUEsSUFFUSxnQkFBZ0IsUUFBZ0IsR0FBVyxHQUFXLE9BQXFCO0FBQ2pGLFlBQU0sRUFBRSxJQUFJLElBQUk7QUFDaEIsWUFBTSxJQUFJO0FBQ1YsWUFBTSxJQUFJLFNBQVM7QUFDbkIsVUFBSSxLQUFLO0FBQ1QsVUFBSSxZQUFZO0FBQ2hCLFdBQUssVUFBVSxLQUFLLEdBQUcsR0FBRyxHQUFHLEdBQUcsQ0FBQztBQUNqQyxVQUFJLEtBQUs7QUFDVCxVQUFJLGNBQWM7QUFDbEIsVUFBSSxZQUFZO0FBQ2hCLFdBQUssVUFBVSxLQUFLLEdBQUcsR0FBRyxHQUFHLEdBQUcsQ0FBQztBQUNqQyxVQUFJLE9BQU87QUFFWCxZQUFNLFFBQVEsS0FBSyxJQUFJLEdBQUcsS0FBSyxJQUFJLEdBQUcsS0FBSyxDQUFDLEtBQUssSUFBSTtBQUNyRCxVQUFJLFFBQVEsS0FBSztBQUNmLFlBQUksWUFBWSxRQUFRLE1BQU0sWUFBWTtBQUMxQyxhQUFLLFVBQVUsS0FBSyxJQUFJLEdBQUcsSUFBSSxJQUFJLElBQUksT0FBTyxJQUFJLEdBQUcsT0FBTyxDQUFDO0FBQzdELFlBQUksS0FBSztBQUFBLE1BQ1g7QUFDQSxVQUFJLFFBQVE7QUFBQSxJQUNkO0FBQUEsSUFFUSxVQUNOLEtBQ0EsR0FDQSxHQUNBLEdBQ0EsR0FDQSxHQUNNO0FBQ04sWUFBTSxTQUFTLEtBQUssSUFBSSxHQUFHLElBQUksR0FBRyxJQUFJLENBQUM7QUFDdkMsVUFBSSxVQUFVO0FBQ2QsVUFBSSxPQUFPLElBQUksUUFBUSxDQUFDO0FBQ3hCLFVBQUksTUFBTSxJQUFJLEdBQUcsR0FBRyxJQUFJLEdBQUcsSUFBSSxHQUFHLE1BQU07QUFDeEMsVUFBSSxNQUFNLElBQUksR0FBRyxJQUFJLEdBQUcsR0FBRyxJQUFJLEdBQUcsTUFBTTtBQUN4QyxVQUFJLE1BQU0sR0FBRyxJQUFJLEdBQUcsR0FBRyxHQUFHLE1BQU07QUFDaEMsVUFBSSxNQUFNLEdBQUcsR0FBRyxJQUFJLEdBQUcsR0FBRyxNQUFNO0FBQ2hDLFVBQUksVUFBVTtBQUFBLElBQ2hCO0FBQUEsRUFDRjs7O0FDNWpCQSxNQUFNLHVCQUF1QjtBQUV0QixNQUFNLGdCQUFOLE1BQW9CO0FBQUEsSUFDakI7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBRUE7QUFBQSxJQUNBLFNBQXFCO0FBQUEsSUFDckIsU0FBc0IsY0FBYyxtQkFBbUIsZ0JBQWdCO0FBQUEsSUFDdkUsUUFBUTtBQUFBLElBQ1IsWUFBWTtBQUFBLElBQ1osZUFBZSxtQkFBbUI7QUFBQSxJQUNsQyxjQUFjLG1CQUFtQjtBQUFBLElBQ2pDLFNBQVM7QUFBQSxJQUNULE9BQU87QUFBQSxJQUVQLGlCQUFpQjtBQUFBLElBQ2pCLG9CQUFvQjtBQUFBLElBRXBCO0FBQUEsSUFDQSxRQUFnQixDQUFDO0FBQUEsSUFDakIsU0FBa0IsQ0FBQztBQUFBLElBQ25CLGFBQWE7QUFBQSxJQUNiLG1CQUFtQjtBQUFBLElBQ25CLGFBQWE7QUFBQSxJQUNiLGFBQWE7QUFBQSxJQUNiLGlCQUFpQjtBQUFBLElBQ2pCLGdCQUFnQjtBQUFBLElBQ2hCLGNBQWM7QUFBQSxJQUVkLFFBQXVCO0FBQUEsSUFDdkIsY0FBYztBQUFBLElBQ2Qsc0JBQTJDO0FBQUEsSUFFM0MsbUJBQW1CO0FBQUEsSUFDbkIsbUJBQW1CO0FBQUEsSUFDbkIsa0JBQWtCO0FBQUEsSUFDbEIsa0JBQWlDO0FBQUEsSUFFekMsWUFBWSxRQUEyQixXQUE0QjtBQUNqRSxXQUFLLFNBQVM7QUFDZCxZQUFNLE1BQU0sT0FBTyxXQUFXLElBQUk7QUFDbEMsVUFBSSxDQUFDLEtBQUs7QUFDUixjQUFNLElBQUksTUFBTSx3Q0FBd0M7QUFBQSxNQUMxRDtBQUNBLFdBQUssTUFBTTtBQUNYLFdBQUssV0FBVyxJQUFJLGFBQWEsR0FBRztBQUNwQyxXQUFLLFFBQVEsSUFBSSxhQUFhO0FBQzlCLFdBQUssZ0JBQWdCLElBQUksY0FBYztBQUN2QyxXQUFLLFlBQVk7QUFFakIsV0FBSyxTQUFTLGNBQWMsT0FBTyxjQUFjLEtBQUssT0FBTyxlQUFlLEdBQUc7QUFDL0UsV0FBSyxPQUFPLEtBQUssa0JBQWtCO0FBQ25DLFdBQUssV0FBVztBQUNoQixXQUFLLE9BQU87QUFDWixXQUFLLFdBQVc7QUFDaEIsV0FBSyxxQkFBcUI7QUFBQSxJQUM1QjtBQUFBLElBRUEsTUFBYSxPQUFzQjtBQUVqQyxZQUFNLFFBQVEsTUFBTSxVQUE4QixtQkFBbUIsa0JBQWtCO0FBQ3ZGLFlBQU0sU0FBb0I7QUFBQSxRQUN4QixHQUFHO0FBQUEsUUFDSCxHQUFJLFNBQVMsT0FBTyxVQUFVLFdBQVcsUUFBUSxDQUFDO0FBQUEsTUFDcEQ7QUFDQSxXQUFLLFlBQVksT0FBTyxTQUFTLE9BQU8sU0FBUyxLQUFLLE9BQU8sYUFBYSxJQUFJLE9BQU8sWUFBWTtBQUNqRyxXQUFLLFNBQVMsY0FBYyxPQUFPLGdCQUFnQjtBQUNuRCxXQUFLLGVBQWUsT0FBTyxPQUFPLGlCQUFpQixZQUFZLE9BQU8sZUFBZTtBQUNyRixXQUFLLGNBQWMsT0FBTyxPQUFPLGdCQUFnQixZQUFZLE9BQU8sY0FBYztBQUVsRixXQUFLLHNCQUFzQjtBQUFBLFFBQ3pCLE9BQU87QUFBQSxVQUNMLGlCQUFpQjtBQUFBLFlBQ2YsZUFBZTtBQUFBLFlBQ2YsV0FBVyxLQUFLO0FBQUEsWUFDaEIsa0JBQWtCLEtBQUssT0FBTztBQUFBLFlBQzlCLGNBQWMsS0FBSztBQUFBLFlBQ25CLGFBQWEsS0FBSztBQUFBLFVBQ3BCO0FBQUEsUUFDRjtBQUFBLFFBQ0EsRUFBRSxZQUFZLElBQU07QUFBQSxNQUN0QjtBQUVBLFdBQUssY0FBYyxrQkFBa0I7QUFDckMsV0FBSyxtQkFBbUIsZUFBZSxLQUFLLE9BQU8sUUFBUTtBQUMzRCxXQUFLLFVBQVU7QUFDZixXQUFLLFVBQVU7QUFBQSxJQUNqQjtBQUFBLElBRVEsY0FBdUI7QUFDN0IsYUFBTyxLQUFLLGVBQWUsS0FBSyxjQUFjLFNBQVM7QUFBQSxJQUN6RDtBQUFBLElBRVEsd0JBQThCO0FBQ3BDLFVBQ0UsQ0FBQyxLQUFLLGVBQ04sQ0FBQyxLQUFLLGNBQWMsU0FBUyxNQUM1QixLQUFLLFdBQVcsZUFBZSxLQUFLLFdBQVcsWUFDaEQ7QUFDQSxhQUFLLFNBQVM7QUFDZCxhQUFLLFFBQVEsQ0FBQztBQUNkLGFBQUssS0FBSyxpQkFBaUI7QUFBQSxNQUM3QjtBQUNBLFdBQUssVUFBVTtBQUFBLElBQ2pCO0FBQUEsSUFFUSxvQkFBK0I7QUFDckMsWUFBTSxZQUFZO0FBQ2xCLGFBQU87QUFBQSxRQUNMLEdBQUcsS0FBSyxPQUFPO0FBQUEsUUFDZixHQUFHLFlBQVksV0FBVyxLQUFLLE1BQU07QUFBQSxRQUNyQyxVQUFVO0FBQUEsUUFDVixnQkFBZ0I7QUFBQSxRQUNoQixXQUFXO0FBQUEsUUFDWCxXQUFXO0FBQUEsUUFDWCxNQUFNO0FBQUEsUUFDTixTQUFTO0FBQUEsTUFDWDtBQUFBLElBQ0Y7QUFBQSxJQUVRLGFBQW1CO0FBRXpCLFlBQU0sSUFBSSxLQUFLLE9BQU87QUFDdEIsV0FBSyxTQUFTO0FBQUEsUUFDWixFQUFFLEdBQUcsSUFBSSxNQUFNLE9BQU8sS0FBSyxPQUFPLEdBQUssT0FBTyxHQUFHLFNBQVMsTUFBTSxTQUFTLEVBQUU7QUFBQSxRQUMzRSxFQUFFLEdBQUcsSUFBSSxNQUFNLE9BQU8sTUFBTSxPQUFPLE1BQU0sT0FBTyxHQUFHLFNBQVMsTUFBTSxTQUFTLEVBQUU7QUFBQSxRQUM3RSxFQUFFLEdBQUcsSUFBSSxNQUFNLE9BQU8sT0FBTyxPQUFPLE1BQU0sT0FBTyxHQUFHLFNBQVMsTUFBTSxTQUFTLEVBQUU7QUFBQSxRQUM5RSxFQUFFLEdBQUcsSUFBSSxNQUFNLE9BQU8sT0FBTyxPQUFPLE1BQU0sT0FBTyxHQUFHLFNBQVMsTUFBTSxTQUFTLEVBQUU7QUFBQSxRQUM5RSxFQUFFLEdBQUcsSUFBSSxNQUFNLE9BQU8sT0FBTyxPQUFPLEtBQUssT0FBTyxHQUFHLFNBQVMsTUFBTSxTQUFTLEVBQUU7QUFBQSxNQUMvRTtBQUFBLElBQ0Y7QUFBQSxJQUVPLFNBQWU7QUFDcEIsWUFBTSxRQUFRLEtBQUssSUFBSSxLQUFLLE9BQU8sVUFBVTtBQUM3QyxZQUFNLFNBQVMsS0FBSyxJQUFJLEtBQUssT0FBTyxXQUFXO0FBQy9DLFlBQU0sTUFBTSxLQUFLLElBQUksT0FBTyxvQkFBb0IsR0FBRyxDQUFDO0FBRXBELFdBQUssT0FBTyxRQUFRLEtBQUssTUFBTSxRQUFRLEdBQUc7QUFDMUMsV0FBSyxPQUFPLFNBQVMsS0FBSyxNQUFNLFNBQVMsR0FBRztBQUM1QyxXQUFLLE9BQU8sTUFBTSxRQUFRLEdBQUcsS0FBSztBQUNsQyxXQUFLLE9BQU8sTUFBTSxTQUFTLEdBQUcsTUFBTTtBQUNwQyxXQUFLLElBQUksYUFBYSxLQUFLLEdBQUcsR0FBRyxLQUFLLEdBQUcsQ0FBQztBQUUxQyxXQUFLLFNBQVMsY0FBYyxPQUFPLE1BQU07QUFDekMsV0FBSyxLQUFLLElBQUksS0FBSyxPQUFPO0FBQzFCLFdBQUssS0FBSyxJQUFJLFlBQVksS0FBSyxLQUFLLFVBQVUsS0FBSyxNQUFNO0FBQUEsSUFDM0Q7QUFBQSxJQUVPLGFBQWEsVUFBd0I7QUFDMUMsV0FBSyxNQUFNLE9BQU87QUFDbEIsV0FBSyxTQUFTLGNBQWMsUUFBUTtBQUNwQyxXQUFLLG1CQUFtQixlQUFlLEtBQUssT0FBTyxRQUFRO0FBQzNELFdBQUssTUFBTSxtQkFBbUIsS0FBSyxPQUFPLFVBQVUsTUFBTSxHQUFHO0FBQzdELFdBQUssYUFBYTtBQUNsQixXQUFLLFVBQVU7QUFBQSxJQUNqQjtBQUFBLElBRU8scUJBQTJCO0FBQ2hDLFdBQUssTUFBTSxPQUFPO0FBQ2xCLFdBQUssZUFBZSxDQUFDLEtBQUs7QUFDMUIsV0FBSyxNQUFNLFVBQVU7QUFDckIsV0FBSyxhQUFhO0FBQ2xCLFdBQUssVUFBVTtBQUNmLFdBQUssT0FBTztBQUFBLElBQ2Q7QUFBQSxJQUVPLG9CQUEwQjtBQUMvQixXQUFLLGVBQWUsQ0FBQyxLQUFLLGFBQWEsSUFBSTtBQUFBLElBQzdDO0FBQUEsSUFFTyxlQUFlLFNBQWtCLFlBQVksT0FBYTtBQUMvRCxVQUFJLFdBQVc7QUFDYixhQUFLLE1BQU0sT0FBTztBQUNsQixhQUFLLE1BQU0sVUFBVTtBQUFBLE1BQ3ZCO0FBQ0EsV0FBSyxjQUFjLFFBQVEsT0FBTztBQUNsQyxXQUFLLGtCQUFrQjtBQUN2QixXQUFLLGtCQUFrQjtBQUN2QixVQUNFLENBQUMsS0FBSyxlQUNOLENBQUMsS0FBSyxjQUFjLFNBQVMsTUFDNUIsS0FBSyxXQUFXLGVBQWUsS0FBSyxXQUFXLFlBQ2hEO0FBQ0EsYUFBSyxTQUFTO0FBQ2QsYUFBSyxRQUFRLENBQUM7QUFDZCxhQUFLLEtBQUssaUJBQWlCO0FBQUEsTUFDN0I7QUFDQSxXQUFLLGFBQWE7QUFDbEIsV0FBSyxVQUFVO0FBQ2YsV0FBSyxPQUFPO0FBQUEsSUFDZDtBQUFBLElBRU8sWUFBZ0M7QUFFckMsYUFBTyxLQUFLLGNBQWM7QUFBQSxRQUN4QixNQUFNLEtBQUssTUFBTSxPQUFPO0FBQUEsUUFDeEIsTUFBTSxLQUFLLHNCQUFzQjtBQUFBLFFBQ2pDLE1BQU0sS0FBSyxNQUFNLFFBQVE7QUFBQSxRQUN6QixNQUFNLEtBQUssTUFBTSxhQUFhO0FBQUEsTUFDaEM7QUFBQSxJQUNGO0FBQUEsSUFFTyxtQkFBa0M7QUFDdkMsYUFBTyxLQUFLO0FBQUEsSUFDZDtBQUFBLElBRUEsTUFBYSxXQUEwQjtBQUNyQyxZQUFNLEtBQUssVUFBVTtBQUFBLElBQ3ZCO0FBQUEsSUFFQSxNQUFhLFdBQTBCO0FBRXJDLFVBQUksQ0FBQyxLQUFLLFlBQVksR0FBRztBQUN2QixhQUFLLFVBQVU7QUFDZjtBQUFBLE1BQ0Y7QUFFQSxXQUFLLE1BQU0sT0FBTztBQUNsQixVQUFJLENBQUMsS0FBSyxhQUFhO0FBQ3JCLGFBQUssY0FBYyxjQUFjO0FBQUEsTUFDbkM7QUFFQSxXQUFLLFNBQVM7QUFHZCxXQUFLLFFBQVE7QUFDYixXQUFLLFFBQVEsQ0FBQztBQUNkLFdBQUssYUFBYTtBQUNsQixXQUFLLG1CQUFtQjtBQUN4QixXQUFLLGFBQWE7QUFDbEIsV0FBSyxpQkFBaUI7QUFDdEIsV0FBSyxnQkFBZ0I7QUFDckIsV0FBSyxjQUFjO0FBQ25CLFdBQUssaUJBQWlCO0FBQ3RCLFdBQUssb0JBQW9CO0FBQ3pCLFdBQUssU0FBUztBQUNkLFdBQUssa0JBQWtCO0FBQ3ZCLFdBQUssa0JBQWtCO0FBQ3ZCLFdBQUssS0FBSyxXQUFXO0FBQ3JCLFdBQUssS0FBSyxpQkFBaUI7QUFDM0IsV0FBSyxLQUFLLElBQUksWUFBWSxHQUFHLEtBQUssTUFBTTtBQUN4QyxXQUFLLEtBQUssT0FBTztBQUNqQixXQUFLLEtBQUssVUFBVTtBQUNwQixXQUFLLG1CQUFtQixlQUFlLEtBQUssT0FBTyxRQUFRO0FBRzNELFdBQUssTUFBTSxtQkFBbUIsS0FBSyxPQUFPLFVBQVUsS0FBSyxJQUFJO0FBQzdELFdBQUssVUFBVTtBQUFBLElBQ2pCO0FBQUEsSUFFTyxZQUFrQjtBQUN2QixXQUFLLE1BQU0sT0FBTztBQUNsQixXQUFLLE1BQU0sVUFBVTtBQUNyQixXQUFLLFNBQVM7QUFDZCxXQUFLLFNBQVM7QUFDZCxXQUFLLFFBQVEsQ0FBQztBQUNkLFdBQUssa0JBQWtCO0FBQ3ZCLFdBQUssa0JBQWtCO0FBQ3ZCLFdBQUssS0FBSyxpQkFBaUI7QUFDM0IsV0FBSyxVQUFVO0FBQUEsSUFDakI7QUFBQSxJQUVPLGlCQUFpQixVQUF3QjtBQUM5QyxXQUFLLEtBQUssaUJBQWlCLEtBQUssTUFBTSxLQUFLLElBQUksR0FBRyxLQUFLLElBQUksYUFBYSxHQUFHLFFBQVEsQ0FBQyxDQUFDO0FBQ3JGLFdBQUssS0FBSyxVQUFVO0FBQ3BCLFdBQUssbUJBQW1CLGVBQWUsS0FBSyxPQUFPLFdBQVcsS0FBSyxLQUFLLGNBQWM7QUFBQSxJQUN4RjtBQUFBLElBRU8saUJBQWtDO0FBQ3ZDLFlBQU0sYUFBYSxLQUFLLGtCQUFrQjtBQUMxQyxZQUFNLGlCQUFpQixLQUFLLFdBQVcsY0FBYyxLQUFLLElBQUksR0FBRyxLQUFLLEtBQUssS0FBSyxjQUFjLENBQUMsSUFBSTtBQUNuRyxhQUFPO0FBQUEsUUFDTCxRQUFRLEtBQUs7QUFBQSxRQUNiLE9BQU8sS0FBSztBQUFBLFFBQ1osV0FBVyxLQUFLO0FBQUEsUUFDaEIsT0FBTyxLQUFLLGFBQWE7QUFBQSxRQUN6QixPQUFPLEtBQUssV0FBVyxhQUFhLElBQUk7QUFBQSxRQUN4QyxVQUFVLEtBQUssT0FBTztBQUFBLFFBQ3RCO0FBQUEsUUFDQSxhQUFhLEtBQUssb0JBQW9CLGVBQWUsS0FBSyxPQUFPLFdBQVcsS0FBSyxNQUFNLEtBQUssS0FBSyxRQUFRLENBQUM7QUFBQSxRQUMxRyxZQUFZLGFBQ1IsZUFBZSxLQUFLLE9BQU8sV0FBVyxXQUFXLGNBQWMsSUFDL0QsZUFBZSxLQUFLLE9BQU8sUUFBUTtBQUFBLFFBQ3ZDLFdBQVcsS0FBSyxjQUFjLFVBQVU7QUFBQSxRQUN4QyxVQUFVLEtBQUssY0FBYyxTQUFTO0FBQUEsUUFDdEMsZ0JBQWdCLEtBQUssY0FBYyxlQUFlO0FBQUEsUUFDbEQsVUFBVSxLQUFLLGNBQWMsU0FBUztBQUFBLFFBQ3RDLGNBQWMsS0FBSztBQUFBLFFBQ25CLGFBQWEsS0FBSztBQUFBLFFBQ2xCLFFBQVE7QUFBQSxVQUNOLEdBQUcsS0FBSyxNQUFNLEtBQUssS0FBSyxDQUFDO0FBQUEsVUFDekIsR0FBRyxLQUFLLE1BQU0sS0FBSyxLQUFLLENBQUM7QUFBQSxVQUN6QixVQUFVLEtBQUssTUFBTSxLQUFLLEtBQUssV0FBVyxHQUFHLElBQUk7QUFBQSxRQUNuRDtBQUFBLE1BQ0Y7QUFBQSxJQUNGO0FBQUEsSUFFTyxJQUFJLFNBQXVCO0FBQ2hDLFlBQU0sUUFBUSxLQUFLLElBQUksR0FBRyxLQUFLLE1BQU0sVUFBVSxFQUFFLENBQUM7QUFDbEQsWUFBTSxLQUFLLFVBQVU7QUFDckIsZUFBUyxJQUFJLEdBQUcsSUFBSSxPQUFPLEtBQUs7QUFDOUIsYUFBSyxPQUFPLEVBQUU7QUFBQSxNQUNoQjtBQUNBLFdBQUssT0FBTztBQUFBLElBQ2Q7QUFBQSxJQUVPLFFBQWM7QUFDbkIsV0FBSyxTQUFTO0FBQUEsSUFDaEI7QUFBQSxJQUVPLFNBQWU7QUFDcEIsV0FBSyxTQUFTO0FBQ2QsV0FBSyxjQUFjLFlBQVksSUFBSTtBQUFBLElBQ3JDO0FBQUEsSUFFUSxvQkFBaUM7QUFDdkMsaUJBQVcsUUFBUSxLQUFLLE9BQU87QUFDN0IsWUFBSSxDQUFDLEtBQUssUUFBUyxRQUFPO0FBQUEsTUFDNUI7QUFDQSxhQUFPO0FBQUEsSUFDVDtBQUFBO0FBQUEsSUFHUSxlQUFlLFVBQXdCO0FBQzdDLFlBQU0sSUFBSSxLQUFLLElBQUksR0FBRyxLQUFLLElBQUksYUFBYSxHQUFHLFFBQVEsQ0FBQztBQUN4RCxXQUFLLEtBQUssaUJBQWlCLFdBQVcsS0FBSyxLQUFLLGdCQUFnQixDQUFDO0FBQUEsSUFDbkU7QUFBQSxJQUVRLFdBQVc7QUFDakIsYUFBTyxPQUFPLEtBQUssVUFBVTtBQUFBLElBQy9CO0FBQUE7QUFBQSxJQUdRLGVBQXVCO0FBQzdCLGFBQU8sS0FBSyxTQUFTLEVBQUUsYUFBYSxLQUFLLE9BQU87QUFBQSxJQUNsRDtBQUFBLElBRVEsVUFBVSxNQUFvQjtBQUNwQyxZQUFNLFFBQVEsS0FBSyxTQUFTO0FBQzVCLFlBQU0sT0FBaUIsQ0FBQztBQUN4QixlQUFTLElBQUksR0FBRyxJQUFJLFlBQVksS0FBSztBQUNuQyxZQUFJLE1BQU0sS0FBSyxpQkFBa0I7QUFDakMsWUFBSSxDQUFDLE1BQU0sYUFBYSxDQUFDLGtCQUFrQixTQUFTLENBQUMsRUFBRztBQUN4RCxhQUFLLEtBQUssQ0FBQztBQUFBLE1BQ2I7QUFDQSxZQUFNLGFBQWEsS0FBSyxLQUFLLE1BQU0sS0FBSyxPQUFPLElBQUksS0FBSyxNQUFNLENBQUM7QUFFL0QsV0FBSyxtQkFBbUI7QUFDeEIsV0FBSyxNQUFNLEtBQUs7QUFBQSxRQUNkLElBQUksS0FBSztBQUFBLFFBQ1QsR0FBRztBQUFBLFFBQ0gsT0FBTyxLQUFLLE9BQU87QUFBQSxRQUNuQixnQkFBZ0I7QUFBQSxRQUNoQixTQUFVLE1BQU0sV0FBVyxLQUFLLE9BQU8sZUFBZ0I7QUFBQSxRQUN2RCxTQUFTO0FBQUEsUUFDVCxXQUFXO0FBQUEsTUFDYixDQUFDO0FBQUEsSUFDSDtBQUFBLElBRVEsT0FBTyxJQUFrQjtBQUMvQixXQUFLLFFBQVE7QUFHYixpQkFBVyxTQUFTLEtBQUssUUFBUTtBQUMvQixjQUFNLEtBQUssTUFBTSxRQUFRO0FBQ3pCLFlBQUksTUFBTSxJQUFJLE1BQU07QUFDbEIsZ0JBQU0sSUFBSSxLQUFLLE9BQU8sUUFBUTtBQUM5QixnQkFBTSxRQUFRLE1BQU0sS0FBSyxPQUFPLElBQUk7QUFBQSxRQUN0QztBQUFBLE1BQ0Y7QUFHQSxVQUFJLEtBQUssV0FBVyxTQUFTO0FBQzNCLGFBQUssS0FBSyxhQUFhLEtBQUs7QUFDNUIsYUFBSyxLQUFLLFdBQVcsTUFBTSxLQUFLLElBQUksS0FBSyxPQUFPLEdBQUcsSUFBSTtBQUN2RCxhQUFLLEtBQUssSUFBSSxZQUFZLEtBQUssS0FBSyxVQUFVLEtBQUssTUFBTTtBQUN6RCxhQUFLLEtBQUssT0FBTyxLQUFLLElBQUksS0FBSyxPQUFPLEdBQUcsSUFBSTtBQUM3QztBQUFBLE1BQ0Y7QUFFQSxVQUFJLEtBQUssV0FBVyxZQUFZO0FBQzlCO0FBQUEsTUFDRjtBQUdBLFVBQUksQ0FBQyxLQUFLLGFBQWE7QUFDckIsY0FBTSxVQUFVLEtBQUssY0FBYyxPQUFPLEtBQUssUUFBUSxLQUFLLElBQUk7QUFDaEUsWUFBSSxTQUFTO0FBQ1gsZUFBSyxlQUFlLFFBQVEsUUFBUTtBQUNwQyxlQUFLLEtBQUssVUFBVTtBQUNwQixlQUFLLG1CQUFtQixLQUFLO0FBQzdCLGVBQUssbUJBQW1CLGVBQWUsS0FBSyxPQUFPLFdBQVcsS0FBSyxLQUFLLGNBQWM7QUFBQSxRQUN4RixXQUFXLEtBQUssT0FBTyxLQUFLLG1CQUFtQixNQUFNO0FBQ25ELGVBQUssS0FBSyxVQUFVO0FBQUEsUUFDdEI7QUFBQSxNQUNGO0FBR0EsWUFBTSxRQUFRLEtBQUssS0FBSztBQUN4QixZQUFNLFdBQVcsSUFBSSxLQUFLLElBQUksQ0FBQyxzQkFBc0IsRUFBRTtBQUN2RCxXQUFLLEtBQUssYUFBYSxLQUFLLEtBQUssaUJBQWlCLEtBQUssS0FBSyxZQUFZO0FBQ3hFLFlBQU0sVUFBVSxLQUFLLEtBQUssVUFBVSxJQUFJLEtBQUssSUFBSSxLQUFLLE9BQU8sR0FBRyxJQUFJO0FBQ3BFLFdBQUssS0FBSyxJQUFJLFlBQVksS0FBSyxLQUFLLFVBQVUsS0FBSyxNQUFNLElBQUk7QUFDN0QsV0FBSyxLQUFLLGFBQWEsS0FBSyxLQUFLLElBQUksU0FBUyxLQUFLLElBQUksSUFBSSxJQUFLO0FBQ2hFLFdBQUssS0FBSyxPQUFPLEtBQUssSUFBSSxPQUFPLEtBQUssSUFBSSxNQUFNLEtBQUssS0FBSyxZQUFZLEtBQU0sQ0FBQztBQUM3RSxXQUFLLEtBQUssYUFBYSxNQUFNLEtBQUssS0FBSyxVQUFVLE9BQU87QUFHeEQsVUFBSSxLQUFLLFdBQVcsYUFBYTtBQUMvQixhQUFLLGtCQUFrQjtBQUN2QixjQUFNLE9BQU8sS0FBSyxLQUFLLEtBQUssY0FBYztBQUMxQyxZQUFJLE9BQU8sS0FBSyxxQkFBcUIsUUFBUSxHQUFHO0FBQzlDLGVBQUssb0JBQW9CO0FBQ3pCLGVBQUssTUFBTSxtQkFBbUIsS0FBSyxPQUFPLFVBQVUsS0FBSyxJQUFJO0FBQzdELGVBQUssVUFBVTtBQUFBLFFBQ2pCO0FBRUEsWUFBSSxLQUFLLGtCQUFrQixHQUFHO0FBQzVCLGVBQUssU0FBUztBQUNkLGVBQUssaUJBQWlCO0FBQ3RCLGVBQUssVUFBVSxLQUFLLE9BQU8sS0FBSztBQUNoQyxlQUFLLGFBQWE7QUFDbEIsZUFBSyxVQUFVO0FBQUEsUUFDakI7QUFDQTtBQUFBLE1BQ0Y7QUFHQSxZQUFNLFFBQVEsS0FBSyxhQUFhO0FBRWhDLFdBQUssY0FBYztBQUNuQixVQUFJLEtBQUssY0FBYyxHQUFHO0FBQ3hCLGFBQUssY0FBYztBQUNuQixhQUFLLFVBQVUsS0FBSyxPQUFPLEtBQUs7QUFBQSxNQUNsQztBQUVBLFVBQUksZUFBZTtBQUNuQixZQUFNLFFBQVEsS0FBSyxPQUFPO0FBRTFCLGlCQUFXLFFBQVEsS0FBSyxPQUFPO0FBQzdCLGFBQUssS0FBSyxRQUFRO0FBRWxCLGNBQU0sYUFBYSxZQUFZLEtBQUssZ0JBQWdCLEtBQUssTUFBTTtBQUMvRCxjQUFNLFNBQVMsYUFBYSxLQUFLO0FBQ2pDLGNBQU0sWUFBWSxhQUFhLEtBQUs7QUFHcEMsY0FBTSxlQUNKLEtBQUssS0FBSyxJQUFJLFFBQVEsS0FBSyxLQUFLLEtBQUssS0FBSyxJQUFJLFFBQVEsS0FBSyxJQUFJLEtBQUs7QUFFdEUsWUFBSSxjQUFjO0FBQ2hCLGNBQUksS0FBSyxLQUFLLElBQUksUUFBUSxVQUFVLEtBQUssS0FBSyxJQUFJLFFBQVEsV0FBVztBQUNuRSxpQkFBSyxnQkFBZ0I7QUFDckI7QUFBQSxVQUNGO0FBQUEsUUFDRjtBQUdBLFlBQUksQ0FBQyxLQUFLLFdBQVcsS0FBSyxJQUFJLEtBQUssUUFBUSxLQUFLLEtBQUssSUFBSSx1QkFBdUIsS0FBSyxPQUFPLGNBQWM7QUFDeEcsZUFBSyxVQUFVO0FBQ2YsZUFBSyxZQUFZLEtBQUs7QUFDdEIsZUFBSyxjQUFjLEtBQUs7QUFDeEIsZUFBSyxTQUFTO0FBQ2QsZ0JBQU0sV0FBVyxtQkFBbUIsS0FBSyxLQUFLO0FBQzlDLGNBQUksYUFBYSxLQUFLLFlBQVk7QUFDaEMsaUJBQUssaUJBQWlCLEtBQUs7QUFDM0IsaUJBQUssYUFBYTtBQUNsQixpQkFBSyxnQkFBZ0IsS0FBSztBQUFBLFVBQzVCO0FBQ0EsY0FBSSxLQUFLLFFBQVEsS0FBSyxXQUFXO0FBQy9CLGlCQUFLLFlBQVksS0FBSztBQUN0QixpQkFBSyxhQUFhO0FBQUEsVUFDcEI7QUFDQSx5QkFBZTtBQUFBLFFBQ2pCO0FBQUEsTUFDRjtBQUdBLFVBQUksS0FBSyxNQUFNLFNBQVMsS0FBSyxLQUFLLE1BQU0sQ0FBQyxFQUFFLElBQUksS0FBSyxNQUFNLENBQUMsRUFBRSxRQUFRLEtBQUs7QUFDeEUsYUFBSyxNQUFNLE1BQU07QUFBQSxNQUNuQjtBQUVBLFVBQUksY0FBYztBQUNoQixhQUFLLFVBQVU7QUFBQSxNQUNqQjtBQUFBLElBQ0Y7QUFBQSxJQUVRLGtCQUF3QjtBQUM5QixXQUFLLFNBQVM7QUFDZCxXQUFLLGtCQUFrQjtBQUN2QixXQUFLLGtCQUFrQjtBQUN2QixXQUFLLEtBQUssVUFBVTtBQUNwQixXQUFLLE1BQU0sYUFBYTtBQUN4QixVQUFJLEtBQUssUUFBUSxLQUFLLFdBQVc7QUFDL0IsYUFBSyxZQUFZLEtBQUs7QUFBQSxNQUN4QjtBQUNBLFdBQUssYUFBYTtBQUNsQixXQUFLLFVBQVU7QUFBQSxJQUNqQjtBQUFBLElBRVEsZUFBcUI7QUFDM0IsV0FBSyxVQUFxQixtQkFBbUI7QUFBQSxRQUMzQyxlQUFlO0FBQUEsUUFDZixXQUFXLEtBQUs7QUFBQSxRQUNoQixrQkFBa0IsS0FBSyxPQUFPO0FBQUEsUUFDOUIsY0FBYyxLQUFLO0FBQUEsUUFDbkIsYUFBYSxLQUFLO0FBQUEsTUFDcEIsQ0FBQztBQUFBLElBQ0g7QUFBQSxJQUVRLFNBQWU7QUFDckIsWUFBTSxpQkFBaUIsS0FBSyxXQUFXLGNBQWMsS0FBSyxJQUFJLEdBQUcsS0FBSyxLQUFLLEtBQUssY0FBYyxDQUFDLElBQUk7QUFDbkcsWUFBTSxnQkFDSixLQUFLLFdBQVcsY0FBYyxLQUFLLEtBQUssaUJBQWlCLEtBQUssTUFBTSxLQUFLLGNBQWMsS0FBSztBQUU5RixXQUFLLFNBQVMsT0FBTztBQUFBLFFBQ25CLFFBQVEsS0FBSztBQUFBLFFBQ2IsUUFBUSxLQUFLO0FBQUEsUUFDYixRQUFRLEtBQUs7QUFBQSxRQUNiLE1BQU0sS0FBSztBQUFBLFFBQ1gsT0FBTyxLQUFLO0FBQUEsUUFDWixRQUFRLEtBQUs7QUFBQSxRQUNiLE9BQU8sS0FBSztBQUFBLFFBQ1o7QUFBQSxRQUNBO0FBQUEsUUFDQSxhQUFhLEtBQUs7QUFBQSxRQUNsQixZQUFZLEtBQUssa0JBQWtCO0FBQUEsUUFDbkMsY0FBYyxLQUFLO0FBQUEsUUFDbkIsTUFBTSxLQUFLO0FBQUEsUUFDWCxZQUFZLEtBQUs7QUFBQSxRQUNqQixnQkFBZ0IsS0FBSztBQUFBLFFBQ3JCLFVBQVUsS0FBSyxPQUFPLEtBQUs7QUFBQSxRQUMzQixVQUFVLEtBQUssT0FBTyxLQUFLO0FBQUEsUUFDM0IsVUFBVSxLQUFLLGNBQWMsT0FBTyxLQUFLLGNBQWMsU0FBUyxJQUFJLEtBQUssY0FBYyxTQUFTLElBQUk7QUFBQSxNQUN0RyxDQUFDO0FBQUEsSUFDSDtBQUFBLElBRVEsWUFBa0I7QUFDeEIsV0FBSyxjQUFjLFlBQVksSUFBSTtBQUNuQyxZQUFNLE9BQU8sQ0FBQyxVQUFrQjtBQUM5QixhQUFLLFFBQVEsc0JBQXNCLElBQUk7QUFDdkMsWUFBSSxLQUFLLE9BQVE7QUFDakIsY0FBTSxLQUFLLEtBQUssSUFBSSxNQUFNLEtBQUssSUFBSSxPQUFRLFFBQVEsS0FBSyxlQUFlLEdBQUksQ0FBQztBQUM1RSxhQUFLLGNBQWM7QUFDbkIsYUFBSyxPQUFPLEVBQUU7QUFDZCxhQUFLLE9BQU87QUFBQSxNQUNkO0FBQ0EsV0FBSyxRQUFRLHNCQUFzQixJQUFJO0FBQUEsSUFDekM7QUFBQSxJQUVRLGtCQUFrQixTQUF1QjtBQUMvQyxZQUFNLE9BQU8sS0FBSyxPQUFPLHNCQUFzQjtBQUMvQyxZQUFNLFNBQVMsVUFBVSxLQUFLO0FBQzlCLFlBQU0sT0FBTyxZQUFZLFFBQVEsS0FBSyxNQUFNO0FBQzVDLFdBQUssS0FBSyxpQkFBaUIsS0FBSyxNQUFNLElBQUk7QUFDMUMsV0FBSyxLQUFLLFVBQVU7QUFDcEIsV0FBSyxtQkFBbUIsZUFBZSxLQUFLLE9BQU8sV0FBVyxLQUFLLEtBQUssY0FBYztBQUFBLElBQ3hGO0FBQUEsSUFFUSxhQUFtQjtBQUV6QixhQUFPLGlCQUFpQixXQUFXLENBQUMsTUFBTTtBQUN4QyxZQUFJLEVBQUUsU0FBUyxXQUFXLEVBQUUsU0FBUyxTQUFTO0FBQzVDLGVBQUssS0FBSyxXQUFXLFdBQVcsS0FBSyxXQUFXLGVBQWUsS0FBSyxZQUFZLEdBQUc7QUFDakYsY0FBRSxlQUFlO0FBQ2pCLGlCQUFLLEtBQUssU0FBUztBQUFBLFVBQ3JCO0FBQUEsUUFDRjtBQUFBLE1BQ0YsQ0FBQztBQUdELFdBQUssT0FBTyxpQkFBaUIsZUFBZSxDQUFDLE1BQU07QUFDakQsWUFBSSxDQUFDLEtBQUssZUFBZSxLQUFLLE9BQVE7QUFDdEMsWUFBSSxLQUFLLFdBQVcsZUFBZSxLQUFLLFdBQVcsVUFBVztBQUM5RCxVQUFFLGVBQWU7QUFDakIsYUFBSyxrQkFBa0I7QUFDdkIsYUFBSyxrQkFBa0IsRUFBRTtBQUN6QixZQUFJO0FBQ0YsZUFBSyxPQUFPLGtCQUFrQixFQUFFLFNBQVM7QUFBQSxRQUMzQyxRQUFRO0FBQUEsUUFBQztBQUNULGFBQUssa0JBQWtCLEVBQUUsT0FBTztBQUFBLE1BQ2xDLENBQUM7QUFFRCxXQUFLLE9BQU8saUJBQWlCLGVBQWUsQ0FBQyxNQUFNO0FBQ2pELFlBQUksQ0FBQyxLQUFLLGVBQWUsQ0FBQyxLQUFLLG1CQUFtQixLQUFLLE9BQVE7QUFDL0QsWUFBSSxLQUFLLG9CQUFvQixRQUFRLEVBQUUsY0FBYyxLQUFLLGdCQUFpQjtBQUMzRSxZQUFJLEtBQUssV0FBVyxlQUFlLEtBQUssV0FBVyxVQUFXO0FBQzlELFVBQUUsZUFBZTtBQUNqQixhQUFLLGtCQUFrQixFQUFFLE9BQU87QUFBQSxNQUNsQyxDQUFDO0FBRUQsWUFBTSxVQUFVLENBQUMsTUFBb0I7QUFDbkMsWUFBSSxLQUFLLG9CQUFvQixRQUFRLEVBQUUsY0FBYyxLQUFLLGdCQUFpQjtBQUMzRSxhQUFLLGtCQUFrQjtBQUN2QixhQUFLLGtCQUFrQjtBQUN2QixZQUFJLEtBQUssYUFBYTtBQUNwQixlQUFLLEtBQUssVUFBVTtBQUFBLFFBQ3RCO0FBQUEsTUFDRjtBQUVBLFdBQUssT0FBTyxpQkFBaUIsYUFBYSxPQUFPO0FBQ2pELFdBQUssT0FBTyxpQkFBaUIsaUJBQWlCLE9BQU87QUFFckQsYUFBTyxpQkFBaUIsVUFBVSxNQUFNLEtBQUssT0FBTyxDQUFDO0FBQUEsSUFDdkQ7QUFBQSxJQUVRLFlBQWtCO0FBQ3hCLFdBQUssVUFBVSxjQUFjLEtBQUssZUFBZSxDQUFDO0FBQUEsSUFDcEQ7QUFBQSxJQUVRLHVCQUE2QjtBQUNuQyxZQUFNLE9BQU87QUFDYixhQUFPLE9BQU87QUFBQSxRQUNaLElBQUksUUFBUTtBQUNWLGlCQUFPLEtBQUssZUFBZTtBQUFBLFFBQzdCO0FBQUEsUUFDQSxJQUFJLFNBQWlCO0FBQ25CLGVBQUssSUFBSSxPQUFPO0FBQUEsUUFDbEI7QUFBQSxRQUNBLGlCQUFpQixVQUFrQjtBQUNqQyxlQUFLLGlCQUFpQixRQUFRO0FBQUEsUUFDaEM7QUFBQSxRQUNBLGVBQWUsU0FBa0I7QUFDL0IsZUFBSyxlQUFlLE9BQU87QUFBQSxRQUM3QjtBQUFBLFFBQ0EsWUFBWTtBQUNWLGVBQUssS0FBSyxTQUFTO0FBQUEsUUFDckI7QUFBQSxRQUNBLFFBQVE7QUFDTixlQUFLLE1BQU07QUFBQSxRQUNiO0FBQUEsUUFDQSxTQUFTO0FBQ1AsZUFBSyxPQUFPO0FBQUEsUUFDZDtBQUFBLE1BQ0Y7QUFBQSxJQUNGO0FBQUEsSUFFTyxVQUFnQjtBQUNyQixVQUFJLEtBQUssVUFBVSxNQUFNO0FBQ3ZCLDZCQUFxQixLQUFLLEtBQUs7QUFDL0IsYUFBSyxRQUFRO0FBQUEsTUFDZjtBQUNBLFdBQUssc0JBQXNCO0FBQzNCLFdBQUssY0FBYyxRQUFRO0FBQzNCLFdBQUssTUFBTSxRQUFRO0FBQUEsSUFDckI7QUFBQSxFQUNGOzs7QUMvcEJBLE1BQU0sYUFBMEI7QUFBQSxJQUM5QixJQUFJO0FBQUEsSUFDSixPQUFPO0FBQUEsSUFDUCxVQUFVO0FBQUEsSUFDVixTQUFTO0FBQUEsSUFDVCxXQUFXO0FBQUEsRUFDYjtBQUVBLE1BQU0sZ0JBQWdCO0FBRXRCLE1BQU0sZUFBZTtBQUNyQixNQUFNLGNBQWM7QUFDcEIsTUFBTSxjQUFjO0FBQ3BCLE1BQU0sWUFBWTtBQUdsQixNQUFNLHdCQUF3QjtBQUM5QixNQUFNLGNBQWM7QUFDcEIsTUFBTSxjQUFjO0FBQ3BCLE1BQU0sWUFBWTtBQUNsQixNQUFNLGFBQWE7QUFrQlosTUFBTSxjQUFOLE1BQWtCO0FBQUEsSUFpQnZCLFlBQ21CLFVBQ0EsS0FDakI7QUFGaUI7QUFDQTtBQUVqQixpQkFBVyxDQUFDLElBQUksR0FBRyxLQUFLO0FBQUEsUUFDdEIsQ0FBQyxLQUFLLFVBQVUsd0JBQXdCO0FBQUEsUUFDeEMsQ0FBQyxLQUFLLGNBQWMscUJBQXFCO0FBQUEsUUFDekMsQ0FBQyxLQUFLLFVBQVUscUJBQXFCO0FBQUEsTUFDdkMsR0FBWTtBQUNWLFdBQUcsWUFBWTtBQUNmLFlBQUksT0FBTyxZQUFZLEVBQUU7QUFBQSxNQUMzQjtBQUFBLElBQ0Y7QUFBQSxJQTVCUSxNQUFNO0FBQUEsSUFDTixVQUF5QixDQUFDO0FBQUEsSUFDMUIsWUFBMkI7QUFBQSxJQUMzQixhQUFhO0FBQUEsSUFDYixPQUFzRjtBQUFBLE1BQzVGLE1BQU07QUFBQSxNQUNOLFFBQVE7QUFBQSxNQUNSLFNBQVM7QUFBQSxNQUNULFlBQVk7QUFBQSxJQUNkO0FBQUE7QUFBQSxJQUdpQixXQUFXLFNBQVMsY0FBYyxNQUFNO0FBQUEsSUFDeEMsZUFBZSxTQUFTLGNBQWMsTUFBTTtBQUFBLElBQzVDLFdBQVcsU0FBUyxjQUFjLE1BQU07QUFBQSxJQWdCakQsUUFBUSxNQUEyQjtBQUN6QyxZQUFNLElBQUksU0FBUyxPQUFPLE9BQU8sdUJBQXVCLEtBQUssZUFBZSxJQUFJLENBQUM7QUFDakYsV0FBSyxTQUFTLGNBQWMsSUFBSSxFQUFFLENBQUMsSUFBSTtBQUN2QyxXQUFLLGFBQWEsY0FBYyxJQUFJLEVBQUUsQ0FBQyxJQUFJO0FBQzNDLFdBQUssU0FBUyxjQUFjLElBQUksRUFBRSxDQUFDLElBQUk7QUFBQSxJQUN6QztBQUFBO0FBQUEsSUFHUSxNQUFNLElBQXlCO0FBQ3JDLFdBQUssSUFBSSxLQUFLLGNBQWMsSUFBSSxPQUFPLE9BQU8sV0FBTSxHQUFHLFFBQVEsQ0FBQyxHQUFHLFNBQVMsQ0FBQyxDQUFDO0FBQUEsSUFDaEY7QUFBQSxJQUVPLFlBQXFCO0FBQzFCLGFBQU8sS0FBSyxRQUFRO0FBQUEsSUFDdEI7QUFBQSxJQUVPLFFBQWM7QUFDbkIsVUFBSSxLQUFLLElBQUs7QUFDZCxXQUFLLFVBQVUsQ0FBQztBQUNoQixXQUFLLFlBQVk7QUFDakIsV0FBSyxhQUFhLFlBQVksSUFBSSxJQUFJO0FBQ3RDLFdBQUssT0FBTyxFQUFFLE1BQU0sTUFBTSxRQUFRLEdBQUcsU0FBUyxPQUFPLFlBQVksSUFBSTtBQUNyRSxZQUFNLE9BQU8sTUFBTTtBQUNqQixhQUFLLE1BQU0sc0JBQXNCLElBQUk7QUFDckMsYUFBSyxNQUFNLFlBQVksSUFBSSxJQUFJLEdBQUk7QUFBQSxNQUNyQztBQUNBLFdBQUssTUFBTSxzQkFBc0IsSUFBSTtBQUFBLElBQ3ZDO0FBQUEsSUFFTyxPQUFhO0FBQ2xCLFVBQUksS0FBSyxJQUFLLHNCQUFxQixLQUFLLEdBQUc7QUFDM0MsV0FBSyxNQUFNO0FBQ1gsV0FBSyxVQUFVLENBQUM7QUFDaEIsV0FBSyxZQUFZO0FBQ2pCLFdBQUssU0FBUztBQUNkLFdBQUssVUFBVSxDQUFDO0FBQUEsSUFDbEI7QUFBQSxJQUVPLFdBQWlCO0FBQ3RCLFdBQUssUUFBUSxJQUFJO0FBQ2pCLFdBQUssTUFBTSxJQUFJO0FBQ2YsV0FBSyxJQUFJLFVBQVUsTUFBTSxRQUFRO0FBQ2pDLFdBQUssSUFBSSxZQUFZLE1BQU0sUUFBUTtBQUNuQyxXQUFLLElBQUksV0FBVyxNQUFNLE9BQU87QUFBQSxJQUNuQztBQUFBLElBRVEsU0FBUyxTQUE4QixLQUFtQjtBQUNoRSxZQUFNLEtBQUssS0FBSyxJQUFJLGFBQWEsS0FBSyxJQUFJLGFBQWEsTUFBTSxLQUFLLFVBQVUsQ0FBQztBQUM3RSxXQUFLLGFBQWE7QUFDbEIsWUFBTSxJQUFJLEtBQUs7QUFDZixVQUFJLFNBQVM7QUFDWCxZQUFJLEVBQUUsU0FBUyxNQUFNO0FBQ25CLFlBQUUsU0FBUyxLQUFLLE1BQU0sUUFBUSxJQUFJO0FBQ2xDLFlBQUUsT0FBTyxFQUFFO0FBQUEsUUFDYixPQUFPO0FBQ0wsWUFBRSxTQUFTLFdBQVcsRUFBRSxRQUFRLFFBQVEsSUFBSTtBQUFBLFFBQzlDO0FBQ0EsVUFBRSxVQUFVO0FBQ1osVUFBRSxhQUFhO0FBQUEsTUFDakIsV0FBVyxNQUFNLEVBQUUsYUFBYSx1QkFBdUI7QUFDckQsVUFBRSxVQUFVO0FBQUEsTUFDZDtBQUNBLFVBQUksRUFBRSxTQUFTLEtBQU0sR0FBRSxTQUFTLEVBQUUsU0FBUyxFQUFFLFNBQVMsSUFBSSxLQUFLLElBQUksQ0FBQyxzQkFBc0IsRUFBRTtBQUFBLElBQzlGO0FBQUEsSUFFUSxNQUFNLEtBQW1CO0FBQy9CLFlBQU0sVUFBVSxLQUFLLFNBQVMsT0FBTyxZQUFZLEdBQUc7QUFDcEQsV0FBSyxTQUFTLFNBQVMsR0FBRztBQUMxQixZQUFNLFFBQVEsS0FBSyxTQUFTLFNBQVM7QUFDckMsV0FBSyxJQUFJLFVBQVUsTUFBTSxRQUFRLEdBQUcsS0FBSyxNQUFNLFFBQVEsR0FBRyxDQUFDO0FBRTNELFVBQUksV0FBVyxRQUFRLFdBQVcsY0FBYztBQUM5QyxZQUFJLEtBQUssY0FBYyxLQUFNLE1BQUssWUFBWTtBQUFBLE1BQ2hELE9BQU87QUFDTCxhQUFLLFlBQVk7QUFBQSxNQUNuQjtBQUNBLFlBQU0sT0FBTyxLQUFLLGNBQWMsT0FBTyxJQUFJLE1BQU0sS0FBSztBQUN0RCxZQUFNLFVBQVUsZUFBZSxJQUFJLGVBQWUsS0FBSyxJQUFJLEdBQUcsT0FBTyxXQUFXO0FBRWhGLFdBQUssUUFBUSxLQUFLLEVBQUUsR0FBRyxLQUFLLE1BQU0sVUFBVSxRQUFRLE9BQU8sTUFBTSxRQUFRLENBQUM7QUFDMUUsYUFBTyxLQUFLLFFBQVEsVUFBVSxNQUFNLEtBQUssUUFBUSxDQUFDLEVBQUUsSUFBSSxjQUFlLE1BQUssUUFBUSxNQUFNO0FBRTFGLFVBQUksU0FBUztBQUNYLGNBQU0sVUFBVSxLQUFLLE1BQU0sUUFBUSxJQUFJO0FBQ3ZDLGNBQU0sUUFBUSxLQUFLLE9BQU8sUUFBUSxPQUFPLFdBQVcsR0FBRztBQUN2RCxhQUFLLFFBQVEsUUFBUSxJQUFJO0FBQ3pCLGFBQUssTUFBTSxRQUFRLFNBQVM7QUFDNUIsYUFBSyxJQUFJLFlBQVksTUFBTSxRQUFRLEdBQUcsS0FBSyxNQUFNLFFBQVEsVUFBVSxHQUFHLENBQUM7QUFDdkUsYUFBSyxJQUFJLFdBQVcsTUFBTSxPQUFPLEdBQUcsS0FBSyxLQUFLLElBQUksS0FBSyxLQUFLLElBQUksSUFBSSxLQUFLLENBQUMsQ0FBQztBQUFBLE1BQzdFLE9BQU87QUFDTCxhQUFLLFFBQVEsSUFBSTtBQUNqQixhQUFLLE1BQU0sSUFBSTtBQUNmLGFBQUssSUFBSSxZQUFZLE1BQU0sUUFBUTtBQUNuQyxhQUFLLElBQUksV0FBVyxNQUFNLE9BQU87QUFBQSxNQUNuQztBQUNBLFdBQUssVUFBVSxHQUFHO0FBQUEsSUFDcEI7QUFBQSxJQUVRLFVBQVUsS0FBbUI7QUFDbkMsWUFBTSxTQUFTLEtBQUssSUFBSTtBQUN4QixZQUFNLE1BQU0sT0FBTyxvQkFBb0I7QUFDdkMsWUFBTSxJQUFJLEtBQUssSUFBSSxHQUFHLEtBQUssTUFBTSxPQUFPLGNBQWMsR0FBRyxDQUFDO0FBQzFELFlBQU0sSUFBSSxLQUFLLElBQUksR0FBRyxLQUFLLE1BQU0sT0FBTyxlQUFlLEdBQUcsQ0FBQztBQUMzRCxVQUFJLE9BQU8sVUFBVSxLQUFLLE9BQU8sV0FBVyxHQUFHO0FBQzdDLGVBQU8sUUFBUTtBQUNmLGVBQU8sU0FBUztBQUFBLE1BQ2xCO0FBQ0EsWUFBTSxNQUFNLE9BQU8sV0FBVyxJQUFJO0FBQ2xDLFVBQUksQ0FBQyxJQUFLO0FBQ1YsVUFBSSxVQUFVLEdBQUcsR0FBRyxHQUFHLENBQUM7QUFHeEIsWUFBTSxJQUFJLENBQUMsU0FBaUIsS0FBTSxRQUFRLFlBQVksU0FBUyxhQUFhLFlBQVksS0FBTTtBQUM5RixVQUFJLE9BQU8sUUFBUSxLQUFLLE1BQU0sS0FBSyxHQUFHLENBQUM7QUFDdkMsVUFBSSxlQUFlO0FBQ25CLGVBQVMsSUFBSSxXQUFXLEtBQUssWUFBWSxLQUFLO0FBQzVDLGNBQU0sTUFBTSxJQUFJLE9BQU87QUFDdkIsWUFBSSxjQUFjLE1BQU0sWUFBWTtBQUNwQyxZQUFJLGFBQWEsTUFBTSxJQUFJLEtBQUs7QUFDaEMsWUFBSSxVQUFVO0FBQ2QsWUFBSSxPQUFPLEdBQUcsRUFBRSxDQUFDLENBQUM7QUFDbEIsWUFBSSxPQUFPLEdBQUcsRUFBRSxDQUFDLENBQUM7QUFDbEIsWUFBSSxPQUFPO0FBQ1gsWUFBSSxLQUFLO0FBQ1AsY0FBSSxZQUFZO0FBQ2hCLGNBQUksU0FBUyxlQUFlLENBQUMsR0FBRyxJQUFJLEtBQUssRUFBRSxDQUFDLElBQUksSUFBSSxHQUFHO0FBQUEsUUFDekQ7QUFBQSxNQUNGO0FBRUEsWUFBTSxZQUFZLElBQUksWUFBWTtBQUNsQyxZQUFNLE1BQU0sQ0FBQyxNQUFjLGFBQWMsTUFBTSxLQUFLLGdCQUFpQjtBQUNyRSxZQUFNLFNBQVMsQ0FBQyxNQUFjLEtBQUssSUFBSSxHQUFHLEtBQUssSUFBSSxHQUFHLENBQUMsQ0FBQztBQUd4RCxVQUFJLFlBQVksTUFBTTtBQUN0QixVQUFJLFdBQVc7QUFDZixVQUFJLFVBQVU7QUFDZCxlQUFTLElBQUksR0FBRyxJQUFJLEtBQUssUUFBUSxRQUFRLEtBQUs7QUFDNUMsY0FBTSxPQUFPLEtBQUssUUFBUSxJQUFJLENBQUM7QUFDL0IsY0FBTSxNQUFNLEtBQUssUUFBUSxDQUFDO0FBQzFCLFlBQUksS0FBSyxTQUFTLFFBQVEsSUFBSSxTQUFTLEtBQU07QUFDN0MsWUFBSSxjQUFjLHFCQUFxQixJQUFJLFFBQVEsUUFBUSxDQUFDLENBQUM7QUFDN0QsWUFBSSxVQUFVO0FBQ2QsWUFBSSxPQUFPLElBQUksS0FBSyxDQUFDLEdBQUcsT0FBTyxFQUFFLEtBQUssSUFBSSxDQUFDLENBQUM7QUFDNUMsWUFBSSxPQUFPLElBQUksSUFBSSxDQUFDLEdBQUcsT0FBTyxFQUFFLElBQUksSUFBSSxDQUFDLENBQUM7QUFDMUMsWUFBSSxPQUFPO0FBQUEsTUFDYjtBQUdBLFVBQUksS0FBSyxRQUFRLEtBQUssS0FBSyxLQUFLLFNBQVMsTUFBTTtBQUM3QyxjQUFNLFdBQVcsS0FBSyxLQUFLO0FBQzNCLGNBQU0sS0FBSyxZQUFhLFlBQVksTUFBTztBQUMzQyxjQUFNLEtBQUssT0FBTyxFQUFFLFFBQVEsQ0FBQztBQUM3QixZQUFJLFVBQVU7QUFDZCxZQUFJLElBQUksSUFBSSxJQUFJLElBQUksS0FBSyxHQUFHLEtBQUssS0FBSyxDQUFDO0FBQ3ZDLFlBQUksS0FBSyxLQUFLLFNBQVM7QUFDckIsY0FBSSxZQUFZO0FBQ2hCLGNBQUksS0FBSztBQUFBLFFBQ1gsT0FBTztBQUNMLGNBQUksWUFBWSxNQUFNO0FBQ3RCLGNBQUksY0FBYztBQUNsQixjQUFJLE9BQU87QUFBQSxRQUNiO0FBQUEsTUFDRjtBQUFBLElBRUY7QUFBQSxFQUNGOzs7QUMzT0EsV0FBUyxLQUE0QixJQUFlO0FBQ2xELFVBQU0sS0FBSyxTQUFTLGVBQWUsRUFBRTtBQUNyQyxRQUFJLENBQUMsSUFBSTtBQUNQLFlBQU0sSUFBSSxNQUFNLGlDQUFpQyxFQUFFLEVBQUU7QUFBQSxJQUN2RDtBQUNBLFdBQU87QUFBQSxFQUNUO0FBRUEsV0FBUyxnQkFDUCxRQUNBLFVBQ0EsUUFDd0U7QUFDeEUsWUFBUSxRQUFRO0FBQUEsTUFDZCxLQUFLO0FBQ0gsZUFBTztBQUFBLFVBQ0wsU0FBUztBQUFBLFVBQ1QsV0FBVztBQUFBLFVBQ1gsVUFBVTtBQUFBLFVBQ1YsTUFBTTtBQUFBLFFBQ1I7QUFBQSxNQUNGLEtBQUs7QUFDSCxlQUFPO0FBQUEsVUFDTCxTQUFTO0FBQUEsVUFDVCxXQUFXO0FBQUEsVUFDWCxVQUFVO0FBQUEsVUFDVixNQUFNO0FBQUEsUUFDUjtBQUFBLE1BQ0YsS0FBSztBQUFBLE1BQ0wsS0FBSyxlQUFlO0FBQ2xCLGdCQUFRLFFBQVE7QUFBQSxVQUNkLEtBQUs7QUFDSCxtQkFBTztBQUFBLGNBQ0wsU0FBUztBQUFBLGNBQ1QsV0FBVztBQUFBLGNBQ1gsVUFDRTtBQUFBLGNBQ0YsTUFBTTtBQUFBLFlBQ1I7QUFBQSxVQUNGLEtBQUs7QUFDSCxtQkFBTztBQUFBLGNBQ0wsU0FBUztBQUFBLGNBQ1QsV0FBVztBQUFBLGNBQ1gsVUFDRTtBQUFBLGNBQ0YsTUFBTTtBQUFBLFlBQ1I7QUFBQSxVQUNGLEtBQUs7QUFDSCxtQkFBTztBQUFBLGNBQ0wsU0FBUztBQUFBLGNBQ1QsV0FBVztBQUFBLGNBQ1gsVUFDRTtBQUFBLGNBQ0YsTUFBTTtBQUFBLFlBQ1I7QUFBQSxVQUNGLEtBQUs7QUFDSCxtQkFBTztBQUFBLGNBQ0wsU0FBUztBQUFBLGNBQ1QsV0FBVztBQUFBLGNBQ1gsVUFDRTtBQUFBLGNBQ0YsTUFBTTtBQUFBLFlBQ1I7QUFBQSxVQUNGLEtBQUs7QUFDSCxtQkFBTztBQUFBLGNBQ0wsU0FBUztBQUFBLGNBQ1QsV0FBVztBQUFBLGNBQ1gsVUFDRTtBQUFBLGNBQ0YsTUFBTTtBQUFBLFlBQ1I7QUFBQSxVQUNGLEtBQUs7QUFDSCxtQkFBTztBQUFBLGNBQ0wsU0FBUztBQUFBLGNBQ1QsV0FBVztBQUFBLGNBQ1gsVUFDRTtBQUFBLGNBQ0YsTUFBTTtBQUFBLFlBQ1I7QUFBQSxVQUNGLEtBQUs7QUFDSCxtQkFBTztBQUFBLGNBQ0wsU0FBUztBQUFBLGNBQ1QsV0FBVztBQUFBLGNBQ1gsVUFDRTtBQUFBLGNBQ0YsTUFBTTtBQUFBLFlBQ1I7QUFBQSxVQUNGLFNBQVM7QUFDUCxrQkFBTSxTQUFTLFdBQVcsS0FBSyxRQUFRLE1BQU07QUFDN0MsbUJBQU87QUFBQSxjQUNMLFNBQVMsbUJBQW1CLE1BQU07QUFBQSxjQUNsQyxXQUFXLG1CQUFtQixNQUFNO0FBQUEsY0FDcEMsVUFDRTtBQUFBLGNBQ0YsTUFBTTtBQUFBLFlBQ1I7QUFBQSxVQUNGO0FBQUEsUUFDRjtBQUFBLE1BQ0Y7QUFBQSxNQUNBLFNBQVM7QUFDUCxjQUFNLFNBQVMsV0FBVyxLQUFLLFFBQVEsTUFBTTtBQUM3QyxlQUFPO0FBQUEsVUFDTCxTQUFTO0FBQUEsVUFDVCxXQUFXLFNBQVMsV0FBVyxNQUFNLDBCQUFxQjtBQUFBLFVBQzFELFVBQVU7QUFBQSxVQUNWLE1BQU0sU0FBUyxTQUFTO0FBQUEsUUFDMUI7QUFBQSxNQUNGO0FBQUEsSUFDRjtBQUFBLEVBQ0Y7QUFFQSxpQkFBZSxZQUEyQjtBQUN4QyxvQ0FBZ0M7QUFDaEMsUUFBSSxTQUFTLFNBQVMsU0FBUyxNQUFNLE9BQU87QUFDMUMsWUFBTSxTQUFTLE1BQU0sTUFBTSxNQUFNLE1BQU07QUFBQSxNQUFDLENBQUM7QUFBQSxJQUMzQztBQUVBLFVBQU0sU0FBUyxLQUF3QixhQUFhO0FBQ3BELFVBQU0sZUFBZSxLQUFxQixlQUFlO0FBQ3pELFVBQU0sa0JBQWtCLEtBQXFCLGtCQUFrQjtBQUMvRCxVQUFNLGtCQUFrQixLQUFxQixrQkFBa0I7QUFDL0QsVUFBTSxTQUFTLEtBQXFCLFNBQVM7QUFDN0MsVUFBTSxhQUFhLEtBQXFCLGFBQWE7QUFDckQsVUFBTSxjQUFjLEtBQXdCLGVBQWU7QUFDM0QsVUFBTSxlQUFlLEtBQXNCLGdCQUFnQjtBQUMzRCxVQUFNLGFBQWEsS0FBcUIsY0FBYztBQUN0RCxVQUFNLGNBQWMsS0FBMkIsZUFBZTtBQUM5RCxVQUFNLGlCQUFpQixLQUF3QixtQkFBbUI7QUFDbEUsVUFBTSxxQkFBcUIsS0FBd0IsdUJBQXVCO0FBQzFFLFVBQU0sbUJBQW1CLEtBQXdCLG9CQUFvQjtBQUNyRSxVQUFNLFdBQVcsS0FBd0IsV0FBVztBQUNwRCxVQUFNLG9CQUFvQixLQUF3QixzQkFBc0I7QUFDeEUsVUFBTSxxQkFBcUIsS0FBd0IsdUJBQXVCO0FBQzFFLFVBQU0sbUJBQW1CLEtBQXdCLG9CQUFvQjtBQUNyRSxVQUFNLFdBQVcsS0FBd0IsV0FBVztBQUNwRCxVQUFNLGFBQWEsS0FBd0IsYUFBYTtBQUN4RCxVQUFNLFVBQVUsS0FBd0IsVUFBVTtBQUNsRCxVQUFNLFdBQVcsS0FBd0IsV0FBVztBQUNwRCxVQUFNLGVBQWUsS0FBc0IsZ0JBQWdCO0FBQzNELFVBQU0sWUFBWSxLQUFxQixZQUFZO0FBQ25ELFVBQU0sZUFBZSxLQUFzQixhQUFhO0FBQ3hELFVBQU0sY0FBYyxLQUFzQixZQUFZO0FBQ3RELFVBQU0sbUJBQW1CLEtBQXNCLGlCQUFpQjtBQUVoRSxVQUFNLGNBQWMsS0FBd0IsZUFBZTtBQUMzRCxVQUFNLFlBQVksS0FBd0IsYUFBYTtBQUN2RCxVQUFNLG1CQUFtQixLQUF3QixxQkFBcUI7QUFDdEUsVUFBTSxtQkFBbUIsS0FBcUIsbUJBQW1CO0FBRWpFLFVBQU0sZ0JBQWdCLG9CQUFJLElBQStCO0FBQ3pELFFBQUksZUFBZTtBQUNuQixRQUFJLGdCQUFnQjtBQUNwQixRQUFJLGFBQWE7QUFDakIsUUFBSSxvQkFBb0I7QUFHeEIsZUFBVyxPQUFPLGVBQWU7QUFDL0IsWUFBTSxNQUFNLFNBQVMsY0FBYyxRQUFRO0FBQzNDLFVBQUksT0FBTztBQUNYLFVBQUksWUFBWTtBQUNoQixVQUFJLFFBQVEsV0FBVyxJQUFJO0FBQzNCLFVBQUksWUFBWSw4QkFBOEIsSUFBSSxLQUFLLG9DQUFvQyxJQUFJLFNBQVM7QUFDeEcsaUJBQVcsWUFBWSxHQUFHO0FBQzFCLG9CQUFjLElBQUksSUFBSSxJQUFJLEdBQUc7QUFBQSxJQUMvQjtBQUVBLFVBQU0sV0FBVyxDQUFDLFVBQTJCO0FBRTNDLG1CQUFhLFVBQVUsT0FBTyxVQUFVLE1BQU0sV0FBVyxXQUFXLFlBQVk7QUFDaEYsc0JBQWdCLFVBQVUsT0FBTyxVQUFVLE1BQU0sV0FBVyxjQUFjLFlBQVk7QUFDdEYsc0JBQWdCLFVBQVUsT0FBTyxVQUFVLENBQUMsZ0JBQWdCLGFBQWE7QUFDekUsdUJBQWlCLFVBQVUsT0FBTyxVQUFVLENBQUMsZ0JBQWdCLENBQUMsYUFBYTtBQUMzRSxhQUFPLFVBQVUsT0FBTyxVQUFVLE1BQU0sV0FBVyxPQUFPO0FBRTFELFlBQU0sUUFBUSxNQUFNLFdBQVcsZUFBZSxNQUFNLFdBQVc7QUFDL0QsZUFBUyxVQUFVLE9BQU8sVUFBVSxDQUFDLFNBQVMsWUFBWTtBQUMxRCxVQUFJLENBQUMsU0FBUyxZQUFZO0FBQ3hCLHFCQUFhO0FBQ2IsaUJBQVMsWUFBWTtBQUNyQixpQkFBUyxhQUFhLGNBQWMsT0FBTztBQUFBLE1BQzdDO0FBR0EsaUJBQVcsQ0FBQyxJQUFJLEdBQUcsS0FBSyxlQUFlO0FBQ3JDLGNBQU0sU0FBUyxPQUFPLE1BQU07QUFDNUIsWUFBSSxVQUFVLE9BQU8sWUFBWSxNQUFNO0FBQ3ZDLFlBQUksYUFBYSxnQkFBZ0IsU0FBUyxTQUFTLE9BQU87QUFBQSxNQUM1RDtBQUdBLFVBQUksTUFBTSxZQUFZLEdBQUc7QUFDdkIsa0JBQVUsY0FBYyxlQUFlLE1BQU0sU0FBUztBQUN0RCxrQkFBVSxVQUFVLE9BQU8sUUFBUTtBQUFBLE1BQ3JDLE9BQU87QUFDTCxrQkFBVSxVQUFVLElBQUksUUFBUTtBQUFBLE1BQ2xDO0FBR0EsbUJBQWEsY0FBYyxPQUFPLE1BQU0sS0FBSztBQUM3QyxrQkFBWSxjQUFjLE9BQU8sTUFBTSxTQUFTO0FBQ2hELHVCQUFpQixjQUFjLE1BQU0sU0FBUyxRQUFRLEtBQUssUUFBRztBQUc5RCx3QkFBa0IsY0FBYyxNQUFNLGVBQWUsT0FBTztBQUM1RCx3QkFBa0IsYUFBYSxnQkFBZ0IsTUFBTSxlQUFlLFNBQVMsT0FBTztBQUVwRix5QkFBbUIsY0FBYyxNQUFNLGNBQWMsT0FBTztBQUM1RCx5QkFBbUIsYUFBYSxnQkFBZ0IsTUFBTSxjQUFjLFNBQVMsT0FBTztBQUdwRixZQUFNLFdBQVcsTUFBTSxjQUFjO0FBQ3JDLFlBQU0sV0FBVyxNQUFNLGVBQWU7QUFFdEMsVUFBSSxNQUFNLGFBQWE7QUFDckIscUJBQWEsY0FBYztBQUMzQixvQkFBWSxRQUFRLE9BQU87QUFDM0IscUJBQWEsY0FBYztBQUMzQixpQkFBUyxRQUFRLE9BQU87QUFDeEIsbUJBQVcsVUFBVSxJQUFJLFFBQVE7QUFBQSxNQUNuQyxPQUFPO0FBQ0wsY0FBTSxPQUFPLGdCQUFnQixNQUFNLFdBQVcsTUFBTSxVQUFVLE1BQU0sY0FBYztBQUNsRixxQkFBYSxjQUFjLEtBQUs7QUFDaEMsb0JBQVksUUFBUSxPQUFPLEtBQUs7QUFDaEMscUJBQWEsY0FBYyxLQUFLO0FBQ2hDLGlCQUFTLFFBQVEsT0FBTyxLQUFLO0FBQzdCLFlBQUksS0FBSyxVQUFVO0FBQ2pCLHNCQUFZLGNBQWMsS0FBSztBQUMvQixxQkFBVyxVQUFVLE9BQU8sUUFBUTtBQUFBLFFBQ3RDLE9BQU87QUFDTCxxQkFBVyxVQUFVLElBQUksUUFBUTtBQUFBLFFBQ25DO0FBQUEsTUFDRjtBQUdBLGVBQVMsVUFBVSxPQUFPLFVBQVUsWUFBWSxDQUFDLE1BQU0sV0FBVztBQUdsRSxlQUFTLFdBQVcsQ0FBQztBQUNyQixlQUFTLGNBQWM7QUFDdkIsaUJBQVcsV0FBVyxDQUFDO0FBQUEsSUFDekI7QUFFQSxVQUFNLE9BQU8sSUFBSSxjQUFjLFFBQVEsRUFBRSxlQUFlLFNBQVMsQ0FBQztBQUVsRSxVQUFNLGNBQWMsSUFBSSxZQUFZLEtBQUssaUJBQWlCLEdBQUc7QUFBQSxNQUMzRCxRQUFRLEtBQWtCLFNBQVM7QUFBQSxNQUNuQyxNQUFNLEtBQWtCLE9BQU87QUFBQSxNQUMvQixXQUFXLEtBQWtCLFVBQVU7QUFBQSxNQUN2QyxhQUFhLEtBQWtCLFlBQVk7QUFBQSxNQUMzQyxZQUFZLEtBQWtCLFdBQVc7QUFBQSxNQUN6QyxRQUFRLEtBQXdCLFdBQVc7QUFBQSxJQUM3QyxDQUFDO0FBRUQsVUFBTSxnQkFBZ0IsQ0FBQyxTQUFrQixVQUFtQjtBQUMxRCxrQkFBWSxjQUFjLFVBQVUsVUFBVSxjQUFjO0FBQzVELGtCQUFZLGFBQWEsZ0JBQWdCLFVBQVUsU0FBUyxPQUFPO0FBQUEsSUFDckU7QUFFQSxVQUFNLGdCQUFnQixNQUFNO0FBQzFCLGtCQUFZLEtBQUs7QUFDakIsb0JBQWMsS0FBSztBQUFBLElBQ3JCO0FBRUEscUJBQWlCLGlCQUFpQixTQUFTLE1BQU07QUFDL0Msc0JBQWdCO0FBQ2hCLGVBQVMsS0FBSyxlQUFlLENBQUM7QUFBQSxJQUNoQyxDQUFDO0FBRUQsY0FBVSxpQkFBaUIsU0FBUyxNQUFNO0FBQ3hDLHNCQUFnQjtBQUNoQixvQkFBYztBQUNkLGVBQVMsS0FBSyxlQUFlLENBQUM7QUFBQSxJQUNoQyxDQUFDO0FBRUQsZ0JBQVksaUJBQWlCLFNBQVMsTUFBTTtBQUMxQyxVQUFJLFlBQVksVUFBVSxHQUFHO0FBQzNCLHNCQUFjO0FBQ2Q7QUFBQSxNQUNGO0FBQ0Esa0JBQVksU0FBUztBQUNyQixvQkFBYyxPQUFPLHNCQUFpQjtBQUN0QyxXQUFLLEtBQUssVUFBVSxFQUFFLEtBQUssQ0FBQyxXQUFXO0FBQ3JDLFlBQUksV0FBVyxVQUFVO0FBQ3ZCLHNCQUFZLE1BQU07QUFDbEIsd0JBQWMsSUFBSTtBQUFBLFFBQ3BCLE9BQU87QUFDTCxnQkFBTSxLQUFLLEtBQUssZUFBZTtBQUMvQix3QkFBYyxPQUFPLG9CQUFvQixHQUFHLFlBQVksTUFBTSxnQkFBVztBQUFBLFFBQzNFO0FBQUEsTUFDRixDQUFDO0FBQUEsSUFDSCxDQUFDO0FBRUQsVUFBTSxlQUFlLE1BQU07QUFDekIscUJBQWU7QUFDZixZQUFNLEtBQUssS0FBSyxlQUFlO0FBQy9CLFVBQUksR0FBRyxXQUFXLGVBQWUsR0FBRyxXQUFXLFdBQVc7QUFDeEQsYUFBSyxNQUFNO0FBQ1gsNEJBQW9CO0FBQUEsTUFDdEI7QUFDQSxlQUFTLEVBQUU7QUFBQSxJQUNiO0FBRUEsVUFBTSxnQkFBZ0IsTUFBTTtBQUMxQixVQUFJLENBQUMsYUFBYztBQUNuQixxQkFBZTtBQUNmLHNCQUFnQjtBQUNoQixvQkFBYztBQUNkLFVBQUksbUJBQW1CO0FBQ3JCLDRCQUFvQjtBQUNwQixhQUFLLE9BQU87QUFBQSxNQUNkO0FBQ0EsZUFBUyxLQUFLLGVBQWUsQ0FBQztBQUFBLElBQ2hDO0FBRUEsZUFBVyxDQUFDLElBQUksR0FBRyxLQUFLLGVBQWU7QUFDckMsVUFBSSxpQkFBaUIsU0FBUyxNQUFNLEtBQUssYUFBYSxFQUFFLENBQUM7QUFBQSxJQUMzRDtBQUVBLGdCQUFZLGlCQUFpQixTQUFTLE1BQU07QUFDMUMsVUFBSSxLQUFLLGVBQWUsRUFBRSxZQUFhO0FBQ3ZDLFdBQUssS0FBSyxVQUFVO0FBQUEsSUFDdEIsQ0FBQztBQUVELG1CQUFlLGlCQUFpQixTQUFTLE1BQU07QUFDN0MsV0FBSyxlQUFlLE1BQU0sSUFBSTtBQUFBLElBQ2hDLENBQUM7QUFFRCx1QkFBbUIsaUJBQWlCLFNBQVMsWUFBWTtBQUN6RCxxQkFBaUIsaUJBQWlCLFNBQVMsWUFBWTtBQUN2RCxxQkFBaUIsaUJBQWlCLFNBQVMsYUFBYTtBQUV4RCxzQkFBa0IsaUJBQWlCLFNBQVMsTUFBTTtBQUNoRCxXQUFLLG1CQUFtQjtBQUFBLElBQzFCLENBQUM7QUFFRCx1QkFBbUIsaUJBQWlCLFNBQVMsTUFBTTtBQUNqRCxXQUFLLGtCQUFrQjtBQUFBLElBQ3pCLENBQUM7QUFFRCxXQUFPLGlCQUFpQixXQUFXLENBQUMsTUFBTTtBQUN4QyxVQUFJLEVBQUUsU0FBUyxZQUFZLGNBQWM7QUFDdkMsVUFBRSxlQUFlO0FBQ2pCLFlBQUksZUFBZTtBQUNqQixvQkFBVSxNQUFNO0FBQ2hCO0FBQUEsUUFDRjtBQUNBLHNCQUFjO0FBQUEsTUFDaEI7QUFBQSxJQUNGLENBQUM7QUFFRCxhQUFTLGlCQUFpQixTQUFTLE1BQU07QUFDdkMsVUFBSSxTQUFTLFNBQVU7QUFDdkIscUJBQWU7QUFDZiwwQkFBb0I7QUFDcEIsV0FBSyxLQUFLLFNBQVM7QUFBQSxJQUNyQixDQUFDO0FBRUQsZUFBVyxpQkFBaUIsU0FBUyxNQUFNO0FBQ3pDLFVBQUksV0FBVyxTQUFVO0FBQ3pCLHFCQUFlO0FBQ2YsMEJBQW9CO0FBQ3BCLFdBQUssS0FBSyxTQUFTO0FBQUEsSUFDckIsQ0FBQztBQUVELFVBQU0sU0FBUyxNQUFNO0FBQ25CLHFCQUFlO0FBQ2YsMEJBQW9CO0FBQ3BCLFdBQUssVUFBVTtBQUFBLElBQ2pCO0FBQ0EsWUFBUSxpQkFBaUIsU0FBUyxNQUFNO0FBRXhDLFVBQU0sYUFBYTtBQUNuQixVQUFNLFlBQVk7QUFDbEIsVUFBTSxZQUFZLENBQUMsV0FBb0I7QUFDckMsbUJBQWE7QUFDYixVQUFJLE9BQVEsTUFBSyxNQUFNO0FBQUEsVUFDbEIsTUFBSyxPQUFPO0FBQ2pCLGVBQVMsWUFBWSxTQUFTLFlBQVk7QUFDMUMsZUFBUyxhQUFhLGNBQWMsU0FBUyxXQUFXLE9BQU87QUFBQSxJQUNqRTtBQUNBLGFBQVMsWUFBWTtBQUNyQixhQUFTLGlCQUFpQixTQUFTLE1BQU0sVUFBVSxDQUFDLFVBQVUsQ0FBQztBQUUvRCxhQUFTLGlCQUFpQixTQUFTLE1BQU07QUFDdkMsVUFBSSxLQUFLLGVBQWUsRUFBRSxZQUFhO0FBQ3ZDLFdBQUssS0FBSyxTQUFTO0FBQUEsSUFDckIsQ0FBQztBQUVELFVBQU0sS0FBSyxLQUFLO0FBQUEsRUFDbEI7QUFFQSxPQUFLLFVBQVU7IiwKICAibmFtZXMiOiBbXQp9Cg==
