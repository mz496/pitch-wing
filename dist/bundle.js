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
      const rightMargin = (layout.compact ? 14 : 20) + pillH + 10;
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
      if (state.micLevel !== null) {
        this.drawMicLevelBar(x - 10, y, pillH, state.micLevel);
      }
    }
    /** Tiny vertical mic level meter; its right edge sits at `rightX`, aligned with the score pill. */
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
      this.paused = false;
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
      this.paused = false;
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
        time: this.time,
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
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vc3JjL3BsYXRmb3JtLmpzIiwgIi4uL3NyYy90eXBlcy50cyIsICIuLi9zcmMvc291bmQudHMiLCAiLi4vc3JjL3BpdGNoRGV0ZWN0b3IudHMiLCAiLi4vc3JjL3JlbmRlcmVyLnRzIiwgIi4uL3NyYy9nYW1lLnRzIiwgIi4uL3NyYy9waXRjaFRlc3Rlci50cyIsICIuLi9zcmMvbWFpbi50cyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsidmFyIEhPU1RfU1RPUkFHRV9USU1FT1VUX01TID0gMmUzO1xudmFyIHRpbWVkT3V0U3RvcmFnZXMgPSAvKiBAX19QVVJFX18gKi8gbmV3IFdlYWtTZXQoKTtcbmZ1bmN0aW9uIGdldFBpbGxvd2ZvcnQoKSB7XG4gIHJldHVybiBnbG9iYWxUaGlzLnBpbGxvd2ZvcnQ7XG59XG5mdW5jdGlvbiBjYWxsSG9zdFN0b3JhZ2Uoc3RvcmFnZSwgZm4pIHtcbiAgaWYgKHRpbWVkT3V0U3RvcmFnZXMuaGFzKHN0b3JhZ2UpKSB7XG4gICAgcmV0dXJuIFByb21pc2UucmVqZWN0KG5ldyBFcnJvcihcIkhvc3Qgc3RvcmFnZSB0aW1lZCBvdXRcIikpO1xuICB9XG4gIHJldHVybiBuZXcgUHJvbWlzZSgocmVzb2x2ZSwgcmVqZWN0KSA9PiB7XG4gICAgbGV0IHNldHRsZWQgPSBmYWxzZTtcbiAgICBjb25zdCB0aW1lciA9IHNldFRpbWVvdXQoKCkgPT4ge1xuICAgICAgaWYgKHNldHRsZWQpIHJldHVybjtcbiAgICAgIHNldHRsZWQgPSB0cnVlO1xuICAgICAgdGltZWRPdXRTdG9yYWdlcy5hZGQoc3RvcmFnZSk7XG4gICAgICBjb25zb2xlLndhcm4oXG4gICAgICAgIFwiW3dlYi1raXRdIGhvc3Qgc3RvcmFnZSB0aW1lZCBvdXQ7IGZhbGxpbmcgYmFjayB0byBsb2NhbFN0b3JhZ2UgZm9yIHRoaXMgc2Vzc2lvbi5cIlxuICAgICAgKTtcbiAgICAgIHJlamVjdChuZXcgRXJyb3IoXCJIb3N0IHN0b3JhZ2UgdGltZWQgb3V0XCIpKTtcbiAgICB9LCBIT1NUX1NUT1JBR0VfVElNRU9VVF9NUyk7XG4gICAgUHJvbWlzZS5yZXNvbHZlKCkudGhlbihmbikudGhlbihcbiAgICAgICh2YWx1ZSkgPT4ge1xuICAgICAgICBjbGVhclRpbWVvdXQodGltZXIpO1xuICAgICAgICBpZiAoIXNldHRsZWQpIHtcbiAgICAgICAgICBzZXR0bGVkID0gdHJ1ZTtcbiAgICAgICAgICByZXNvbHZlKHZhbHVlKTtcbiAgICAgICAgfVxuICAgICAgfSxcbiAgICAgIChlcnIpID0+IHtcbiAgICAgICAgY2xlYXJUaW1lb3V0KHRpbWVyKTtcbiAgICAgICAgaWYgKCFzZXR0bGVkKSB7XG4gICAgICAgICAgc2V0dGxlZCA9IHRydWU7XG4gICAgICAgICAgcmVqZWN0KGVycik7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICApO1xuICB9KTtcbn1cbmZ1bmN0aW9uIHJlYWRMb2NhbFN0b3JhZ2Uoa2V5LCBkZWZhdWx0VmFsdWUpIHtcbiAgdHJ5IHtcbiAgICBjb25zdCByYXcgPSBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8uZ2V0SXRlbShrZXkpO1xuICAgIGlmIChyYXcgPT09IG51bGwgfHwgcmF3ID09PSB1bmRlZmluZWQpIHJldHVybiBkZWZhdWx0VmFsdWU7XG4gICAgcmV0dXJuIEpTT04ucGFyc2UocmF3KTtcbiAgfSBjYXRjaCB7XG4gICAgcmV0dXJuIGRlZmF1bHRWYWx1ZTtcbiAgfVxufVxuZnVuY3Rpb24gd3JpdGVMb2NhbFN0b3JhZ2Uoa2V5LCB2YWx1ZSkge1xuICB0cnkge1xuICAgIGlmICh2YWx1ZSA9PT0gdW5kZWZpbmVkKSB7XG4gICAgICBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8ucmVtb3ZlSXRlbShrZXkpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCBzZXJpYWxpemVkID0gSlNPTi5zdHJpbmdpZnkodmFsdWUpO1xuICAgIGlmIChzZXJpYWxpemVkICE9PSB1bmRlZmluZWQpIHtcbiAgICAgIGdsb2JhbFRoaXMubG9jYWxTdG9yYWdlPy5zZXRJdGVtKGtleSwgc2VyaWFsaXplZCk7XG4gICAgfVxuICB9IGNhdGNoIHtcbiAgfVxufVxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIGxvYWRTdGF0ZShrZXksIGRlZmF1bHRWYWx1ZSkge1xuICBjb25zdCBzdG9yYWdlID0gZ2V0UGlsbG93Zm9ydCgpPy5zdG9yYWdlO1xuICBpZiAoc3RvcmFnZT8uZ2V0KSB7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHZhbHVlID0gYXdhaXQgY2FsbEhvc3RTdG9yYWdlKFxuICAgICAgICBzdG9yYWdlLFxuICAgICAgICAoKSA9PiBzdG9yYWdlLmdldChrZXksIGRlZmF1bHRWYWx1ZSlcbiAgICAgICk7XG4gICAgICByZXR1cm4gdmFsdWUgPT09IG51bGwgfHwgdmFsdWUgPT09IHVuZGVmaW5lZCA/IGRlZmF1bHRWYWx1ZSA6IHZhbHVlO1xuICAgIH0gY2F0Y2gge1xuICAgIH1cbiAgfVxuICByZXR1cm4gcmVhZExvY2FsU3RvcmFnZShrZXksIGRlZmF1bHRWYWx1ZSk7XG59XG5leHBvcnQgYXN5bmMgZnVuY3Rpb24gc2F2ZVN0YXRlKGtleSwgdmFsdWUpIHtcbiAgY29uc3Qgc3RvcmFnZSA9IGdldFBpbGxvd2ZvcnQoKT8uc3RvcmFnZTtcbiAgaWYgKHN0b3JhZ2U/LnNldCkge1xuICAgIHRyeSB7XG4gICAgICByZXR1cm4gYXdhaXQgY2FsbEhvc3RTdG9yYWdlKHN0b3JhZ2UsICgpID0+IHN0b3JhZ2Uuc2V0KGtleSwgdmFsdWUpKTtcbiAgICB9IGNhdGNoIHtcbiAgICB9XG4gIH1cbiAgd3JpdGVMb2NhbFN0b3JhZ2Uoa2V5LCB2YWx1ZSk7XG4gIHJldHVybiB2YWx1ZTtcbn1cbmZ1bmN0aW9uIG1pcnJvckF1dG9TYXZlVG9Mb2NhbFN0b3JhZ2UoZGF0YSwgb3B0aW9ucykge1xuICBpZiAoZGF0YSA9PT0gdW5kZWZpbmVkIHx8IGRhdGEgPT09IG51bGwpIHJldHVybjtcbiAgaWYgKG9wdGlvbnMua2V5KSB7XG4gICAgd3JpdGVMb2NhbFN0b3JhZ2Uob3B0aW9ucy5rZXksIGRhdGEpO1xuICB9IGVsc2UgaWYgKHR5cGVvZiBkYXRhID09PSBcIm9iamVjdFwiICYmICFBcnJheS5pc0FycmF5KGRhdGEpKSB7XG4gICAgZm9yIChjb25zdCBbaywgdl0gb2YgT2JqZWN0LmVudHJpZXMoZGF0YSkpIHtcbiAgICAgIGlmICh2ICE9PSB1bmRlZmluZWQpIHdyaXRlTG9jYWxTdG9yYWdlKGssIHYpO1xuICAgIH1cbiAgfVxufVxuYXN5bmMgZnVuY3Rpb24gcGVyc2lzdEF1dG9TYXZlUmVzdWx0KGRhdGEsIG9wdGlvbnMpIHtcbiAgaWYgKGRhdGEgPT09IHVuZGVmaW5lZCB8fCBkYXRhID09PSBudWxsKSByZXR1cm47XG4gIGlmIChvcHRpb25zLmtleSkge1xuICAgIGF3YWl0IHNhdmVTdGF0ZShvcHRpb25zLmtleSwgZGF0YSk7XG4gIH0gZWxzZSBpZiAodHlwZW9mIGRhdGEgPT09IFwib2JqZWN0XCIgJiYgIUFycmF5LmlzQXJyYXkoZGF0YSkpIHtcbiAgICBhd2FpdCBQcm9taXNlLmFsbChcbiAgICAgIE9iamVjdC5lbnRyaWVzKGRhdGEpLmZpbHRlcigoWywgdl0pID0+IHYgIT09IHVuZGVmaW5lZCkubWFwKChbaywgdl0pID0+IHNhdmVTdGF0ZShrLCB2KSlcbiAgICApO1xuICB9XG59XG5leHBvcnQgZnVuY3Rpb24gcmVnaXN0ZXJBdXRvU2F2ZShjYWxsYmFjaywgb3B0aW9ucyA9IHt9KSB7XG4gIGNvbnN0IHN0b3JhZ2UgPSBnZXRQaWxsb3dmb3J0KCk/LnN0b3JhZ2U7XG4gIGlmIChzdG9yYWdlPy5vbkF1dG9TYXZlICYmICF0aW1lZE91dFN0b3JhZ2VzLmhhcyhzdG9yYWdlKSkge1xuICAgIHJldHVybiBzdG9yYWdlLm9uQXV0b1NhdmUoYXN5bmMgKHJlYXNvbikgPT4ge1xuICAgICAgY29uc3QgZGF0YSA9IGF3YWl0IGNhbGxiYWNrKHJlYXNvbik7XG4gICAgICBpZiAodGltZWRPdXRTdG9yYWdlcy5oYXMoc3RvcmFnZSkpIHtcbiAgICAgICAgYXdhaXQgcGVyc2lzdEF1dG9TYXZlUmVzdWx0KGRhdGEsIG9wdGlvbnMpO1xuICAgICAgICByZXR1cm4gdW5kZWZpbmVkO1xuICAgICAgfVxuICAgICAgbWlycm9yQXV0b1NhdmVUb0xvY2FsU3RvcmFnZShkYXRhLCBvcHRpb25zKTtcbiAgICAgIHJldHVybiBkYXRhO1xuICAgIH0sIG9wdGlvbnMpO1xuICB9XG4gIGxldCBkaXNwb3NlZCA9IGZhbHNlO1xuICBjb25zdCBydW4gPSBhc3luYyAocmVhc29uKSA9PiB7XG4gICAgaWYgKGRpc3Bvc2VkKSByZXR1cm47XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IGRhdGEgPSBhd2FpdCBjYWxsYmFjayhyZWFzb24pO1xuICAgICAgYXdhaXQgcGVyc2lzdEF1dG9TYXZlUmVzdWx0KGRhdGEsIG9wdGlvbnMpO1xuICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICBjb25zb2xlLmVycm9yKFwiW3dlYi1raXRdIGF1dG8tc2F2ZTpcIiwgZXJyb3IpO1xuICAgIH1cbiAgfTtcbiAgY29uc3QgYWJvcnQgPSBuZXcgQWJvcnRDb250cm9sbGVyKCk7XG4gIGNvbnN0IGxpc3RlbmVyT3B0cyA9IHsgc2lnbmFsOiBhYm9ydC5zaWduYWwgfTtcbiAgY29uc3QgZG9jID0gZ2xvYmFsVGhpcy5kb2N1bWVudDtcbiAgY29uc3Qgd2luID0gZ2xvYmFsVGhpcy53aW5kb3c7XG4gIGRvYz8uYWRkRXZlbnRMaXN0ZW5lcihcbiAgICBcInZpc2liaWxpdHljaGFuZ2VcIixcbiAgICAoKSA9PiB7XG4gICAgICBpZiAoZG9jPy52aXNpYmlsaXR5U3RhdGUgPT09IFwiaGlkZGVuXCIpIHZvaWQgcnVuKFwidmlzaWJpbGl0eWNoYW5nZVwiKTtcbiAgICB9LFxuICAgIGxpc3RlbmVyT3B0c1xuICApO1xuICB3aW4/LmFkZEV2ZW50TGlzdGVuZXIoXCJwYWdlaGlkZVwiLCAoKSA9PiB2b2lkIHJ1bihcInBhZ2VoaWRlXCIpLCBsaXN0ZW5lck9wdHMpO1xuICBjb25zdCByYXdJbnRlcnZhbCA9IG9wdGlvbnMuaW50ZXJ2YWxNcyA/PyAxZTQ7XG4gIGxldCB0aW1lciA9IG51bGw7XG4gIGlmIChOdW1iZXIuaXNGaW5pdGUocmF3SW50ZXJ2YWwpICYmIHJhd0ludGVydmFsID4gMCkge1xuICAgIGNvbnN0IGNsYW1wZWRNcyA9IE1hdGgubWF4KDFlMywgcmF3SW50ZXJ2YWwpO1xuICAgIHRpbWVyID0gc2V0SW50ZXJ2YWwoKCkgPT4gdm9pZCBydW4oXCJpbnRlcnZhbFwiKSwgY2xhbXBlZE1zKTtcbiAgfVxuICByZXR1cm4gKCkgPT4ge1xuICAgIGRpc3Bvc2VkID0gdHJ1ZTtcbiAgICBhYm9ydC5hYm9ydCgpO1xuICAgIGlmICh0aW1lciAhPT0gbnVsbCkgY2xlYXJJbnRlcnZhbCh0aW1lcik7XG4gIH07XG59XG4iLCAiZXhwb3J0IHR5cGUgR2FtZVNjcmVlbiA9ICd0aXRsZScgfCAnY291bnRkb3duJyB8ICdwbGF5aW5nJyB8ICdnYW1lb3Zlcic7XG5cbmV4cG9ydCB0eXBlIE1pY1N0YXR1cyA9ICdpZGxlJyB8ICdyZXF1ZXN0aW5nJyB8ICdhY3RpdmUnIHwgJ2RlbmllZCcgfCAndW5hdmFpbGFibGUnO1xuXG5leHBvcnQgdHlwZSBNaWNCbG9ja1JlYXNvbiA9XG4gIHwgJ25vbmUnXG4gIHwgJ29wYXF1ZV9vcmlnaW4nXG4gIHwgJ2luc2VjdXJlX2NvbnRleHQnXG4gIHwgJ3Blcm1pc3Npb25zX3BvbGljeSdcbiAgfCAnYXVkaW9fc2Vzc2lvbidcbiAgfCAncGVybWlzc2lvbl9kZW5pZWQnXG4gIHwgJ25vdF9mb3VuZCdcbiAgfCAnYnVzeSdcbiAgfCAndW5zdXBwb3J0ZWQnXG4gIHwgJ290aGVyJztcblxuZXhwb3J0IGludGVyZmFjZSBPY3RhdmVSYW5nZSB7XG4gIGlkOiBzdHJpbmc7XG4gIGxhYmVsOiBzdHJpbmc7XG4gIHJvb3RNaWRpOiBudW1iZXI7IC8vIEJvdHRvbSBub3RlIE1JREkgbnVtYmVyIChlLmcuIEM0ID0gNjApXG4gIHRvcE1pZGk6IG51bWJlcjsgIC8vIFRvcCBub3RlIE1JREkgbnVtYmVyIChyb290TWlkaSArIDEyKVxuICB2b2ljZUhpbnQ6IHN0cmluZztcbn1cblxuZXhwb3J0IGNvbnN0IE9DVEFWRV9SQU5HRVM6IE9jdGF2ZVJhbmdlW10gPSBbXG4gIHsgaWQ6ICdDMy1DNCcsIGxhYmVsOiAnQzNcdTIwMTNDNCcsIHJvb3RNaWRpOiA0OCwgdG9wTWlkaTogNjAsIHZvaWNlSGludDogJ0xvdycgfSxcbiAgeyBpZDogJ0YzLUY0JywgbGFiZWw6ICdGM1x1MjAxM0Y0Jywgcm9vdE1pZGk6IDUzLCB0b3BNaWRpOiA2NSwgdm9pY2VIaW50OiAnQmFyaXRvbmUnIH0sXG4gIHsgaWQ6ICdBMy1BNCcsIGxhYmVsOiAnQTNcdTIwMTNBNCcsIHJvb3RNaWRpOiA1NywgdG9wTWlkaTogNjksIHZvaWNlSGludDogJ0FsdG8nIH0sXG4gIHsgaWQ6ICdDNC1DNScsIGxhYmVsOiAnQzRcdTIwMTNDNScsIHJvb3RNaWRpOiA2MCwgdG9wTWlkaTogNzIsIHZvaWNlSGludDogJ01pZGRsZScgfSxcbiAgeyBpZDogJ0Y0LUY1JywgbGFiZWw6ICdGNFx1MjAxM0Y1Jywgcm9vdE1pZGk6IDY1LCB0b3BNaWRpOiA3Nywgdm9pY2VIaW50OiAnTWV6em8nIH0sXG4gIHsgaWQ6ICdBNC1BNScsIGxhYmVsOiAnQTRcdTIwMTNBNScsIHJvb3RNaWRpOiA2OSwgdG9wTWlkaTogODEsIHZvaWNlSGludDogJ0hpZ2gnIH0sXG5dO1xuXG5leHBvcnQgY29uc3QgREVGQVVMVF9PQ1RBVkVfSUQgPSAnQzQtQzUnO1xuXG5jb25zdCBOT1RFX05BTUVTID0gWydDJywgJ0MjJywgJ0QnLCAnRCMnLCAnRScsICdGJywgJ0YjJywgJ0cnLCAnRyMnLCAnQScsICdBIycsICdCJ10gYXMgY29uc3Q7XG5cbmV4cG9ydCBmdW5jdGlvbiBtaWRpVG9GcmVxKG1pZGk6IG51bWJlcik6IG51bWJlciB7XG4gIHJldHVybiA0NDAgKiBNYXRoLnBvdygyLCAobWlkaSAtIDY5KSAvIDEyKTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGZyZXFUb01pZGkoZnJlcTogbnVtYmVyKTogbnVtYmVyIHtcbiAgcmV0dXJuIDY5ICsgMTIgKiBNYXRoLmxvZzIoZnJlcSAvIDQ0MCk7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBtaWRpVG9Ob3RlTmFtZShtaWRpOiBudW1iZXIpOiBzdHJpbmcge1xuICBjb25zdCByb3VuZGVkID0gTWF0aC5yb3VuZChtaWRpKTtcbiAgY29uc3Qgbm90ZUlkeCA9ICgocm91bmRlZCAlIDEyKSArIDEyKSAlIDEyO1xuICBjb25zdCBvY3RhdmUgPSBNYXRoLmZsb29yKHJvdW5kZWQgLyAxMikgLSAxO1xuICByZXR1cm4gYCR7Tk9URV9OQU1FU1tub3RlSWR4XX0ke29jdGF2ZX1gO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gbWlkaVRvUGl0Y2hDbGFzcyhtaWRpOiBudW1iZXIpOiBzdHJpbmcge1xuICBjb25zdCByb3VuZGVkID0gTWF0aC5yb3VuZChtaWRpKTtcbiAgY29uc3Qgbm90ZUlkeCA9ICgocm91bmRlZCAlIDEyKSArIDEyKSAlIDEyO1xuICByZXR1cm4gTk9URV9OQU1FU1tub3RlSWR4XTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGlzTmF0dXJhbE5vdGUobWlkaTogbnVtYmVyKTogYm9vbGVhbiB7XG4gIGNvbnN0IG5vdGVJZHggPSAoKE1hdGgucm91bmQobWlkaSkgJSAxMikgKyAxMikgJSAxMjtcbiAgcmV0dXJuIG5vdGVJZHggPT09IDAgfHwgbm90ZUlkeCA9PT0gMiB8fCBub3RlSWR4ID09PSA0IHx8IG5vdGVJZHggPT09IDUgfHwgbm90ZUlkeCA9PT0gNyB8fCBub3RlSWR4ID09PSA5IHx8IG5vdGVJZHggPT09IDExO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gZ2V0T2N0YXZlQnlJZChpZDogc3RyaW5nKTogT2N0YXZlUmFuZ2Uge1xuICByZXR1cm4gT0NUQVZFX1JBTkdFUy5maW5kKChvKSA9PiBvLmlkID09PSBpZCkgPz8gT0NUQVZFX1JBTkdFU1szXTtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBQaXBlIHtcbiAgaWQ6IG51bWJlcjtcbiAgeDogbnVtYmVyO1xuICB3aWR0aDogbnVtYmVyO1xuICB0YXJnZXRTZW1pdG9uZTogbnVtYmVyOyAvLyAwLi4xMiB3aXRoaW4gc2VsZWN0ZWQgb2N0YXZlXG4gIGNsZWFyZWQ6IGJvb2xlYW47XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgQ2xvdWQge1xuICB4OiBudW1iZXI7XG4gIHlGcmFjOiBudW1iZXI7IC8vIDAuLjEgb2Ygdmlld3BvcnQgaGVpZ2h0XG4gIHNjYWxlOiBudW1iZXI7XG4gIHNwZWVkOiBudW1iZXI7XG4gIG9wYWNpdHk6IG51bWJlcjtcbiAgdmFyaWFudDogbnVtYmVyO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFBpdGNoUmVhZGluZyB7XG4gIGZyZXF1ZW5jeTogbnVtYmVyO1xuICBtaWRpOiBudW1iZXI7XG4gIHNlbWl0b25lOiBudW1iZXI7IC8vIGNvbnRpbnVvdXMgb2Zmc2V0IGZyb20gb2N0YXZlIHJvb3QgKGNhbiBiZSBzbGlnaHRseSBvdXRzaWRlIDAuLjEyKVxuICBjZW50c09mZjogbnVtYmVyOyAvLyAtNTAuLis1MCByZWxhdGl2ZSB0byBuZWFyZXN0IGludGVnZXIgc2VtaXRvbmVcbiAgY2xhcml0eTogbnVtYmVyOyAgLy8gMC4uMVxuICBybXM6IG51bWJlcjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBCaXJkU3RhdGUge1xuICB4OiBudW1iZXI7XG4gIHk6IG51bWJlcjtcbiAgc2VtaXRvbmU6IG51bWJlcjsgICAgICAgLy8gc21vb3RoZWQgY29udGludW91cyBzZW1pdG9uZSAoMC4uMTIpXG4gIHRhcmdldFNlbWl0b25lOiBudW1iZXI7IC8vIHRhcmdldCBzZW1pdG9uZSBmcm9tIG1pYyBvciBmYWxsYmFja1xuICB2ZWxvY2l0eVk6IG51bWJlcjtcbiAgd2luZ1BoYXNlOiBudW1iZXI7XG4gIHRpbHQ6IG51bWJlcjtcbiAgc2luZ2luZzogYm9vbGVhbjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBTYXZlZERhdGEge1xuICBzY2hlbWFWZXJzaW9uOiBudW1iZXI7XG4gIGhpZ2hTY29yZTogbnVtYmVyO1xuICBzZWxlY3RlZE9jdGF2ZUlkOiBzdHJpbmc7XG4gIHNob3dOb3RlUmFpbDogYm9vbGVhbjtcbiAgY2xpY2tUb0RyYWc6IGJvb2xlYW47XG59XG5cbmV4cG9ydCBjb25zdCBERUZBVUxUX1NBVkVEX0RBVEE6IFNhdmVkRGF0YSA9IHtcbiAgc2NoZW1hVmVyc2lvbjogMSxcbiAgaGlnaFNjb3JlOiAwLFxuICBzZWxlY3RlZE9jdGF2ZUlkOiBERUZBVUxUX09DVEFWRV9JRCxcbiAgc2hvd05vdGVSYWlsOiBmYWxzZSxcbiAgY2xpY2tUb0RyYWc6IGZhbHNlLFxufTtcblxuZXhwb3J0IGludGVyZmFjZSBHYW1lUHVibGljU3RhdGUge1xuICBzY3JlZW46IEdhbWVTY3JlZW47XG4gIHNjb3JlOiBudW1iZXI7XG4gIGhpZ2hTY29yZTogbnVtYmVyO1xuICBsaXZlczogbnVtYmVyO1xuICBvY3RhdmVJZDogc3RyaW5nO1xuICBjb3VudGRvd25WYWx1ZTogbnVtYmVyO1xuICBjdXJyZW50Tm90ZTogc3RyaW5nO1xuICB0YXJnZXROb3RlOiBzdHJpbmc7XG4gIG1pY1N0YXR1czogTWljU3RhdHVzO1xuICBtaWNFcnJvcjogc3RyaW5nO1xuICBtaWNCbG9ja1JlYXNvbjogTWljQmxvY2tSZWFzb247XG4gIG1pY0xldmVsOiBudW1iZXI7XG4gIHNob3dOb3RlUmFpbDogYm9vbGVhbjtcbiAgY2xpY2tUb0RyYWc6IGJvb2xlYW47XG4gIHBsYXllcjoge1xuICAgIHg6IG51bWJlcjtcbiAgICB5OiBudW1iZXI7XG4gICAgc2VtaXRvbmU6IG51bWJlcjtcbiAgfTtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBHYW1lSGFuZGxlIHtcbiAgc3RhdGU6IEdhbWVQdWJsaWNTdGF0ZTtcbiAgc2ltKHNlY29uZHM6IG51bWJlcik6IHZvaWQ7XG4gIHNldFBpdGNoU2VtaXRvbmUoc2VtaXRvbmU6IG51bWJlcik6IHZvaWQ7XG4gIHNldENsaWNrVG9EcmFnKGVuYWJsZWQ6IGJvb2xlYW4pOiB2b2lkO1xuICBzdGFydEdhbWUoKTogdm9pZDtcbiAgcGF1c2UoKTogdm9pZDtcbiAgcmVzdW1lKCk6IHZvaWQ7XG59XG5cbmRlY2xhcmUgZ2xvYmFsIHtcbiAgaW50ZXJmYWNlIFdpbmRvdyB7XG4gICAgZ2FtZT86IEdhbWVIYW5kbGU7XG4gIH1cbn1cbiIsICJpbXBvcnQgeyBtaWRpVG9GcmVxIH0gZnJvbSAnLi90eXBlcyc7XG5cbmludGVyZmFjZSBOYXZpZ2F0b3JXaXRoQXVkaW9TZXNzaW9uIGV4dGVuZHMgTmF2aWdhdG9yIHtcbiAgYXVkaW9TZXNzaW9uPzogeyB0eXBlOiBzdHJpbmcgfTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTogdm9pZCB7XG4gIGlmICh0eXBlb2YgbmF2aWdhdG9yID09PSAndW5kZWZpbmVkJyB8fCAhKCdhdWRpb1Nlc3Npb24nIGluIG5hdmlnYXRvcikpIHJldHVybjtcbiAgY29uc3QgbmF2ID0gbmF2aWdhdG9yIGFzIE5hdmlnYXRvcldpdGhBdWRpb1Nlc3Npb247XG4gIGlmICghbmF2LmF1ZGlvU2Vzc2lvbikgcmV0dXJuO1xuICB0cnkge1xuICAgIGlmIChuYXYuYXVkaW9TZXNzaW9uLnR5cGUgIT09ICdwbGF5LWFuZC1yZWNvcmQnKSB7XG4gICAgICBuYXYuYXVkaW9TZXNzaW9uLnR5cGUgPSAncGxheS1hbmQtcmVjb3JkJztcbiAgICB9XG4gIH0gY2F0Y2gge1xuICAgIC8vIElnbm9yZSBicm93c2VycyB3aGVyZSBhdWRpb1Nlc3Npb24udHlwZSBpcyByZWFkLW9ubHkgb3IgdW5zdXBwb3J0ZWRcbiAgfVxufVxuXG4vKipcbiAqIExpZ2h0d2VpZ2h0IFdlYiBBdWRpbyBzeW50aGVzaXplciBmb3IgUGl0Y2ggV2luZy5cbiAqIC0gQXZvaWRzIGdsb2JhbCBwb2ludGVyZG93biBBdWRpb0NvbnRleHQgY3JlYXRpb24gc28gaU9TIFNhZmFyaSBkb2VzIG5vdCBsb2NrXG4gKiAgIEF1ZGlvU2Vzc2lvbiBpbnRvIGEgcGxheWJhY2stb25seSBjYXRlZ29yeSBiZWZvcmUgZ2V0VXNlck1lZGlhKCkuXG4gKiAtIFN5bnRoZXNpemVzIHB1cmUsIHdhcm0gV2ViIEF1ZGlvIHJlZmVyZW5jZSBwaXRjaGVzIG9uIHRoZSBleGFjdCBmcmVxdWVuY3kgb2YgdGhlIHNlbGVjdGVkIG9jdGF2ZSByb290LlxuICogLSBTeW50aGVzaXplcyBjcmlzcCBVSSB0YXAgYW5kIEdhbWUgT3ZlciBzb3VuZCBlZmZlY3RzLlxuICogLSBQZXIgc3BlYzogbm8gYXVkaW8gZmxvdXJpc2ggb24gcGlwZSBjbGVhciBhbmQgbm8gYmFja2dyb3VuZCBtdXNpYy5cbiAqL1xuZXhwb3J0IGNsYXNzIFNvdW5kTWFuYWdlciB7XG4gIHByaXZhdGUgY3R4OiBBdWRpb0NvbnRleHQgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBzZnhHYWluOiBHYWluTm9kZSB8IG51bGwgPSBudWxsO1xuXG4gIGNvbnN0cnVjdG9yKCkge1xuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcbiAgfVxuXG4gIHByaXZhdGUgZW5zdXJlQ29udGV4dCgpOiBBdWRpb0NvbnRleHQgfCBudWxsIHtcbiAgICBpZiAodGhpcy5jdHggJiYgdGhpcy5jdHguc3RhdGUgIT09ICdjbG9zZWQnKSB7XG4gICAgICByZXR1cm4gdGhpcy5jdHg7XG4gICAgfVxuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcbiAgICBjb25zdCBBdWRpb0N0eCA9XG4gICAgICBnbG9iYWxUaGlzLkF1ZGlvQ29udGV4dCA/P1xuICAgICAgKGdsb2JhbFRoaXMgYXMgdW5rbm93biBhcyB7IHdlYmtpdEF1ZGlvQ29udGV4dD86IHR5cGVvZiBBdWRpb0NvbnRleHQgfSkud2Via2l0QXVkaW9Db250ZXh0O1xuICAgIGlmICghQXVkaW9DdHgpIHJldHVybiBudWxsO1xuICAgIHRyeSB7XG4gICAgICBjb25zdCBjdHggPSBuZXcgQXVkaW9DdHgoKTtcbiAgICAgIGNvbnN0IGdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgZ2Fpbi5nYWluLnZhbHVlID0gMC43MjtcbiAgICAgIGdhaW4uY29ubmVjdChjdHguZGVzdGluYXRpb24pO1xuICAgICAgdGhpcy5jdHggPSBjdHg7XG4gICAgICB0aGlzLnNmeEdhaW4gPSBnYWluO1xuICAgICAgcmV0dXJuIGN0eDtcbiAgICB9IGNhdGNoIHtcbiAgICAgIHRoaXMuY3R4ID0gbnVsbDtcbiAgICAgIHRoaXMuc2Z4R2FpbiA9IG51bGw7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgdW5sb2NrKCk6IEF1ZGlvQ29udGV4dCB8IG51bGwge1xuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcbiAgICBjb25zdCBjdHggPSB0aGlzLmVuc3VyZUNvbnRleHQoKTtcbiAgICBpZiAoY3R4ICYmIGN0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgIHZvaWQgY3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG4gICAgcmV0dXJuIGN0eDtcbiAgfVxuXG4gIHB1YmxpYyBnZXRDb250ZXh0KCk6IEF1ZGlvQ29udGV4dCB8IG51bGwge1xuICAgIHJldHVybiB0aGlzLmN0eCAmJiB0aGlzLmN0eC5zdGF0ZSAhPT0gJ2Nsb3NlZCcgPyB0aGlzLmN0eCA6IG51bGw7XG4gIH1cblxuICBwdWJsaWMgc3VzcGVuZCgpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5jdHggJiYgdGhpcy5jdHguc3RhdGUgPT09ICdydW5uaW5nJykge1xuICAgICAgdm9pZCB0aGlzLmN0eC5zdXNwZW5kKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cbiAgfVxuXG4gIHB1YmxpYyBhc3luYyByZXNldENvbnRleHQoKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgY29uc3Qgb2xkQ3R4ID0gdGhpcy5jdHg7XG4gICAgdGhpcy5jdHggPSBudWxsO1xuICAgIHRoaXMuc2Z4R2FpbiA9IG51bGw7XG4gICAgaWYgKG9sZEN0eCAmJiBvbGRDdHguc3RhdGUgIT09ICdjbG9zZWQnKSB7XG4gICAgICBhd2FpdCBvbGRDdHguY2xvc2UoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgfVxuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcbiAgfVxuXG4gIC8qKlxuICAgKiBQbGF5cyBhIGNsZWFyLCB3YXJtIHJlZmVyZW5jZSBwaXRjaCB0b25lIGF0IHRoZSBleGFjdCBNSURJIG5vdGUgZnJlcXVlbmN5LlxuICAgKiBVc2VkIG9uIGVhY2ggYmVhdCBvZiB0aGUgMy0yLTEgY291bnRkb3duIGFuZCB3aGVuIHByZXZpZXdpbmcgYW4gb2N0YXZlLlxuICAgKi9cbiAgcHVibGljIHBsYXlSZWZlcmVuY2VQaXRjaChtaWRpOiBudW1iZXIsIGR1cmF0aW9uU2VjID0gMC40OCwgdm9sdW1lID0gMC40Mik6IHZvaWQge1xuICAgIGNvbnN0IGN0eCA9IHRoaXMuZ2V0Q29udGV4dCgpO1xuICAgIGNvbnN0IGRlc3QgPSB0aGlzLnNmeEdhaW47XG4gICAgaWYgKCFjdHggfHwgIWRlc3QpIHJldHVybjtcbiAgICBpZiAoY3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdm9pZCBjdHgucmVzdW1lKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cblxuICAgIGNvbnN0IG5vdyA9IGN0eC5jdXJyZW50VGltZTtcbiAgICBjb25zdCBmcmVxID0gbWlkaVRvRnJlcShtaWRpKTtcblxuICAgIC8vIE1hc3RlciBlbnZlbG9wZSBnYWluXG4gICAgY29uc3QgZW52ID0gY3R4LmNyZWF0ZUdhaW4oKTtcbiAgICBlbnYuZ2Fpbi5zZXRWYWx1ZUF0VGltZSgwLjAwMDEsIG5vdyk7XG4gICAgZW52LmdhaW4ubGluZWFyUmFtcFRvVmFsdWVBdFRpbWUodm9sdW1lLCBub3cgKyAwLjAyKTtcbiAgICBlbnYuZ2Fpbi5leHBvbmVudGlhbFJhbXBUb1ZhbHVlQXRUaW1lKHZvbHVtZSAqIDAuNjUsIG5vdyArIGR1cmF0aW9uU2VjICogMC42NSk7XG4gICAgZW52LmdhaW4uZXhwb25lbnRpYWxSYW1wVG9WYWx1ZUF0VGltZSgwLjAwMDEsIG5vdyArIGR1cmF0aW9uU2VjKTtcbiAgICBlbnYuY29ubmVjdChkZXN0KTtcblxuICAgIC8vIFB1cmUgZnVuZGFtZW50YWwgc2luZSAobWFpbiB2b2NhbCBwaXRjaCByZWZlcmVuY2UpXG4gICAgY29uc3Qgb3NjMSA9IGN0eC5jcmVhdGVPc2NpbGxhdG9yKCk7XG4gICAgb3NjMS50eXBlID0gJ3NpbmUnO1xuICAgIG9zYzEuZnJlcXVlbmN5LnNldFZhbHVlQXRUaW1lKGZyZXEsIG5vdyk7XG4gICAgY29uc3QgZzEgPSBjdHguY3JlYXRlR2FpbigpO1xuICAgIGcxLmdhaW4udmFsdWUgPSAwLjc4O1xuICAgIG9zYzEuY29ubmVjdChnMSkuY29ubmVjdChlbnYpO1xuXG4gICAgLy8gR2VudGxlIHdhcm0gdHJpYW5nbGUgb3ZlcnRvbmUgZm9yIHBob25lIHNwZWFrZXIgYXVkaWJpbGl0eSAoZXNwZWNpYWxseSBvbiBDMylcbiAgICBjb25zdCBvc2MyID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICBvc2MyLnR5cGUgPSAndHJpYW5nbGUnO1xuICAgIG9zYzIuZnJlcXVlbmN5LnNldFZhbHVlQXRUaW1lKGZyZXEsIG5vdyk7XG4gICAgY29uc3QgZzIgPSBjdHguY3JlYXRlR2FpbigpO1xuICAgIGcyLmdhaW4udmFsdWUgPSAwLjE2O1xuICAgIG9zYzIuY29ubmVjdChnMikuY29ubmVjdChlbnYpO1xuXG4gICAgLy8gU29mdCAybmQgaGFybW9uaWMgc2hpbW1lciB0aGF0IGZhZGVzIHF1aWNrbHlcbiAgICBjb25zdCBvc2MzID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICBvc2MzLnR5cGUgPSAnc2luZSc7XG4gICAgb3NjMy5mcmVxdWVuY3kuc2V0VmFsdWVBdFRpbWUoZnJlcSAqIDIsIG5vdyk7XG4gICAgY29uc3QgZzMgPSBjdHguY3JlYXRlR2FpbigpO1xuICAgIGczLmdhaW4uc2V0VmFsdWVBdFRpbWUoMC4xMiwgbm93KTtcbiAgICBnMy5nYWluLmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUoMC4wMDEsIG5vdyArIGR1cmF0aW9uU2VjICogMC40NSk7XG4gICAgb3NjMy5jb25uZWN0KGczKS5jb25uZWN0KGVudik7XG5cbiAgICBvc2MxLnN0YXJ0KG5vdyk7XG4gICAgb3NjMi5zdGFydChub3cpO1xuICAgIG9zYzMuc3RhcnQobm93KTtcbiAgICBvc2MxLnN0b3Aobm93ICsgZHVyYXRpb25TZWMgKyAwLjAzKTtcbiAgICBvc2MyLnN0b3Aobm93ICsgZHVyYXRpb25TZWMgKyAwLjAzKTtcbiAgICBvc2MzLnN0b3Aobm93ICsgZHVyYXRpb25TZWMgKyAwLjAzKTtcbiAgfVxuXG4gIC8qKlxuICAgKiBTb2Z0IHRhcCBjbGljayBmb3IgVUkgaW50ZXJhY3Rpb25zLlxuICAgKi9cbiAgcHVibGljIHBsYXlVaVRhcCgpOiB2b2lkIHtcbiAgICBjb25zdCBjdHggPSB0aGlzLmdldENvbnRleHQoKTtcbiAgICBjb25zdCBkZXN0ID0gdGhpcy5zZnhHYWluO1xuICAgIGlmICghY3R4IHx8ICFkZXN0KSByZXR1cm47XG4gICAgaWYgKGN0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgIHZvaWQgY3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG5cbiAgICBjb25zdCBub3cgPSBjdHguY3VycmVudFRpbWU7XG4gICAgY29uc3Qgb3NjID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICBjb25zdCBnYWluID0gY3R4LmNyZWF0ZUdhaW4oKTtcbiAgICBvc2MudHlwZSA9ICdzaW5lJztcbiAgICBvc2MuZnJlcXVlbmN5LnNldFZhbHVlQXRUaW1lKDY0MCwgbm93KTtcbiAgICBvc2MuZnJlcXVlbmN5LmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUoNDIwLCBub3cgKyAwLjA1NSk7XG5cbiAgICBnYWluLmdhaW4uc2V0VmFsdWVBdFRpbWUoMC4xNCwgbm93KTtcbiAgICBnYWluLmdhaW4uZXhwb25lbnRpYWxSYW1wVG9WYWx1ZUF0VGltZSgwLjAwMDEsIG5vdyArIDAuMDYpO1xuXG4gICAgb3NjLmNvbm5lY3QoZ2FpbikuY29ubmVjdChkZXN0KTtcbiAgICBvc2Muc3RhcnQobm93KTtcbiAgICBvc2Muc3RvcChub3cgKyAwLjA3KTtcbiAgfVxuXG4gIC8qKlxuICAgKiBEaXN0aW5jdCBidXQgZ2VudGxlIGdhbWUgb3ZlciBib25rICsgZGVzY2VuZGluZyB0b25lLlxuICAgKi9cbiAgcHVibGljIHBsYXlHYW1lT3ZlcigpOiB2b2lkIHtcbiAgICBjb25zdCBjdHggPSB0aGlzLmdldENvbnRleHQoKTtcbiAgICBjb25zdCBkZXN0ID0gdGhpcy5zZnhHYWluO1xuICAgIGlmICghY3R4IHx8ICFkZXN0KSByZXR1cm47XG4gICAgaWYgKGN0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgIHZvaWQgY3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG5cbiAgICBjb25zdCBub3cgPSBjdHguY3VycmVudFRpbWU7XG5cbiAgICAvLyBTb2Z0IGltcGFjdCB0aHVkXG4gICAgY29uc3QgdGh1ZCA9IGN0eC5jcmVhdGVPc2NpbGxhdG9yKCk7XG4gICAgY29uc3QgdGh1ZEdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgIHRodWQudHlwZSA9ICd0cmlhbmdsZSc7XG4gICAgdGh1ZC5mcmVxdWVuY3kuc2V0VmFsdWVBdFRpbWUoMTcwLCBub3cpO1xuICAgIHRodWQuZnJlcXVlbmN5LmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUoNjgsIG5vdyArIDAuMTQpO1xuICAgIHRodWRHYWluLmdhaW4uc2V0VmFsdWVBdFRpbWUoMC4zMiwgbm93KTtcbiAgICB0aHVkR2Fpbi5nYWluLmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUoMC4wMDAxLCBub3cgKyAwLjE2KTtcbiAgICB0aHVkLmNvbm5lY3QodGh1ZEdhaW4pLmNvbm5lY3QoZGVzdCk7XG4gICAgdGh1ZC5zdGFydChub3cpO1xuICAgIHRodWQuc3RvcChub3cgKyAwLjE4KTtcblxuICAgIC8vIEdlbnRsZSBkZXNjZW5kaW5nIHR3by1ub3RlIHNpZ2hcbiAgICBjb25zdCBub3RlcyA9IFszMzAsIDI0N107XG4gICAgbm90ZXMuZm9yRWFjaCgoZnJlcSwgaWR4KSA9PiB7XG4gICAgICBjb25zdCBzdGFydCA9IG5vdyArIDAuMDYgKyBpZHggKiAwLjE0O1xuICAgICAgY29uc3Qgb3NjID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICAgIGNvbnN0IGdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgb3NjLnR5cGUgPSAnc2luZSc7XG4gICAgICBvc2MuZnJlcXVlbmN5LnNldFZhbHVlQXRUaW1lKGZyZXEsIHN0YXJ0KTtcbiAgICAgIG9zYy5mcmVxdWVuY3kuZXhwb25lbnRpYWxSYW1wVG9WYWx1ZUF0VGltZShmcmVxICogMC45NCwgc3RhcnQgKyAwLjIyKTtcbiAgICAgIGdhaW4uZ2Fpbi5zZXRWYWx1ZUF0VGltZSgwLjAwMDEsIHN0YXJ0KTtcbiAgICAgIGdhaW4uZ2Fpbi5saW5lYXJSYW1wVG9WYWx1ZUF0VGltZSgwLjIyLCBzdGFydCArIDAuMDIpO1xuICAgICAgZ2Fpbi5nYWluLmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUoMC4wMDAxLCBzdGFydCArIDAuMjQpO1xuICAgICAgb3NjLmNvbm5lY3QoZ2FpbikuY29ubmVjdChkZXN0KTtcbiAgICAgIG9zYy5zdGFydChzdGFydCk7XG4gICAgICBvc2Muc3RvcChzdGFydCArIDAuMjYpO1xuICAgIH0pO1xuICB9XG5cbiAgcHVibGljIGRpc3Bvc2UoKTogdm9pZCB7XG4gICAgY29uc3Qgb2xkQ3R4ID0gdGhpcy5jdHg7XG4gICAgdGhpcy5jdHggPSBudWxsO1xuICAgIHRoaXMuc2Z4R2FpbiA9IG51bGw7XG4gICAgaWYgKG9sZEN0eCAmJiBvbGRDdHguc3RhdGUgIT09ICdjbG9zZWQnKSB7XG4gICAgICB2b2lkIG9sZEN0eC5jbG9zZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG4gIH1cbn1cbiIsICJpbXBvcnQgeyBlbnN1cmVQbGF5QW5kUmVjb3JkQXVkaW9TZXNzaW9uIH0gZnJvbSAnLi9zb3VuZCc7XG5pbXBvcnQgeyBmcmVxVG9NaWRpLCBtaWRpVG9GcmVxLCBNaWNCbG9ja1JlYXNvbiwgTWljU3RhdHVzLCBPY3RhdmVSYW5nZSwgUGl0Y2hSZWFkaW5nIH0gZnJvbSAnLi90eXBlcyc7XG5cbi8qKlxuICogUmVhbC10aW1lIFlJTiBhdXRvY29ycmVsYXRpb24gcGl0Y2ggZGV0ZWN0b3IgdXNpbmcgV2ViIEF1ZGlvIEFuYWx5c2VyTm9kZS5cbiAqIFR1bmVkIHNwZWNpZmljYWxseSBmb3IgaHVtYW4gc2luZ2luZyB2b2ljZSB3aXRoaW4gYSBzZWxlY3RhYmxlIDEtb2N0YXZlIHJhbmdlXG4gKiB3aXRoIGhhbGYtcGl0Y2ggKHNlbWl0b25lKSBhY2N1cmFjeSBhbmQgbG93IGxhdGVuY3kuXG4gKi9cbmV4cG9ydCBjbGFzcyBQaXRjaERldGVjdG9yIHtcbiAgcHJpdmF0ZSBhdWRpb0N0eDogQXVkaW9Db250ZXh0IHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgYW5hbHlzZXI6IEFuYWx5c2VyTm9kZSB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHN0cmVhbTogTWVkaWFTdHJlYW0gfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBzb3VyY2U6IE1lZGlhU3RyZWFtQXVkaW9Tb3VyY2VOb2RlIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgYnVmZmVyOiBGbG9hdDMyQXJyYXk8QXJyYXlCdWZmZXI+ID0gbmV3IEZsb2F0MzJBcnJheSgyMDQ4KTtcbiAgcHJpdmF0ZSBzdGF0dXM6IE1pY1N0YXR1cyA9ICdpZGxlJztcbiAgcHJpdmF0ZSBsYXN0RXJyb3IgPSAnJztcbiAgcHJpdmF0ZSBibG9ja1JlYXNvbjogTWljQmxvY2tSZWFzb24gPSAnbm9uZSc7XG4gIHByaXZhdGUgbGFzdFJtcyA9IDA7XG4gIHByaXZhdGUgcGVuZGluZ1JlcXVlc3Q6IFByb21pc2U8TWljU3RhdHVzPiB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHJlY2VudE1pZGlzOiBudW1iZXJbXSA9IFtdO1xuICBwcml2YXRlIGxhc3RSZWFkaW5nOiBQaXRjaFJlYWRpbmcgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsYXN0VmFsaWRUaW1lID0gMDtcblxuICBwdWJsaWMgZ2V0U3RhdHVzKCk6IE1pY1N0YXR1cyB7XG4gICAgcmV0dXJuIHRoaXMuc3RhdHVzO1xuICB9XG5cbiAgcHVibGljIGdldEVycm9yKCk6IHN0cmluZyB7XG4gICAgcmV0dXJuIHRoaXMubGFzdEVycm9yO1xuICB9XG5cbiAgcHVibGljIGdldEJsb2NrUmVhc29uKCk6IE1pY0Jsb2NrUmVhc29uIHtcbiAgICByZXR1cm4gdGhpcy5ibG9ja1JlYXNvbjtcbiAgfVxuXG4gIHB1YmxpYyBnZXRMZXZlbCgpOiBudW1iZXIge1xuICAgIGlmICh0aGlzLnN0YXR1cyAhPT0gJ2FjdGl2ZScpIHJldHVybiAwO1xuICAgIHJldHVybiBNYXRoLm1heCgwLCBNYXRoLm1pbigxLCB0aGlzLmxhc3RSbXMgKiAxMikpO1xuICB9XG5cbiAgcHVibGljIGlzQWN0aXZlKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLnN0YXR1cyA9PT0gJ2FjdGl2ZScgJiYgdGhpcy5hbmFseXNlciAhPT0gbnVsbDtcbiAgfVxuXG4gIHByaXZhdGUgZGV0ZWN0RW52aXJvbm1lbnRCbG9jaygpOiB7IHJlYXNvbjogTWljQmxvY2tSZWFzb247IGVycm9yOiBzdHJpbmcgfSB7XG4gICAgY29uc3QgaXNPcGFxdWVPcmlnaW4gPVxuICAgICAgdHlwZW9mIHdpbmRvdyAhPT0gJ3VuZGVmaW5lZCcgJiZcbiAgICAgICh3aW5kb3cub3JpZ2luID09PSAnbnVsbCcgfHwgd2luZG93LmxvY2F0aW9uPy5vcmlnaW4gPT09ICdudWxsJyk7XG4gICAgaWYgKGlzT3BhcXVlT3JpZ2luKSB7XG4gICAgICByZXR1cm4geyByZWFzb246ICdvcGFxdWVfb3JpZ2luJywgZXJyb3I6ICdJbnZhbGlkIHNlY3VyaXR5IG9yaWdpbiAoc2FuZGJveGVkIGZyYW1lKScgfTtcbiAgICB9XG5cbiAgICBpZiAodHlwZW9mIHdpbmRvdyAhPT0gJ3VuZGVmaW5lZCcgJiYgd2luZG93LmlzU2VjdXJlQ29udGV4dCA9PT0gZmFsc2UpIHtcbiAgICAgIHJldHVybiB7IHJlYXNvbjogJ2luc2VjdXJlX2NvbnRleHQnLCBlcnJvcjogJ0hUVFBTIHJlcXVpcmVkIGZvciBtaWMnIH07XG4gICAgfVxuXG4gICAgY29uc3QgcG9saWN5QmxvY2tlZCA9XG4gICAgICB0eXBlb2YgZG9jdW1lbnQgIT09ICd1bmRlZmluZWQnICYmXG4gICAgICAoZG9jdW1lbnQgYXMgdW5rbm93biBhcyB7IHBlcm1pc3Npb25zUG9saWN5PzogeyBhbGxvd3NGZWF0dXJlPzogKGY6IHN0cmluZykgPT4gYm9vbGVhbiB9IH0pXG4gICAgICAgIC5wZXJtaXNzaW9uc1BvbGljeT8uYWxsb3dzRmVhdHVyZT8uKCdtaWNyb3Bob25lJykgPT09IGZhbHNlO1xuICAgIGlmIChwb2xpY3lCbG9ja2VkKSB7XG4gICAgICByZXR1cm4geyByZWFzb246ICdwZXJtaXNzaW9uc19wb2xpY3knLCBlcnJvcjogJ0Jsb2NrZWQgYnkgZnJhbWUgcG9saWN5JyB9O1xuICAgIH1cblxuICAgIGlmIChcbiAgICAgIHR5cGVvZiBuYXZpZ2F0b3IgPT09ICd1bmRlZmluZWQnIHx8XG4gICAgICAhbmF2aWdhdG9yLm1lZGlhRGV2aWNlcyB8fFxuICAgICAgdHlwZW9mIG5hdmlnYXRvci5tZWRpYURldmljZXMuZ2V0VXNlck1lZGlhICE9PSAnZnVuY3Rpb24nXG4gICAgKSB7XG4gICAgICByZXR1cm4geyByZWFzb246ICd1bnN1cHBvcnRlZCcsIGVycm9yOiAnTWljcm9waG9uZSBub3Qgc3VwcG9ydGVkJyB9O1xuICAgIH1cblxuICAgIHJldHVybiB7IHJlYXNvbjogJ25vbmUnLCBlcnJvcjogJycgfTtcbiAgfVxuXG4gIHByaXZhdGUgY2xhc3NpZnlFcnJvcihlcnI6IHVua25vd24pOiB7XG4gICAgc3RhdHVzOiBNaWNTdGF0dXM7XG4gICAgcmVhc29uOiBNaWNCbG9ja1JlYXNvbjtcbiAgICBlcnJvcjogc3RyaW5nO1xuICAgIG5hbWU6IHN0cmluZztcbiAgICBtZXNzYWdlOiBzdHJpbmc7XG4gIH0ge1xuICAgIGNvbnN0IG5hbWUgPSBlcnIgaW5zdGFuY2VvZiBFcnJvciA/IGVyci5uYW1lIDogJyc7XG4gICAgY29uc3QgbWVzc2FnZSA9IGVyciBpbnN0YW5jZW9mIEVycm9yID8gZXJyLm1lc3NhZ2UgOiBTdHJpbmcoZXJyID8/ICcnKTtcbiAgICBjb25zdCBsb3dlck1zZyA9IG1lc3NhZ2UudG9Mb3dlckNhc2UoKTtcbiAgICBjb25zdCBlbnYgPSB0aGlzLmRldGVjdEVudmlyb25tZW50QmxvY2soKTtcblxuICAgIGNvbnN0IGlzQXVkaW9TZXNzaW9uRXJyID0gL2F1ZGlvXFxzKnNlc3Npb258Y2F0ZWdvcnkuKmNhcHR1cmUvaS50ZXN0KG1lc3NhZ2UpO1xuICAgIGlmIChpc0F1ZGlvU2Vzc2lvbkVycikge1xuICAgICAgcmV0dXJuIHtcbiAgICAgICAgc3RhdHVzOiAndW5hdmFpbGFibGUnLFxuICAgICAgICByZWFzb246ICdhdWRpb19zZXNzaW9uJyxcbiAgICAgICAgZXJyb3I6ICdCbG9ja2VkIGJ5IG1vYmlsZSBhdWRpbyBzZXNzaW9uJyxcbiAgICAgICAgbmFtZSxcbiAgICAgICAgbWVzc2FnZSxcbiAgICAgIH07XG4gICAgfVxuXG4gICAgY29uc3QgaXNTZWN1cml0eU9yaWdpbkVyciA9XG4gICAgICBuYW1lID09PSAnU2VjdXJpdHlFcnJvcicgfHxcbiAgICAgIGxvd2VyTXNnLmluY2x1ZGVzKCdpbnZhbGlkIHNlY3VyaXR5IG9yaWdpbicpIHx8XG4gICAgICBsb3dlck1zZy5pbmNsdWRlcygnc2VjdXJlIG9yaWdpbicpO1xuXG4gICAgaWYgKGlzU2VjdXJpdHlPcmlnaW5FcnIpIHtcbiAgICAgIGlmIChlbnYucmVhc29uID09PSAnaW5zZWN1cmVfY29udGV4dCcpIHtcbiAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICBzdGF0dXM6ICd1bmF2YWlsYWJsZScsXG4gICAgICAgICAgcmVhc29uOiAnaW5zZWN1cmVfY29udGV4dCcsXG4gICAgICAgICAgZXJyb3I6ICdIVFRQUyByZXF1aXJlZCBmb3IgbWljJyxcbiAgICAgICAgICBuYW1lLFxuICAgICAgICAgIG1lc3NhZ2UsXG4gICAgICAgIH07XG4gICAgICB9XG4gICAgICBpZiAoZW52LnJlYXNvbiA9PT0gJ3Blcm1pc3Npb25zX3BvbGljeScgfHwgbG93ZXJNc2cuaW5jbHVkZXMoJ3BvbGljeScpKSB7XG4gICAgICAgIHJldHVybiB7XG4gICAgICAgICAgc3RhdHVzOiAnZGVuaWVkJyxcbiAgICAgICAgICByZWFzb246ICdwZXJtaXNzaW9uc19wb2xpY3knLFxuICAgICAgICAgIGVycm9yOiAnQmxvY2tlZCBieSBmcmFtZSBwb2xpY3knLFxuICAgICAgICAgIG5hbWUsXG4gICAgICAgICAgbWVzc2FnZSxcbiAgICAgICAgfTtcbiAgICAgIH1cbiAgICAgIHJldHVybiB7XG4gICAgICAgIHN0YXR1czogJ3VuYXZhaWxhYmxlJyxcbiAgICAgICAgcmVhc29uOiAnb3BhcXVlX29yaWdpbicsXG4gICAgICAgIGVycm9yOiAnSW52YWxpZCBzZWN1cml0eSBvcmlnaW4gKHNhbmRib3hlZCBmcmFtZSknLFxuICAgICAgICBuYW1lLFxuICAgICAgICBtZXNzYWdlLFxuICAgICAgfTtcbiAgICB9XG5cbiAgICBpZiAobmFtZSA9PT0gJ05vdEFsbG93ZWRFcnJvcicgfHwgbmFtZSA9PT0gJ1Blcm1pc3Npb25EZW5pZWRFcnJvcicpIHtcbiAgICAgIGlmIChlbnYucmVhc29uID09PSAncGVybWlzc2lvbnNfcG9saWN5JyB8fCBsb3dlck1zZy5pbmNsdWRlcygncG9saWN5JykpIHtcbiAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICBzdGF0dXM6ICdkZW5pZWQnLFxuICAgICAgICAgIHJlYXNvbjogJ3Blcm1pc3Npb25zX3BvbGljeScsXG4gICAgICAgICAgZXJyb3I6ICdCbG9ja2VkIGJ5IGZyYW1lIHBvbGljeScsXG4gICAgICAgICAgbmFtZSxcbiAgICAgICAgICBtZXNzYWdlLFxuICAgICAgICB9O1xuICAgICAgfVxuICAgICAgaWYgKGVudi5yZWFzb24gPT09ICdvcGFxdWVfb3JpZ2luJykge1xuICAgICAgICByZXR1cm4ge1xuICAgICAgICAgIHN0YXR1czogJ3VuYXZhaWxhYmxlJyxcbiAgICAgICAgICByZWFzb246ICdvcGFxdWVfb3JpZ2luJyxcbiAgICAgICAgICBlcnJvcjogJ0ludmFsaWQgc2VjdXJpdHkgb3JpZ2luIChzYW5kYm94ZWQgZnJhbWUpJyxcbiAgICAgICAgICBuYW1lLFxuICAgICAgICAgIG1lc3NhZ2UsXG4gICAgICAgIH07XG4gICAgICB9XG4gICAgICByZXR1cm4ge1xuICAgICAgICBzdGF0dXM6ICdkZW5pZWQnLFxuICAgICAgICByZWFzb246ICdwZXJtaXNzaW9uX2RlbmllZCcsXG4gICAgICAgIGVycm9yOiAnUGVybWlzc2lvbiBibG9ja2VkJyxcbiAgICAgICAgbmFtZSxcbiAgICAgICAgbWVzc2FnZSxcbiAgICAgIH07XG4gICAgfVxuXG4gICAgaWYgKG5hbWUgPT09ICdOb3RGb3VuZEVycm9yJyB8fCBuYW1lID09PSAnRGV2aWNlc05vdEZvdW5kRXJyb3InKSB7XG4gICAgICByZXR1cm4ge1xuICAgICAgICBzdGF0dXM6ICd1bmF2YWlsYWJsZScsXG4gICAgICAgIHJlYXNvbjogJ25vdF9mb3VuZCcsXG4gICAgICAgIGVycm9yOiAnTm8gbWljcm9waG9uZSBmb3VuZCcsXG4gICAgICAgIG5hbWUsXG4gICAgICAgIG1lc3NhZ2UsXG4gICAgICB9O1xuICAgIH1cblxuICAgIGlmIChuYW1lID09PSAnTm90UmVhZGFibGVFcnJvcicgfHwgbmFtZSA9PT0gJ1RyYWNrU3RhcnRFcnJvcicpIHtcbiAgICAgIHJldHVybiB7XG4gICAgICAgIHN0YXR1czogJ2RlbmllZCcsXG4gICAgICAgIHJlYXNvbjogJ2J1c3knLFxuICAgICAgICBlcnJvcjogJ01pYyBidXN5IGluIGFub3RoZXIgYXBwJyxcbiAgICAgICAgbmFtZSxcbiAgICAgICAgbWVzc2FnZSxcbiAgICAgIH07XG4gICAgfVxuXG4gICAgcmV0dXJuIHtcbiAgICAgIHN0YXR1czogJ3VuYXZhaWxhYmxlJyxcbiAgICAgIHJlYXNvbjogZW52LnJlYXNvbiAhPT0gJ25vbmUnID8gZW52LnJlYXNvbiA6ICdvdGhlcicsXG4gICAgICBlcnJvcjogbWVzc2FnZSB8fCBlbnYuZXJyb3IgfHwgJ01pY3JvcGhvbmUgdW5hdmFpbGFibGUnLFxuICAgICAgbmFtZSxcbiAgICAgIG1lc3NhZ2UsXG4gICAgfTtcbiAgfVxuXG4gIHB1YmxpYyBjaGVja0F2YWlsYWJpbGl0eSgpOiBNaWNTdGF0dXMge1xuICAgIGNvbnN0IGVudiA9IHRoaXMuZGV0ZWN0RW52aXJvbm1lbnRCbG9jaygpO1xuICAgIGlmIChlbnYucmVhc29uICE9PSAnbm9uZScpIHtcbiAgICAgIHRoaXMuc3RhdHVzID0gZW52LnJlYXNvbiA9PT0gJ3Blcm1pc3Npb25zX3BvbGljeScgPyAnZGVuaWVkJyA6ICd1bmF2YWlsYWJsZSc7XG4gICAgICB0aGlzLmJsb2NrUmVhc29uID0gZW52LnJlYXNvbjtcbiAgICAgIHRoaXMubGFzdEVycm9yID0gZW52LmVycm9yO1xuICAgIH0gZWxzZSBpZiAodGhpcy5zdGF0dXMgPT09ICd1bmF2YWlsYWJsZScpIHtcbiAgICAgIHRoaXMuc3RhdHVzID0gJ2lkbGUnO1xuICAgICAgdGhpcy5ibG9ja1JlYXNvbiA9ICdub25lJztcbiAgICAgIHRoaXMubGFzdEVycm9yID0gJyc7XG4gICAgfVxuICAgIHJldHVybiB0aGlzLnN0YXR1cztcbiAgfVxuXG4gIHB1YmxpYyByZXN1bWVDb250ZXh0KCk6IHZvaWQge1xuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcbiAgICBpZiAodGhpcy5hdWRpb0N0eCAmJiB0aGlzLmF1ZGlvQ3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdm9pZCB0aGlzLmF1ZGlvQ3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgcmVxdWVzdE1pYyhcbiAgICBnZXRPckNyZWF0ZUNvbnRleHQ/OiAoKSA9PiBBdWRpb0NvbnRleHQgfCBudWxsLFxuICAgIG9uU3RhdHVzQ2hhbmdlPzogKCkgPT4gdm9pZCxcbiAgICBwcmVwYXJlRm9yQ2FwdHVyZT86ICgpID0+IHZvaWQsXG4gICAgcmVzZXRPdXRwdXRDb250ZXh0PzogKCkgPT4gUHJvbWlzZTx2b2lkPixcbiAgKTogUHJvbWlzZTxNaWNTdGF0dXM+IHtcbiAgICAvLyBSZXVzZSBsaXZlIHN0cmVhbSBpZiBhbHJlYWR5IGFjdGl2ZVxuICAgIGNvbnN0IGhhc0xpdmVUcmFjayA9XG4gICAgICB0aGlzLnN0cmVhbT8uZ2V0QXVkaW9UcmFja3MoKS5zb21lKCh0KSA9PiB0LnJlYWR5U3RhdGUgPT09ICdsaXZlJykgPz8gZmFsc2U7XG4gICAgaWYgKHRoaXMuc3RhdHVzID09PSAnYWN0aXZlJyAmJiBoYXNMaXZlVHJhY2sgJiYgdGhpcy5hbmFseXNlcikge1xuICAgICAgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpO1xuICAgICAgaWYgKHRoaXMuYXVkaW9DdHggJiYgdGhpcy5hdWRpb0N0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgICAgdm9pZCB0aGlzLmF1ZGlvQ3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICAgIH1cbiAgICAgIHJldHVybiBQcm9taXNlLnJlc29sdmUoJ2FjdGl2ZScpO1xuICAgIH1cblxuICAgIGlmIChcbiAgICAgIHR5cGVvZiBuYXZpZ2F0b3IgPT09ICd1bmRlZmluZWQnIHx8XG4gICAgICAhbmF2aWdhdG9yLm1lZGlhRGV2aWNlcyB8fFxuICAgICAgdHlwZW9mIG5hdmlnYXRvci5tZWRpYURldmljZXMuZ2V0VXNlck1lZGlhICE9PSAnZnVuY3Rpb24nXG4gICAgKSB7XG4gICAgICBjb25zdCBlbnYgPSB0aGlzLmRldGVjdEVudmlyb25tZW50QmxvY2soKTtcbiAgICAgIHRoaXMuc3RhdHVzID0gJ3VuYXZhaWxhYmxlJztcbiAgICAgIHRoaXMuYmxvY2tSZWFzb24gPSBlbnYucmVhc29uICE9PSAnbm9uZScgPyBlbnYucmVhc29uIDogJ3Vuc3VwcG9ydGVkJztcbiAgICAgIHRoaXMubGFzdEVycm9yID0gZW52LmVycm9yIHx8ICdNaWNyb3Bob25lIG5vdCBzdXBwb3J0ZWQnO1xuICAgICAgY29uc29sZS53YXJuKCdbUGl0Y2hXaW5nXSBNaWNyb3Bob25lIEFQSSB1bmF2YWlsYWJsZTonLCB0aGlzLmxhc3RFcnJvcik7XG4gICAgICBvblN0YXR1c0NoYW5nZT8uKCk7XG4gICAgICByZXR1cm4gUHJvbWlzZS5yZXNvbHZlKHRoaXMuc3RhdHVzKTtcbiAgICB9XG5cbiAgICAvLyBPbiBpT1MgU2FmYXJpL1dlYktpdCwgc3dpdGNoIEF1ZGlvU2Vzc2lvbiB0byBwbGF5LWFuZC1yZWNvcmQgQkVGT1JFIGdldFVzZXJNZWRpYVxuICAgIC8vIGFuZCBzdXNwZW5kIGFueSBleGlzdGluZyBvdXRwdXQgQXVkaW9Db250ZXh0IHN5bmNocm9ub3VzbHkgd2l0aG91dCBicmVha2luZyBnZXN0dXJlIGFjdGl2YXRpb24uXG4gICAgcHJlcGFyZUZvckNhcHR1cmU/LigpO1xuICAgIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcblxuICAgIC8vIEludm9rZSBnZXRVc2VyTWVkaWEoeyBhdWRpbzogdHJ1ZSB9KSBkaXJlY3RseSBhbmQgc3luY2hyb25vdXNseSBpbnNpZGUgdGhlIHVzZXIgZ2VzdHVyZSBoYW5kbGVyXG4gICAgbGV0IGd1bVByb21pc2U6IFByb21pc2U8TWVkaWFTdHJlYW0+O1xuICAgIHRyeSB7XG4gICAgICBndW1Qcm9taXNlID0gbmF2aWdhdG9yLm1lZGlhRGV2aWNlcy5nZXRVc2VyTWVkaWEoeyBhdWRpbzogdHJ1ZSB9KTtcbiAgICB9IGNhdGNoIChzeW5jRXJyKSB7XG4gICAgICBjb25zdCBjbGFzc2lmaWVkID0gdGhpcy5jbGFzc2lmeUVycm9yKHN5bmNFcnIpO1xuICAgICAgdGhpcy5zdGF0dXMgPSBjbGFzc2lmaWVkLnN0YXR1cztcbiAgICAgIHRoaXMuYmxvY2tSZWFzb24gPSBjbGFzc2lmaWVkLnJlYXNvbjtcbiAgICAgIHRoaXMubGFzdEVycm9yID0gY2xhc3NpZmllZC5lcnJvcjtcbiAgICAgIHRoaXMubGFzdFJtcyA9IDA7XG4gICAgICBjb25zb2xlLndhcm4oJ1tQaXRjaFdpbmddIGdldFVzZXJNZWRpYSBmYWlsZWQ6JywgY2xhc3NpZmllZC5uYW1lIHx8ICdFcnJvcicsIGNsYXNzaWZpZWQubWVzc2FnZSk7XG4gICAgICBvblN0YXR1c0NoYW5nZT8uKCk7XG4gICAgICByZXR1cm4gUHJvbWlzZS5yZXNvbHZlKHRoaXMuc3RhdHVzKTtcbiAgICB9XG5cbiAgICB0aGlzLnN0YXR1cyA9ICdyZXF1ZXN0aW5nJztcbiAgICB0aGlzLmJsb2NrUmVhc29uID0gJ25vbmUnO1xuICAgIHRoaXMubGFzdEVycm9yID0gJyc7XG4gICAgb25TdGF0dXNDaGFuZ2U/LigpO1xuXG4gICAgY29uc3QgcmVxdWVzdFByb21pc2UgPSAoYXN5bmMgKCk6IFByb21pc2U8TWljU3RhdHVzPiA9PiB7XG4gICAgICB0cnkge1xuICAgICAgICBsZXQgc3RyZWFtOiBNZWRpYVN0cmVhbTtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICBzdHJlYW0gPSBhd2FpdCBndW1Qcm9taXNlO1xuICAgICAgICB9IGNhdGNoIChmaXJzdEVycikge1xuICAgICAgICAgIGNvbnN0IGZpcnN0TXNnID0gZmlyc3RFcnIgaW5zdGFuY2VvZiBFcnJvciA/IGZpcnN0RXJyLm1lc3NhZ2UgOiBTdHJpbmcoZmlyc3RFcnIgPz8gJycpO1xuICAgICAgICAgIGNvbnN0IGlzQXVkaW9TZXNzaW9uRXJyID0gL2F1ZGlvXFxzKnNlc3Npb258Y2F0ZWdvcnkvaS50ZXN0KGZpcnN0TXNnKTtcbiAgICAgICAgICBpZiAoIWlzQXVkaW9TZXNzaW9uRXJyKSB7XG4gICAgICAgICAgICB0aHJvdyBmaXJzdEVycjtcbiAgICAgICAgICB9XG4gICAgICAgICAgLy8gQ2xvc2UgYW55IGV4aXN0aW5nIG91dHB1dCBBdWRpb0NvbnRleHQgYW5kIGxldCBXZWJLaXQgYXV0by1uZWdvdGlhdGUgQXVkaW9TZXNzaW9uIG9uIHJldHJ5XG4gICAgICAgICAgaWYgKHRoaXMuYXVkaW9DdHggJiYgdGhpcy5hdWRpb0N0eC5zdGF0ZSAhPT0gJ2Nsb3NlZCcpIHtcbiAgICAgICAgICAgIGF3YWl0IHRoaXMuYXVkaW9DdHguY2xvc2UoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgICAgICAgICB0aGlzLmF1ZGlvQ3R4ID0gbnVsbDtcbiAgICAgICAgICB9XG4gICAgICAgICAgYXdhaXQgcmVzZXRPdXRwdXRDb250ZXh0Py4oKTtcbiAgICAgICAgICBpZiAodHlwZW9mIG5hdmlnYXRvciAhPT0gJ3VuZGVmaW5lZCcgJiYgJ2F1ZGlvU2Vzc2lvbicgaW4gbmF2aWdhdG9yKSB7XG4gICAgICAgICAgICBjb25zdCBuYXYgPSBuYXZpZ2F0b3IgYXMgTmF2aWdhdG9yICYgeyBhdWRpb1Nlc3Npb24/OiB7IHR5cGU6IHN0cmluZyB9IH07XG4gICAgICAgICAgICBpZiAobmF2LmF1ZGlvU2Vzc2lvbikge1xuICAgICAgICAgICAgICB0cnkge1xuICAgICAgICAgICAgICAgIG5hdi5hdWRpb1Nlc3Npb24udHlwZSA9ICdhdXRvJztcbiAgICAgICAgICAgICAgfSBjYXRjaCB7fVxuICAgICAgICAgICAgfVxuICAgICAgICAgIH1cbiAgICAgICAgICBzdHJlYW0gPSBhd2FpdCBuYXZpZ2F0b3IubWVkaWFEZXZpY2VzLmdldFVzZXJNZWRpYSh7IGF1ZGlvOiB0cnVlIH0pO1xuICAgICAgICB9XG5cbiAgICAgICAgZW5zdXJlUGxheUFuZFJlY29yZEF1ZGlvU2Vzc2lvbigpO1xuICAgICAgICBjb25zdCBDdHggPVxuICAgICAgICAgIHdpbmRvdy5BdWRpb0NvbnRleHQgfHxcbiAgICAgICAgICAod2luZG93IGFzIHVua25vd24gYXMgeyB3ZWJraXRBdWRpb0NvbnRleHQ/OiB0eXBlb2YgQXVkaW9Db250ZXh0IH0pLndlYmtpdEF1ZGlvQ29udGV4dDtcbiAgICAgICAgY29uc3QgYWN0aXZlQ3R4ID0gZ2V0T3JDcmVhdGVDb250ZXh0Py4oKSA/PyB0aGlzLmF1ZGlvQ3R4ID8/IChDdHggPyBuZXcgQ3R4KCkgOiBudWxsKTtcbiAgICAgICAgaWYgKCFhY3RpdmVDdHgpIHtcbiAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ0F1ZGlvQ29udGV4dCB1bmF2YWlsYWJsZScpO1xuICAgICAgICB9XG4gICAgICAgIGlmIChhY3RpdmVDdHguc3RhdGUgPT09ICdzdXNwZW5kZWQnKSB7XG4gICAgICAgICAgYXdhaXQgYWN0aXZlQ3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICAgICAgfVxuXG4gICAgICAgIC8vIENsZWFuIHVwIGFueSBwcmV2aW91cyBzdHJlYW0gYmVmb3JlIHdpcmluZyB0aGUgbmV3IG9uZVxuICAgICAgICBpZiAodGhpcy5zb3VyY2UpIHtcbiAgICAgICAgICB0cnkge1xuICAgICAgICAgICAgdGhpcy5zb3VyY2UuZGlzY29ubmVjdCgpO1xuICAgICAgICAgIH0gY2F0Y2gge31cbiAgICAgICAgfVxuICAgICAgICBpZiAodGhpcy5zdHJlYW0pIHtcbiAgICAgICAgICBmb3IgKGNvbnN0IHRyYWNrIG9mIHRoaXMuc3RyZWFtLmdldFRyYWNrcygpKSB7XG4gICAgICAgICAgICB0cmFjay5zdG9wKCk7XG4gICAgICAgICAgfVxuICAgICAgICB9XG5cbiAgICAgICAgY29uc3QgYW5hbHlzZXIgPSBhY3RpdmVDdHguY3JlYXRlQW5hbHlzZXIoKTtcbiAgICAgICAgYW5hbHlzZXIuZmZ0U2l6ZSA9IDIwNDg7XG4gICAgICAgIGFuYWx5c2VyLnNtb290aGluZ1RpbWVDb25zdGFudCA9IDA7XG5cbiAgICAgICAgY29uc3Qgc291cmNlID0gYWN0aXZlQ3R4LmNyZWF0ZU1lZGlhU3RyZWFtU291cmNlKHN0cmVhbSk7XG4gICAgICAgIHNvdXJjZS5jb25uZWN0KGFuYWx5c2VyKTtcblxuICAgICAgICBmb3IgKGNvbnN0IHRyYWNrIG9mIHN0cmVhbS5nZXRBdWRpb1RyYWNrcygpKSB7XG4gICAgICAgICAgdHJhY2suYWRkRXZlbnRMaXN0ZW5lcignZW5kZWQnLCAoKSA9PiB7XG4gICAgICAgICAgICBpZiAodGhpcy5zdHJlYW0gPT09IHN0cmVhbSkge1xuICAgICAgICAgICAgICB0aGlzLnN0YXR1cyA9ICdpZGxlJztcbiAgICAgICAgICAgICAgdGhpcy5ibG9ja1JlYXNvbiA9ICdub25lJztcbiAgICAgICAgICAgICAgdGhpcy5sYXN0RXJyb3IgPSAnTWljcm9waG9uZSBkaXNjb25uZWN0ZWQnO1xuICAgICAgICAgICAgICB0aGlzLmxhc3RSbXMgPSAwO1xuICAgICAgICAgICAgICBvblN0YXR1c0NoYW5nZT8uKCk7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfSk7XG4gICAgICAgIH1cblxuICAgICAgICB0aGlzLmF1ZGlvQ3R4ID0gYWN0aXZlQ3R4O1xuICAgICAgICB0aGlzLmFuYWx5c2VyID0gYW5hbHlzZXI7XG4gICAgICAgIHRoaXMuc3RyZWFtID0gc3RyZWFtO1xuICAgICAgICB0aGlzLnNvdXJjZSA9IHNvdXJjZTtcbiAgICAgICAgdGhpcy5idWZmZXIgPSBuZXcgRmxvYXQzMkFycmF5KGFuYWx5c2VyLmZmdFNpemUpO1xuICAgICAgICB0aGlzLnJlY2VudE1pZGlzID0gW107XG4gICAgICAgIHRoaXMubGFzdFJtcyA9IDA7XG4gICAgICAgIHRoaXMubGFzdEVycm9yID0gJyc7XG4gICAgICAgIHRoaXMuYmxvY2tSZWFzb24gPSAnbm9uZSc7XG4gICAgICAgIHRoaXMuc3RhdHVzID0gJ2FjdGl2ZSc7XG4gICAgICAgIG9uU3RhdHVzQ2hhbmdlPy4oKTtcbiAgICAgICAgcmV0dXJuIHRoaXMuc3RhdHVzO1xuICAgICAgfSBjYXRjaCAoZXJyKSB7XG4gICAgICAgIGNvbnN0IGNsYXNzaWZpZWQgPSB0aGlzLmNsYXNzaWZ5RXJyb3IoZXJyKTtcbiAgICAgICAgbGV0IGluSWZyYW1lID0gZmFsc2U7XG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgaW5JZnJhbWUgPSB0eXBlb2Ygd2luZG93ICE9PSAndW5kZWZpbmVkJyAmJiB3aW5kb3cuc2VsZiAhPT0gd2luZG93LnRvcDtcbiAgICAgICAgfSBjYXRjaCB7XG4gICAgICAgICAgaW5JZnJhbWUgPSB0cnVlO1xuICAgICAgICB9XG4gICAgICAgIGNvbnNvbGUud2FybignW1BpdGNoV2luZ10gZ2V0VXNlck1lZGlhIGZhaWxlZDonLCBjbGFzc2lmaWVkLm5hbWUgfHwgJ0Vycm9yJywgY2xhc3NpZmllZC5tZXNzYWdlLCB7XG4gICAgICAgICAgb3JpZ2luOiB0eXBlb2Ygd2luZG93ICE9PSAndW5kZWZpbmVkJyA/IHdpbmRvdy5vcmlnaW4gOiAndW5rbm93bicsXG4gICAgICAgICAgaXNTZWN1cmVDb250ZXh0OiB0eXBlb2Ygd2luZG93ICE9PSAndW5kZWZpbmVkJyA/IHdpbmRvdy5pc1NlY3VyZUNvbnRleHQgOiBmYWxzZSxcbiAgICAgICAgICBpbklmcmFtZSxcbiAgICAgICAgICBibG9ja1JlYXNvbjogY2xhc3NpZmllZC5yZWFzb24sXG4gICAgICAgIH0pO1xuXG4gICAgICAgIHRoaXMuc3RhdHVzID0gY2xhc3NpZmllZC5zdGF0dXM7XG4gICAgICAgIHRoaXMuYmxvY2tSZWFzb24gPSBjbGFzc2lmaWVkLnJlYXNvbjtcbiAgICAgICAgdGhpcy5sYXN0RXJyb3IgPSBjbGFzc2lmaWVkLmVycm9yO1xuICAgICAgICB0aGlzLmxhc3RSbXMgPSAwO1xuICAgICAgICBvblN0YXR1c0NoYW5nZT8uKCk7XG4gICAgICAgIHJldHVybiB0aGlzLnN0YXR1cztcbiAgICAgIH0gZmluYWxseSB7XG4gICAgICAgIHRoaXMucGVuZGluZ1JlcXVlc3QgPSBudWxsO1xuICAgICAgfVxuICAgIH0pKCk7XG5cbiAgICB0aGlzLnBlbmRpbmdSZXF1ZXN0ID0gcmVxdWVzdFByb21pc2U7XG4gICAgcmV0dXJuIHJlcXVlc3RQcm9taXNlO1xuICB9XG5cbiAgcHVibGljIGRldGVjdChvY3RhdmU6IE9jdGF2ZVJhbmdlLCBub3dTZWM6IG51bWJlcik6IFBpdGNoUmVhZGluZyB8IG51bGwge1xuICAgIGlmICh0aGlzLnN0YXR1cyAhPT0gJ2FjdGl2ZScgfHwgIXRoaXMuYW5hbHlzZXIgfHwgIXRoaXMuYXVkaW9DdHgpIHtcbiAgICAgIHRoaXMubGFzdFJtcyA9IDA7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5hdWRpb0N0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgIHRoaXMubGFzdFJtcyA9IDA7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG5cbiAgICB0aGlzLmFuYWx5c2VyLmdldEZsb2F0VGltZURvbWFpbkRhdGEodGhpcy5idWZmZXIpO1xuXG4gICAgLy8gMS4gQ29tcHV0ZSBSTVMgZW5lcmd5IGdhdGVcbiAgICBsZXQgc3VtU3EgPSAwO1xuICAgIGNvbnN0IGxlbiA9IHRoaXMuYnVmZmVyLmxlbmd0aDtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IGxlbjsgaSsrKSB7XG4gICAgICBjb25zdCBzID0gdGhpcy5idWZmZXJbaV07XG4gICAgICBzdW1TcSArPSBzICogcztcbiAgICB9XG4gICAgY29uc3Qgcm1zID0gTWF0aC5zcXJ0KHN1bVNxIC8gbGVuKTtcbiAgICB0aGlzLmxhc3RSbXMgPSBybXM7XG5cbiAgICBpZiAocm1zIDwgMC4wMDgpIHtcbiAgICAgIGlmIChub3dTZWMgLSB0aGlzLmxhc3RWYWxpZFRpbWUgPiAwLjE4KSB7XG4gICAgICAgIHRoaXMucmVjZW50TWlkaXMubGVuZ3RoID0gMDtcbiAgICAgICAgdGhpcy5sYXN0UmVhZGluZyA9IG51bGw7XG4gICAgICB9XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG5cbiAgICAvLyAyLiBGb2N1cyBsYWcgc2VhcmNoIHRvIFtyb290TWlkaSAtIDMsIHRvcE1pZGkgKyAzXSB0byBwcmV2ZW50IG9jdGF2ZSBmbGlwc1xuICAgIGNvbnN0IHNhbXBsZVJhdGUgPSB0aGlzLmF1ZGlvQ3R4LnNhbXBsZVJhdGU7XG4gICAgY29uc3QgbWluRnJlcSA9IG1pZGlUb0ZyZXEob2N0YXZlLnJvb3RNaWRpIC0gMyk7XG4gICAgY29uc3QgbWF4RnJlcSA9IG1pZGlUb0ZyZXEob2N0YXZlLnRvcE1pZGkgKyAzKTtcbiAgICBjb25zdCBtaW5UYXUgPSBNYXRoLm1heCgyLCBNYXRoLmZsb29yKHNhbXBsZVJhdGUgLyBtYXhGcmVxKSk7XG4gICAgY29uc3QgbWF4VGF1ID0gTWF0aC5taW4oTWF0aC5mbG9vcihsZW4gLyAyKSAtIDEsIE1hdGguY2VpbChzYW1wbGVSYXRlIC8gbWluRnJlcSkpO1xuXG4gICAgaWYgKG1heFRhdSA8PSBtaW5UYXUgKyAyKSB7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG5cbiAgICAvLyAzLiBZSU4gZGlmZmVyZW5jZSBmdW5jdGlvbiArIGN1bXVsYXRpdmUgbWVhbiBub3JtYWxpemVkIGRpZmZlcmVuY2UgKENNTkRGKVxuICAgIGNvbnN0IHlpbkxlbiA9IG1heFRhdSArIDI7XG4gICAgY29uc3QgZGlmZiA9IG5ldyBGbG9hdDMyQXJyYXkoeWluTGVuKTtcbiAgICBjb25zdCBoYWxmTGVuID0gTWF0aC5mbG9vcihsZW4gLyAyKTtcblxuICAgIGZvciAobGV0IHRhdSA9IDE7IHRhdSA8IHlpbkxlbjsgdGF1KyspIHtcbiAgICAgIGxldCBhY2MgPSAwO1xuICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCBoYWxmTGVuOyBpKyspIHtcbiAgICAgICAgY29uc3QgZCA9IHRoaXMuYnVmZmVyW2ldIC0gdGhpcy5idWZmZXJbaSArIHRhdV07XG4gICAgICAgIGFjYyArPSBkICogZDtcbiAgICAgIH1cbiAgICAgIGRpZmZbdGF1XSA9IGFjYztcbiAgICB9XG5cbiAgICBjb25zdCBjbW5kZiA9IG5ldyBGbG9hdDMyQXJyYXkoeWluTGVuKTtcbiAgICBjbW5kZlswXSA9IDE7XG4gICAgbGV0IHJ1bm5pbmdTdW0gPSAwO1xuICAgIGZvciAobGV0IHRhdSA9IDE7IHRhdSA8IHlpbkxlbjsgdGF1KyspIHtcbiAgICAgIHJ1bm5pbmdTdW0gKz0gZGlmZlt0YXVdO1xuICAgICAgY21uZGZbdGF1XSA9IHJ1bm5pbmdTdW0gPiAwID8gKGRpZmZbdGF1XSAqIHRhdSkgLyBydW5uaW5nU3VtIDogMTtcbiAgICB9XG5cbiAgICAvLyA0LiBBYnNvbHV0ZSB0aHJlc2hvbGQgc2VhcmNoIHdpdGhpbiB2b2NhbCBvY3RhdmUgd2luZG93XG4gICAgY29uc3QgdGhyZXNob2xkID0gMC4xNjtcbiAgICBsZXQgYmVzdFRhdSA9IC0xO1xuICAgIGZvciAobGV0IHRhdSA9IG1pblRhdTsgdGF1IDw9IG1heFRhdTsgdGF1KyspIHtcbiAgICAgIGlmIChjbW5kZlt0YXVdIDwgdGhyZXNob2xkKSB7XG4gICAgICAgIHdoaWxlICh0YXUgKyAxIDw9IG1heFRhdSAmJiBjbW5kZlt0YXUgKyAxXSA8IGNtbmRmW3RhdV0pIHtcbiAgICAgICAgICB0YXUrKztcbiAgICAgICAgfVxuICAgICAgICBiZXN0VGF1ID0gdGF1O1xuICAgICAgICBicmVhaztcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBGYWxsYmFjayB0byBnbG9iYWwgbWluaW11bSBpbiByYW5nZSBpZiBjbGFyaXR5IGlzIHN0aWxsIGRlY2VudFxuICAgIGlmIChiZXN0VGF1ID09PSAtMSkge1xuICAgICAgbGV0IG1pblZhbCA9IDAuMjg7XG4gICAgICBmb3IgKGxldCB0YXUgPSBtaW5UYXU7IHRhdSA8PSBtYXhUYXU7IHRhdSsrKSB7XG4gICAgICAgIGlmIChjbW5kZlt0YXVdIDwgbWluVmFsKSB7XG4gICAgICAgICAgbWluVmFsID0gY21uZGZbdGF1XTtcbiAgICAgICAgICBiZXN0VGF1ID0gdGF1O1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuXG4gICAgaWYgKGJlc3RUYXUgPT09IC0xKSB7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG5cbiAgICAvLyA1LiBQYXJhYm9saWMgaW50ZXJwb2xhdGlvbiBhcm91bmQgYmVzdFRhdSBmb3Igc3ViLXNhbXBsZSBmcmVxdWVuY3kgcHJlY2lzaW9uXG4gICAgbGV0IHJlZmluZWRUYXUgPSBiZXN0VGF1O1xuICAgIGlmIChiZXN0VGF1ID4gMSAmJiBiZXN0VGF1IDwgeWluTGVuIC0gMSkge1xuICAgICAgY29uc3QgczAgPSBjbW5kZltiZXN0VGF1IC0gMV07XG4gICAgICBjb25zdCBzMSA9IGNtbmRmW2Jlc3RUYXVdO1xuICAgICAgY29uc3QgczIgPSBjbW5kZltiZXN0VGF1ICsgMV07XG4gICAgICBjb25zdCBkZW5vbSA9IDIgKiAoMiAqIHMxIC0gczIgLSBzMCk7XG4gICAgICBpZiAoTWF0aC5hYnMoZGVub20pID4gMWUtNikge1xuICAgICAgICByZWZpbmVkVGF1ID0gYmVzdFRhdSArIChzMiAtIHMwKSAvIGRlbm9tO1xuICAgICAgfVxuICAgIH1cblxuICAgIGNvbnN0IGZyZXF1ZW5jeSA9IHNhbXBsZVJhdGUgLyByZWZpbmVkVGF1O1xuICAgIGNvbnN0IGNsYXJpdHkgPSBNYXRoLm1heCgwLCBNYXRoLm1pbigxLCAxIC0gY21uZGZbYmVzdFRhdV0pKTtcbiAgICBpZiAoIU51bWJlci5pc0Zpbml0ZShmcmVxdWVuY3kpIHx8IGZyZXF1ZW5jeSA8IG1pbkZyZXEgKiAwLjkgfHwgZnJlcXVlbmN5ID4gbWF4RnJlcSAqIDEuMSkge1xuICAgICAgcmV0dXJuIG51bGw7XG4gICAgfVxuXG4gICAgY29uc3QgcmF3TWlkaSA9IGZyZXFUb01pZGkoZnJlcXVlbmN5KTtcblxuICAgIC8vIDYuIDMtc2FtcGxlIG1lZGlhbiBmaWx0ZXIgdG8gcmVqZWN0IHNpbmdsZS1mcmFtZSB2b2NhbCBjcmFja2xlc1xuICAgIHRoaXMucmVjZW50TWlkaXMucHVzaChyYXdNaWRpKTtcbiAgICBpZiAodGhpcy5yZWNlbnRNaWRpcy5sZW5ndGggPiAzKSB7XG4gICAgICB0aGlzLnJlY2VudE1pZGlzLnNoaWZ0KCk7XG4gICAgfVxuICAgIGNvbnN0IHNvcnRlZCA9IFsuLi50aGlzLnJlY2VudE1pZGlzXS5zb3J0KChhLCBiKSA9PiBhIC0gYik7XG4gICAgY29uc3Qgc21vb3RoZWRNaWRpID0gc29ydGVkW01hdGguZmxvb3Ioc29ydGVkLmxlbmd0aCAvIDIpXTtcblxuICAgIGNvbnN0IHNlbWl0b25lID0gc21vb3RoZWRNaWRpIC0gb2N0YXZlLnJvb3RNaWRpO1xuICAgIGNvbnN0IG5lYXJlc3RTZW1pdG9uZSA9IE1hdGgucm91bmQoc2VtaXRvbmUpO1xuICAgIGNvbnN0IGNlbnRzT2ZmID0gTWF0aC5yb3VuZCgoc2VtaXRvbmUgLSBuZWFyZXN0U2VtaXRvbmUpICogMTAwKTtcblxuICAgIHRoaXMubGFzdFZhbGlkVGltZSA9IG5vd1NlYztcbiAgICB0aGlzLmxhc3RSZWFkaW5nID0ge1xuICAgICAgZnJlcXVlbmN5LFxuICAgICAgbWlkaTogc21vb3RoZWRNaWRpLFxuICAgICAgc2VtaXRvbmUsXG4gICAgICBjZW50c09mZixcbiAgICAgIGNsYXJpdHksXG4gICAgICBybXMsXG4gICAgfTtcbiAgICByZXR1cm4gdGhpcy5sYXN0UmVhZGluZztcbiAgfVxuXG4gIHB1YmxpYyBkaXNwb3NlKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnNvdXJjZSkge1xuICAgICAgdHJ5IHtcbiAgICAgICAgdGhpcy5zb3VyY2UuZGlzY29ubmVjdCgpO1xuICAgICAgfSBjYXRjaCB7fVxuICAgICAgdGhpcy5zb3VyY2UgPSBudWxsO1xuICAgIH1cbiAgICBpZiAodGhpcy5zdHJlYW0pIHtcbiAgICAgIGZvciAoY29uc3QgdHJhY2sgb2YgdGhpcy5zdHJlYW0uZ2V0VHJhY2tzKCkpIHtcbiAgICAgICAgdHJhY2suc3RvcCgpO1xuICAgICAgfVxuICAgICAgdGhpcy5zdHJlYW0gPSBudWxsO1xuICAgIH1cbiAgICB0aGlzLmFuYWx5c2VyID0gbnVsbDtcbiAgICB0aGlzLmF1ZGlvQ3R4ID0gbnVsbDtcbiAgICB0aGlzLnN0YXR1cyA9ICdpZGxlJztcbiAgfVxufVxuIiwgImltcG9ydCB7XG4gIEJpcmRTdGF0ZSxcbiAgQ2xvdWQsXG4gIEdhbWVTY3JlZW4sXG4gIGlzTmF0dXJhbE5vdGUsXG4gIG1pZGlUb05vdGVOYW1lLFxuICBtaWRpVG9QaXRjaENsYXNzLFxuICBPY3RhdmVSYW5nZSxcbiAgUGlwZSxcbn0gZnJvbSAnLi90eXBlcyc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgTGF5b3V0TWV0cmljcyB7XG4gIHdpZHRoOiBudW1iZXI7XG4gIGhlaWdodDogbnVtYmVyO1xuICBwbGF5VG9wOiBudW1iZXI7XG4gIHBsYXlCb3R0b206IG51bWJlcjtcbiAgcGxheUhlaWdodDogbnVtYmVyO1xuICBzZW1pdG9uZVN0ZXA6IG51bWJlcjtcbiAgYmlyZFg6IG51bWJlcjtcbiAgYmlyZEhpdFJhZGl1czogbnVtYmVyO1xuICBiaXJkVmlzdWFsU2NhbGU6IG51bWJlcjtcbiAgcGlwZVdpZHRoOiBudW1iZXI7XG4gIGdhcEhhbGZIZWlnaHQ6IG51bWJlcjtcbiAgcnVsZXJXaWR0aDogbnVtYmVyO1xuICBjb21wYWN0OiBib29sZWFuO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFJlbmRlckNvbnRleHRTdGF0ZSB7XG4gIHNjcmVlbjogR2FtZVNjcmVlbjtcbiAgbGF5b3V0OiBMYXlvdXRNZXRyaWNzO1xuICBvY3RhdmU6IE9jdGF2ZVJhbmdlO1xuICBiaXJkOiBCaXJkU3RhdGU7XG4gIHBpcGVzOiBQaXBlW107XG4gIGNsb3VkczogQ2xvdWRbXTtcbiAgc2NvcmU6IG51bWJlcjtcbiAgY291bnRkb3duVmFsdWU6IG51bWJlcjtcbiAgY291bnRkb3duRnJhYzogbnVtYmVyOyAvLyAwLi4xIHByb2dyZXNzIHdpdGhpbiBjdXJyZW50IGNvdW50ZG93biBiZWF0XG4gIGN1cnJlbnROb3RlOiBzdHJpbmc7XG4gIHRhcmdldFBpcGU6IFBpcGUgfCBudWxsO1xuICBzaG93Tm90ZVJhaWw6IGJvb2xlYW47XG4gIHRpbWU6IG51bWJlcjtcbiAgbWljTGV2ZWw6IG51bWJlciB8IG51bGw7IC8vIDAuLjEsIG51bGwgd2hlbiBubyBsaXZlIG1pYyAoaGlkZGVuKVxufVxuXG5leHBvcnQgZnVuY3Rpb24gY29tcHV0ZUxheW91dCh3aWR0aDogbnVtYmVyLCBoZWlnaHQ6IG51bWJlcik6IExheW91dE1ldHJpY3Mge1xuICBjb25zdCBjb21wYWN0ID0gaGVpZ2h0IDwgNTAwIHx8IHdpZHRoIDwgNTAwO1xuICBjb25zdCBwbGF5VG9wID0gaGVpZ2h0IDwgNDYwID8gNTYgOiA3ODtcbiAgY29uc3QgcGxheUJvdHRvbSA9IGhlaWdodCAtIChoZWlnaHQgPCA0NjAgPyA2NCA6IDg0KTtcbiAgY29uc3QgcGxheUhlaWdodCA9IE1hdGgubWF4KDE2MCwgcGxheUJvdHRvbSAtIHBsYXlUb3ApO1xuICBjb25zdCBzZW1pdG9uZVN0ZXAgPSBwbGF5SGVpZ2h0IC8gMTI7XG5cbiAgY29uc3QgcnVsZXJXaWR0aCA9IHdpZHRoIDwgNDgwID8gNDggOiA1ODtcbiAgY29uc3QgYmlyZFggPSBNYXRoLm1heChydWxlcldpZHRoICsgNTQsIE1hdGgubWluKHdpZHRoICogMC4yOCwgMjgwKSk7XG5cbiAgY29uc3QgYmlyZEhpdFJhZGl1cyA9IE1hdGgubWF4KDcuNSwgTWF0aC5taW4oMTgsIHNlbWl0b25lU3RlcCAqIDAuMjgpKTtcbiAgY29uc3QgYmlyZFZpc3VhbFNjYWxlID0gTWF0aC5tYXgoMC42OCwgTWF0aC5taW4oMS4yMiwgc2VtaXRvbmVTdGVwIC8gMzQpKTtcbiAgY29uc3QgcGlwZVdpZHRoID0gTWF0aC5tYXgoNDgsIE1hdGgubWluKDcyLCB3aWR0aCAqIDAuMDg1KSk7XG4gIGNvbnN0IGdhcEhhbGZIZWlnaHQgPSBzZW1pdG9uZVN0ZXAgKiAwLjg1O1xuXG4gIHJldHVybiB7XG4gICAgd2lkdGgsXG4gICAgaGVpZ2h0LFxuICAgIHBsYXlUb3AsXG4gICAgcGxheUJvdHRvbSxcbiAgICBwbGF5SGVpZ2h0LFxuICAgIHNlbWl0b25lU3RlcCxcbiAgICBiaXJkWCxcbiAgICBiaXJkSGl0UmFkaXVzLFxuICAgIGJpcmRWaXN1YWxTY2FsZSxcbiAgICBwaXBlV2lkdGgsXG4gICAgZ2FwSGFsZkhlaWdodCxcbiAgICBydWxlcldpZHRoLFxuICAgIGNvbXBhY3QsXG4gIH07XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBzZW1pdG9uZVRvWShzZW1pdG9uZTogbnVtYmVyLCBsYXlvdXQ6IExheW91dE1ldHJpY3MpOiBudW1iZXIge1xuICBjb25zdCBjbGFtcGVkID0gTWF0aC5tYXgoLTAuMzUsIE1hdGgubWluKDEyLjM1LCBzZW1pdG9uZSkpO1xuICByZXR1cm4gbGF5b3V0LnBsYXlCb3R0b20gLSBjbGFtcGVkICogbGF5b3V0LnNlbWl0b25lU3RlcDtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIHlUb1NlbWl0b25lKHk6IG51bWJlciwgbGF5b3V0OiBMYXlvdXRNZXRyaWNzKTogbnVtYmVyIHtcbiAgY29uc3QgcmF3ID0gKGxheW91dC5wbGF5Qm90dG9tIC0geSkgLyBsYXlvdXQuc2VtaXRvbmVTdGVwO1xuICByZXR1cm4gTWF0aC5tYXgoMCwgTWF0aC5taW4oMTIsIHJhdykpO1xufVxuXG5leHBvcnQgY2xhc3MgR2FtZVJlbmRlcmVyIHtcbiAgcHJpdmF0ZSBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRDtcblxuICBjb25zdHJ1Y3RvcihjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCkge1xuICAgIHRoaXMuY3R4ID0gY3R4O1xuICB9XG5cbiAgcHVibGljIHJlbmRlcihzdGF0ZTogUmVuZGVyQ29udGV4dFN0YXRlKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgY29uc3QgeyBsYXlvdXQsIHNjcmVlbiB9ID0gc3RhdGU7XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIHRoaXMuZHJhd1NreShsYXlvdXQpO1xuICAgIHRoaXMuZHJhd0Nsb3VkcyhzdGF0ZS5jbG91ZHMsIGxheW91dCk7XG5cbiAgICBpZiAoc3RhdGUuc2hvd05vdGVSYWlsICYmIChzY3JlZW4gPT09ICdjb3VudGRvd24nIHx8IHNjcmVlbiA9PT0gJ3BsYXlpbmcnIHx8IHNjcmVlbiA9PT0gJ2dhbWVvdmVyJykpIHtcbiAgICAgIHRoaXMuZHJhd1BpdGNoUnVsZXIoc3RhdGUpO1xuICAgIH1cblxuICAgIGlmIChzY3JlZW4gPT09ICdwbGF5aW5nJyB8fCBzY3JlZW4gPT09ICdnYW1lb3ZlcicpIHtcbiAgICAgIHRoaXMuZHJhd1BpcGVzKHN0YXRlKTtcbiAgICB9XG5cbiAgICB0aGlzLmRyYXdDYXJkaW5hbChzdGF0ZSk7XG5cbiAgICBpZiAoc3RhdGUuc2hvd05vdGVSYWlsICYmIChzY3JlZW4gPT09ICdjb3VudGRvd24nIHx8IHNjcmVlbiA9PT0gJ3BsYXlpbmcnKSkge1xuICAgICAgdGhpcy5kcmF3QmlyZE5vdGVCYWRnZShzdGF0ZSk7XG4gICAgfVxuXG4gICAgaWYgKHNjcmVlbiA9PT0gJ2NvdW50ZG93bicpIHtcbiAgICAgIHRoaXMuZHJhd0NvdW50ZG93bihzdGF0ZSk7XG4gICAgfVxuXG4gICAgaWYgKHNjcmVlbiA9PT0gJ2NvdW50ZG93bicgfHwgc2NyZWVuID09PSAncGxheWluZycpIHtcbiAgICAgIHRoaXMuZHJhd1Njb3JlQ291bnRlcihzdGF0ZSk7XG4gICAgfVxuXG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd1NreShsYXlvdXQ6IExheW91dE1ldHJpY3MpOiB2b2lkIHtcbiAgICBjb25zdCB7IGN0eCB9ID0gdGhpcztcbiAgICBjb25zdCBncmFkID0gY3R4LmNyZWF0ZUxpbmVhckdyYWRpZW50KDAsIDAsIDAsIGxheW91dC5oZWlnaHQpO1xuICAgIGdyYWQuYWRkQ29sb3JTdG9wKDAsICcjNkJDNUY4Jyk7XG4gICAgZ3JhZC5hZGRDb2xvclN0b3AoMC41MiwgJyNBN0RFRkMnKTtcbiAgICBncmFkLmFkZENvbG9yU3RvcCgxLCAnI0RGRjRGRicpO1xuICAgIGN0eC5maWxsU3R5bGUgPSBncmFkO1xuICAgIGN0eC5maWxsUmVjdCgwLCAwLCBsYXlvdXQud2lkdGgsIGxheW91dC5oZWlnaHQpO1xuXG4gICAgLy8gU3VidGxlIHNvZnQgbG93ZXIgaG9yaXpvbiBjbG91ZCBtaXN0XG4gICAgY29uc3QgbWlzdEdyYWQgPSBjdHguY3JlYXRlTGluZWFyR3JhZGllbnQoMCwgbGF5b3V0LmhlaWdodCAtIDcwLCAwLCBsYXlvdXQuaGVpZ2h0KTtcbiAgICBtaXN0R3JhZC5hZGRDb2xvclN0b3AoMCwgJ3JnYmEoMjU1LCAyNTUsIDI1NSwgMCknKTtcbiAgICBtaXN0R3JhZC5hZGRDb2xvclN0b3AoMSwgJ3JnYmEoMjU1LCAyNTUsIDI1NSwgMC40NSknKTtcbiAgICBjdHguZmlsbFN0eWxlID0gbWlzdEdyYWQ7XG4gICAgY3R4LmZpbGxSZWN0KDAsIGxheW91dC5oZWlnaHQgLSA3MCwgbGF5b3V0LndpZHRoLCA3MCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdDbG91ZHMoY2xvdWRzOiBDbG91ZFtdLCBsYXlvdXQ6IExheW91dE1ldHJpY3MpOiB2b2lkIHtcbiAgICBjb25zdCB7IGN0eCB9ID0gdGhpcztcbiAgICBmb3IgKGNvbnN0IGNsb3VkIG9mIGNsb3Vkcykge1xuICAgICAgY29uc3QgY3ggPSBjbG91ZC54O1xuICAgICAgY29uc3QgY3kgPSBjbG91ZC55RnJhYyAqIGxheW91dC5oZWlnaHQ7XG4gICAgICBjb25zdCBzID0gY2xvdWQuc2NhbGU7XG5cbiAgICAgIGN0eC5zYXZlKCk7XG4gICAgICBjdHgudHJhbnNsYXRlKGN4LCBjeSk7XG4gICAgICBjdHguc2NhbGUocywgcyk7XG4gICAgICBjdHguZ2xvYmFsQWxwaGEgPSBjbG91ZC5vcGFjaXR5O1xuXG4gICAgICAvLyBTb2Z0IHNreS10aW50ZWQgdW5kZXJzaWRlIHNoYWRvd1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjRDdFRUZBJztcbiAgICAgIHRoaXMudHJhY2VDbG91ZFBhdGgoY3R4LCBjbG91ZC52YXJpYW50LCAwLCA1KTtcbiAgICAgIGN0eC5maWxsKCk7XG5cbiAgICAgIC8vIEZsdWZmeSBicmlnaHQgd2hpdGUgY2xvdWQgYm9keVxuICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjRkZGRkZGJztcbiAgICAgIHRoaXMudHJhY2VDbG91ZFBhdGgoY3R4LCBjbG91ZC52YXJpYW50LCAwLCAwKTtcbiAgICAgIGN0eC5maWxsKCk7XG5cbiAgICAgIGN0eC5yZXN0b3JlKCk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSB0cmFjZUNsb3VkUGF0aChcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICB2YXJpYW50OiBudW1iZXIsXG4gICAgb3g6IG51bWJlcixcbiAgICBveTogbnVtYmVyLFxuICApOiB2b2lkIHtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgaWYgKHZhcmlhbnQgJSAyID09PSAwKSB7XG4gICAgICBjdHguYXJjKC0zNCArIG94LCA4ICsgb3ksIDIyLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguYXJjKC0xMCArIG94LCAtNiArIG95LCAyOCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmFyYygyMCArIG94LCAtMiArIG95LCAyNCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmFyYyg0MiArIG94LCAxMCArIG95LCAxOCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LnJlY3QoLTM2ICsgb3gsIDQgKyBveSwgNzgsIDI0KTtcbiAgICB9IGVsc2Uge1xuICAgICAgY3R4LmFyYygtMjggKyBveCwgMTAgKyBveSwgMTksIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5hcmMoLTIgKyBveCwgLTQgKyBveSwgMjUsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5hcmMoMjQgKyBveCwgNiArIG95LCAyMCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LnJlY3QoLTI4ICsgb3gsIDYgKyBveSwgNTQsIDIxKTtcbiAgICB9XG4gICAgY3R4LmNsb3NlUGF0aCgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3UGl0Y2hSdWxlcihzdGF0ZTogUmVuZGVyQ29udGV4dFN0YXRlKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgY29uc3QgeyBsYXlvdXQsIG9jdGF2ZSwgdGFyZ2V0UGlwZSwgYmlyZCB9ID0gc3RhdGU7XG4gICAgY29uc3QgYWN0aXZlVGFyZ2V0U2VtaSA9IHRhcmdldFBpcGUgPyB0YXJnZXRQaXBlLnRhcmdldFNlbWl0b25lIDogMDtcbiAgICBjb25zdCBiaXJkTmVhcmVzdFNlbWkgPSBNYXRoLnJvdW5kKGJpcmQuc2VtaXRvbmUpO1xuXG4gICAgLy8gU3VidGxlIHRyYW5zbHVjZW50IGxlZnQgcmFpbFxuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuMjQpJztcbiAgICBjdHguZmlsbFJlY3QoMCwgbGF5b3V0LnBsYXlUb3AgLSAxMCwgbGF5b3V0LnJ1bGVyV2lkdGgsIGxheW91dC5wbGF5SGVpZ2h0ICsgMjApO1xuXG4gICAgLy8gSGlnaGxpZ2h0IGhvcml6b250YWwgdGFyZ2V0IGd1aWRlIGxpbmUgYWNyb3NzIHBsYXlmaWVsZFxuICAgIGlmICh0YXJnZXRQaXBlICYmIHN0YXRlLnNjcmVlbiA9PT0gJ3BsYXlpbmcnKSB7XG4gICAgICBjb25zdCB0YXJnZXRZID0gc2VtaXRvbmVUb1koYWN0aXZlVGFyZ2V0U2VtaSwgbGF5b3V0KTtcbiAgICAgIGN0eC5zYXZlKCk7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgwLCAxNDksIDE4MiwgMC4yMiknO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IDI7XG4gICAgICBjdHguc2V0TGluZURhc2goWzcsIDddKTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5tb3ZlVG8obGF5b3V0LnJ1bGVyV2lkdGgsIHRhcmdldFkpO1xuICAgICAgY3R4LmxpbmVUbyh0YXJnZXRQaXBlLngsIHRhcmdldFkpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgY3R4LnJlc3RvcmUoKTtcbiAgICB9XG5cbiAgICBjb25zdCBmb250U2l6ZSA9IGxheW91dC5jb21wYWN0ID8gMTAgOiAxMTtcbiAgICBjdHguZm9udCA9IGA3MDAgJHtmb250U2l6ZX1weCBcIlZhcmVsYSBSb3VuZFwiLCBzYW5zLXNlcmlmYDtcbiAgICBjdHgudGV4dEFsaWduID0gJ3JpZ2h0JztcbiAgICBjdHgudGV4dEJhc2VsaW5lID0gJ21pZGRsZSc7XG5cbiAgICBmb3IgKGxldCBzID0gMDsgcyA8PSAxMjsgcysrKSB7XG4gICAgICBjb25zdCB5ID0gc2VtaXRvbmVUb1kocywgbGF5b3V0KTtcbiAgICAgIGNvbnN0IG1pZGkgPSBvY3RhdmUucm9vdE1pZGkgKyBzO1xuICAgICAgY29uc3QgbmF0dXJhbCA9IGlzTmF0dXJhbE5vdGUobWlkaSk7XG4gICAgICBjb25zdCBpc1RhcmdldCA9IHRhcmdldFBpcGUgIT09IG51bGwgJiYgcyA9PT0gYWN0aXZlVGFyZ2V0U2VtaSAmJiBzdGF0ZS5zY3JlZW4gPT09ICdwbGF5aW5nJztcbiAgICAgIGNvbnN0IGlzQ291bnRkb3duUmVmID0gc3RhdGUuc2NyZWVuID09PSAnY291bnRkb3duJyAmJiBzID09PSAwO1xuICAgICAgY29uc3QgaXNDdXJyZW50ID0gcyA9PT0gYmlyZE5lYXJlc3RTZW1pICYmIGJpcmQuc2luZ2luZztcblxuICAgICAgLy8gU3VidGxlIGZhaW50IGd1aWRlIGxpbmUgZm9yIG5hdHVyYWwgbm90ZXNcbiAgICAgIGlmIChuYXR1cmFsIHx8IGlzVGFyZ2V0IHx8IGlzQ291bnRkb3duUmVmKSB7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9XG4gICAgICAgICAgaXNUYXJnZXQgfHwgaXNDb3VudGRvd25SZWZcbiAgICAgICAgICAgID8gJ3JnYmEoMCwgMTQ5LCAxODIsIDAuMzUpJ1xuICAgICAgICAgICAgOiAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjM1KSc7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSBpc1RhcmdldCB8fCBpc0NvdW50ZG93blJlZiA/IDEuNSA6IDE7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhsYXlvdXQucnVsZXJXaWR0aCAtIDYsIHkpO1xuICAgICAgICBjdHgubGluZVRvKGxheW91dC5ydWxlcldpZHRoLCB5KTtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoMTUsIDc2LCAxMTcsIDAuMjIpJztcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDE7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhsYXlvdXQucnVsZXJXaWR0aCAtIDQsIHkpO1xuICAgICAgICBjdHgubGluZVRvKGxheW91dC5ydWxlcldpZHRoLCB5KTtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgfVxuXG4gICAgICAvLyBTaG93IGxhYmVsIGZvciBuYXR1cmFsIG5vdGVzLCBvciB3aGVuZXZlciBpdCdzIHRoZSB0YXJnZXQvY3VycmVudCBzaGFycCBub3RlXG4gICAgICBjb25zdCBzaG93TGFiZWwgPSBuYXR1cmFsIHx8IGlzVGFyZ2V0IHx8IGlzQ3VycmVudCB8fCBpc0NvdW50ZG93blJlZjtcbiAgICAgIGlmIChzaG93TGFiZWwpIHtcbiAgICAgICAgY29uc3QgbGFiZWwgPSBtaWRpVG9Ob3RlTmFtZShtaWRpKTtcbiAgICAgICAgaWYgKGlzVGFyZ2V0IHx8IGlzQ291bnRkb3duUmVmKSB7XG4gICAgICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjMDA3Nzk5JztcbiAgICAgICAgICB0aGlzLnJvdW5kUmVjdChjdHgsIDQsIHkgLSA5LCBsYXlvdXQucnVsZXJXaWR0aCAtIDEwLCAxOCwgNik7XG4gICAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgICAgICBjdHguZmlsbFN0eWxlID0gJyNGRkZGRkYnO1xuICAgICAgICAgIGN0eC5maWxsVGV4dChsYWJlbCwgbGF5b3V0LnJ1bGVyV2lkdGggLSA5LCB5ICsgMC41KTtcbiAgICAgICAgfSBlbHNlIGlmIChpc0N1cnJlbnQpIHtcbiAgICAgICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjM5LCAzNSwgNjAsIDAuOSknO1xuICAgICAgICAgIGN0eC5maWxsVGV4dChsYWJlbCwgbGF5b3V0LnJ1bGVyV2lkdGggLSA5LCB5ICsgMC41KTtcbiAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMTIsIDc0LCAxMTAsIDAuNzIpJztcbiAgICAgICAgICBjdHguZmlsbFRleHQobGFiZWwsIGxheW91dC5ydWxlcldpZHRoIC0gOSwgeSArIDAuNSk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3UGlwZXMoc3RhdGU6IFJlbmRlckNvbnRleHRTdGF0ZSk6IHZvaWQge1xuICAgIGNvbnN0IHsgY3R4IH0gPSB0aGlzO1xuICAgIGNvbnN0IHsgcGlwZXMsIGxheW91dCwgb2N0YXZlLCB0YXJnZXRQaXBlIH0gPSBzdGF0ZTtcblxuICAgIGZvciAoY29uc3QgcGlwZSBvZiBwaXBlcykge1xuICAgICAgY29uc3QgZ2FwQ2VudGVyWSA9IHNlbWl0b25lVG9ZKHBpcGUudGFyZ2V0U2VtaXRvbmUsIGxheW91dCk7XG4gICAgICBjb25zdCBnYXBUb3AgPSBnYXBDZW50ZXJZIC0gbGF5b3V0LmdhcEhhbGZIZWlnaHQ7XG4gICAgICBjb25zdCBnYXBCb3R0b20gPSBnYXBDZW50ZXJZICsgbGF5b3V0LmdhcEhhbGZIZWlnaHQ7XG5cbiAgICAgIGNvbnN0IHBhbGV0dGUgPSBwaXBlLmNsZWFyZWRcbiAgICAgICAgPyB7XG4gICAgICAgICAgICBib2R5OiAnIzIyQzU1RScsXG4gICAgICAgICAgICBoaWdobGlnaHQ6ICcjN0NFOEE1JyxcbiAgICAgICAgICAgIHNoYWRvdzogJyMxNkEzNEEnLFxuICAgICAgICAgICAgc3Ryb2tlOiAnIzE0NTMyRCcsXG4gICAgICAgICAgfVxuICAgICAgICA6IHtcbiAgICAgICAgICAgIGJvZHk6ICcjMDBDOEU4JyxcbiAgICAgICAgICAgIGhpZ2hsaWdodDogJyM2QkYwRkYnLFxuICAgICAgICAgICAgc2hhZG93OiAnIzAwOTZCOCcsXG4gICAgICAgICAgICBzdHJva2U6ICcjMDA1Rjc1JyxcbiAgICAgICAgICB9O1xuXG4gICAgICBjb25zdCBjYXBIZWlnaHQgPSBNYXRoLm1heCgxOCwgTWF0aC5taW4oMjYsIGxheW91dC5waXBlV2lkdGggKiAwLjQpKTtcbiAgICAgIGNvbnN0IGNhcE92ZXJoYW5nID0gNTtcblxuICAgICAgLy8gVG9wIHBpcGVcbiAgICAgIGlmIChnYXBUb3AgPiAwKSB7XG4gICAgICAgIHRoaXMuZHJhd1BpcGVTZWdtZW50KFxuICAgICAgICAgIHBpcGUueCxcbiAgICAgICAgICAtNCxcbiAgICAgICAgICBwaXBlLndpZHRoLFxuICAgICAgICAgIGdhcFRvcCArIDQsXG4gICAgICAgICAgY2FwSGVpZ2h0LFxuICAgICAgICAgIGNhcE92ZXJoYW5nLFxuICAgICAgICAgICd0b3AnLFxuICAgICAgICAgIHBhbGV0dGUsXG4gICAgICAgICk7XG4gICAgICB9XG5cbiAgICAgIC8vIEJvdHRvbSBwaXBlXG4gICAgICBpZiAoZ2FwQm90dG9tIDwgbGF5b3V0LmhlaWdodCkge1xuICAgICAgICB0aGlzLmRyYXdQaXBlU2VnbWVudChcbiAgICAgICAgICBwaXBlLngsXG4gICAgICAgICAgZ2FwQm90dG9tLFxuICAgICAgICAgIHBpcGUud2lkdGgsXG4gICAgICAgICAgbGF5b3V0LmhlaWdodCAtIGdhcEJvdHRvbSArIDQsXG4gICAgICAgICAgY2FwSGVpZ2h0LFxuICAgICAgICAgIGNhcE92ZXJoYW5nLFxuICAgICAgICAgICdib3R0b20nLFxuICAgICAgICAgIHBhbGV0dGUsXG4gICAgICAgICk7XG4gICAgICB9XG5cbiAgICAgIC8vIFRhcmdldCBub3RlIGJhZGdlIG9uIHVuY2xlYXJlZCBwaXBlcyAocGl0Y2ggY2xhc3Mgb25seSwgbm8gb2N0YXZlIG51bWJlcilcbiAgICAgIGlmICghcGlwZS5jbGVhcmVkKSB7XG4gICAgICAgIGNvbnN0IG5vdGVOYW1lID0gbWlkaVRvUGl0Y2hDbGFzcyhvY3RhdmUucm9vdE1pZGkgKyBwaXBlLnRhcmdldFNlbWl0b25lKTtcbiAgICAgICAgY29uc3QgaXNQcmltYXJ5ID0gdGFyZ2V0UGlwZT8uaWQgPT09IHBpcGUuaWQ7XG4gICAgICAgIHRoaXMuZHJhd1BpcGVHb2FsQmFkZ2UoXG4gICAgICAgICAgcGlwZS54ICsgcGlwZS53aWR0aCAvIDIsXG4gICAgICAgICAgZ2FwQ2VudGVyWSxcbiAgICAgICAgICBub3RlTmFtZSxcbiAgICAgICAgICBpc1ByaW1hcnksXG4gICAgICAgICAgbGF5b3V0LmNvbXBhY3QsXG4gICAgICAgICk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBkcmF3UGlwZVNlZ21lbnQoXG4gICAgeDogbnVtYmVyLFxuICAgIHk6IG51bWJlcixcbiAgICB3OiBudW1iZXIsXG4gICAgaDogbnVtYmVyLFxuICAgIGNhcEg6IG51bWJlcixcbiAgICBvdmVyaGFuZzogbnVtYmVyLFxuICAgIHNpZGU6ICd0b3AnIHwgJ2JvdHRvbScsXG4gICAgcGFsZXR0ZTogeyBib2R5OiBzdHJpbmc7IGhpZ2hsaWdodDogc3RyaW5nOyBzaGFkb3c6IHN0cmluZzsgc3Ryb2tlOiBzdHJpbmcgfSxcbiAgKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgaWYgKGggPD0gMCkgcmV0dXJuO1xuXG4gICAgY29uc3QgYWN0dWFsQ2FwSCA9IE1hdGgubWluKGNhcEgsIGgpO1xuICAgIGNvbnN0IGJvZHlYID0geDtcbiAgICBjb25zdCBib2R5VyA9IHc7XG5cbiAgICAvLyBNYWluIHNoYWZ0XG4gICAgY3R4LmZpbGxTdHlsZSA9IHBhbGV0dGUuYm9keTtcbiAgICBjdHguZmlsbFJlY3QoYm9keVgsIHksIGJvZHlXLCBoKTtcblxuICAgIC8vIENsZWFuIHZlY3RvciBzcGVjdWxhciBzdHJpcGUgKGxlZnQpIGFuZCBzaGFkZSBzdHJpcGUgKHJpZ2h0KVxuICAgIGN0eC5maWxsU3R5bGUgPSBwYWxldHRlLmhpZ2hsaWdodDtcbiAgICBjdHguZmlsbFJlY3QoYm9keVggKyBib2R5VyAqIDAuMTQsIHksIGJvZHlXICogMC4xOCwgaCk7XG4gICAgY3R4LmZpbGxTdHlsZSA9IHBhbGV0dGUuc2hhZG93O1xuICAgIGN0eC5maWxsUmVjdChib2R5WCArIGJvZHlXICogMC43NCwgeSwgYm9keVcgKiAwLjIyLCBoKTtcblxuICAgIGN0eC5zdHJva2VTdHlsZSA9IHBhbGV0dGUuc3Ryb2tlO1xuICAgIGN0eC5saW5lV2lkdGggPSAyLjU7XG4gICAgY3R4LnN0cm9rZVJlY3QoYm9keVgsIHksIGJvZHlXLCBoKTtcblxuICAgIC8vIEZsYW5nZWQgbGlwIGNhcFxuICAgIGNvbnN0IGNhcFggPSB4IC0gb3Zlcmhhbmc7XG4gICAgY29uc3QgY2FwVyA9IHcgKyBvdmVyaGFuZyAqIDI7XG4gICAgY29uc3QgY2FwWSA9IHNpZGUgPT09ICd0b3AnID8geSArIGggLSBhY3R1YWxDYXBIIDogeTtcblxuICAgIGN0eC5maWxsU3R5bGUgPSBwYWxldHRlLmJvZHk7XG4gICAgdGhpcy5yb3VuZFJlY3QoY3R4LCBjYXBYLCBjYXBZLCBjYXBXLCBhY3R1YWxDYXBILCA1KTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgY3R4LnNhdmUoKTtcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIGNhcFgsIGNhcFksIGNhcFcsIGFjdHVhbENhcEgsIDUpO1xuICAgIGN0eC5jbGlwKCk7XG4gICAgY3R4LmZpbGxTdHlsZSA9IHBhbGV0dGUuaGlnaGxpZ2h0O1xuICAgIGN0eC5maWxsUmVjdChjYXBYICsgY2FwVyAqIDAuMTIsIGNhcFksIGNhcFcgKiAwLjE4LCBhY3R1YWxDYXBIKTtcbiAgICBjdHguZmlsbFN0eWxlID0gcGFsZXR0ZS5zaGFkb3c7XG4gICAgY3R4LmZpbGxSZWN0KGNhcFggKyBjYXBXICogMC43NiwgY2FwWSwgY2FwVyAqIDAuMiwgYWN0dWFsQ2FwSCk7XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIGN0eC5zdHJva2VTdHlsZSA9IHBhbGV0dGUuc3Ryb2tlO1xuICAgIGN0eC5saW5lV2lkdGggPSAyLjU7XG4gICAgdGhpcy5yb3VuZFJlY3QoY3R4LCBjYXBYLCBjYXBZLCBjYXBXLCBhY3R1YWxDYXBILCA1KTtcbiAgICBjdHguc3Ryb2tlKCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdQaXBlR29hbEJhZGdlKFxuICAgIGN4OiBudW1iZXIsXG4gICAgY3k6IG51bWJlcixcbiAgICBub3RlTmFtZTogc3RyaW5nLFxuICAgIGlzUHJpbWFyeTogYm9vbGVhbixcbiAgICBjb21wYWN0OiBib29sZWFuLFxuICApOiB2b2lkIHtcbiAgICBjb25zdCB7IGN0eCB9ID0gdGhpcztcbiAgICBjdHguc2F2ZSgpO1xuXG4gICAgY29uc3QgZm9udFNpemUgPSBjb21wYWN0ID8gMTMgOiAxNTtcbiAgICBjdHguZm9udCA9IGA3MDAgJHtmb250U2l6ZX1weCBcIlZhcmVsYSBSb3VuZFwiLCBzYW5zLXNlcmlmYDtcbiAgICBjb25zdCB0ZXh0VyA9IGN0eC5tZWFzdXJlVGV4dChub3RlTmFtZSkud2lkdGg7XG4gICAgY29uc3QgcGlsbFcgPSBNYXRoLm1heChjb21wYWN0ID8gMzYgOiA0MiwgdGV4dFcgKyAxNCk7XG4gICAgY29uc3QgcGlsbEggPSBjb21wYWN0ID8gMjIgOiAyNTtcblxuICAgIGN0eC5nbG9iYWxBbHBoYSA9IGlzUHJpbWFyeSA/IDAuOTYgOiAwLjcyO1xuICAgIGN0eC5maWxsU3R5bGUgPSBpc1ByaW1hcnkgPyAnIzBDNEE2RScgOiAncmdiYSgxMiwgNzQsIDExMCwgMC43NSknO1xuICAgIHRoaXMucm91bmRSZWN0KGN0eCwgY3ggLSBwaWxsVyAvIDIsIGN5IC0gcGlsbEggLyAyLCBwaWxsVywgcGlsbEgsIHBpbGxIIC8gMik7XG4gICAgY3R4LmZpbGwoKTtcblxuICAgIGN0eC5zdHJva2VTdHlsZSA9IGlzUHJpbWFyeSA/ICcjRkZGRkZGJyA6ICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuNiknO1xuICAgIGN0eC5saW5lV2lkdGggPSBpc1ByaW1hcnkgPyAyIDogMS41O1xuICAgIHRoaXMucm91bmRSZWN0KGN0eCwgY3ggLSBwaWxsVyAvIDIsIGN5IC0gcGlsbEggLyAyLCBwaWxsVywgcGlsbEgsIHBpbGxIIC8gMik7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjRkZGRkZGJztcbiAgICBjdHgudGV4dEFsaWduID0gJ2NlbnRlcic7XG4gICAgY3R4LnRleHRCYXNlbGluZSA9ICdtaWRkbGUnO1xuICAgIGN0eC5maWxsVGV4dChub3RlTmFtZSwgY3gsIGN5ICsgMC41KTtcblxuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICAvKipcbiAgICogQ3V0ZSByZWQgY2FyZGluYWwgYmlyZCB2ZWN0b3IgYXJ0IHdpdGggYSBjcmlzcCBjcm9zcyBzeW1ib2wgb24gaXRzIHdpbmcuXG4gICAqL1xuICBwcml2YXRlIGRyYXdDYXJkaW5hbChzdGF0ZTogUmVuZGVyQ29udGV4dFN0YXRlKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgY29uc3QgeyBiaXJkLCBsYXlvdXQgfSA9IHN0YXRlO1xuICAgIGNvbnN0IHNjYWxlID0gbGF5b3V0LmJpcmRWaXN1YWxTY2FsZTtcblxuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4LnRyYW5zbGF0ZShiaXJkLngsIGJpcmQueSk7XG4gICAgY3R4LnJvdGF0ZShiaXJkLnRpbHQpO1xuICAgIGN0eC5zY2FsZShzY2FsZSwgc2NhbGUpO1xuXG4gICAgLy8gVGFpbCBmZWF0aGVycyAobGVmdClcbiAgICBjdHguZmlsbFN0eWxlID0gJyNCOTFDMUMnO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjN0YxRDFEJztcbiAgICBjdHgubGluZVdpZHRoID0gMjtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4Lm1vdmVUbygtMTgsIC0yKTtcbiAgICBjdHgubGluZVRvKC0zNCwgLTkpO1xuICAgIGN0eC5saW5lVG8oLTMwLCAwKTtcbiAgICBjdHgubGluZVRvKC0zNSwgOCk7XG4gICAgY3R4LmxpbmVUbygtMTcsIDcpO1xuICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICBjdHguZmlsbCgpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIC8vIFBsdW1wIGNhcmRpbmFsIGJvZHlcbiAgICBjdHguZmlsbFN0eWxlID0gJyNFRjIzM0MnO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjN0YxRDFEJztcbiAgICBjdHgubGluZVdpZHRoID0gMi40O1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguZWxsaXBzZSgwLCAxLCAyMSwgMTcsIDAsIDAsIE1hdGguUEkgKiAyKTtcbiAgICBjdHguZmlsbCgpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIC8vIFNvZnQgYnJpZ2h0IGJlbGx5IGhpZ2hsaWdodFxuICAgIGN0eC5maWxsU3R5bGUgPSAnI0ZGNkI3QSc7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5lbGxpcHNlKDIsIDYsIDEyLCA4LCAtMC4xLCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LmZpbGwoKTtcblxuICAgIC8vIEljb25pYyBwb2ludGVkIGNhcmRpbmFsIGNyZXN0XG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjRUYyMzNDJztcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAnIzdGMUQxRCc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDIuMjtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4Lm1vdmVUbygtOCwgLTE0KTtcbiAgICBjdHgucXVhZHJhdGljQ3VydmVUbygtNSwgLTI4LCAzLCAtMjcpO1xuICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKDIsIC0xOSwgOCwgLTE1KTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAvLyBJY29uaWMgYmxhY2sgY2FyZGluYWwgZmFjZSBtYXNrXG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjMUUxQjE4JztcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4Lm1vdmVUbyg2LCAtMTApO1xuICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKDE4LCAtOSwgMjAsIDApO1xuICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKDE4LCA5LCA4LCA4KTtcbiAgICBjdHgucXVhZHJhdGljQ3VydmVUbyg0LCAyLCA2LCAtMTApO1xuICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgLy8gV2FybSBvcmFuZ2UgY2FyZGluYWwgYmVha1xuICAgIGN0eC5maWxsU3R5bGUgPSAnI0ZGOUYxQyc7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gJyM5QTM0MTInO1xuICAgIGN0eC5saW5lV2lkdGggPSAxLjg7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oMTgsIC01KTtcbiAgICBjdHgubGluZVRvKDMxLCAwKTtcbiAgICBjdHgubGluZVRvKDE4LCA0KTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAvLyBMb3dlciBiZWFrIGFjY2VudFxuICAgIGN0eC5maWxsU3R5bGUgPSAnI0UwN0EwMCc7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oMTgsIDEpO1xuICAgIGN0eC5saW5lVG8oMjcsIDEpO1xuICAgIGN0eC5saW5lVG8oMTgsIDUpO1xuICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgLy8gRXhwcmVzc2l2ZSBleWUgd2l0aCBjcmlzcCB3aGl0ZSBjYXRjaGxpZ2h0XG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjRkZGRkZGJztcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4LmFyYygxMSwgLTQsIDQuNSwgMCwgTWF0aC5QSSAqIDIpO1xuICAgIGN0eC5maWxsKCk7XG5cbiAgICBjdHguZmlsbFN0eWxlID0gJyMxMTE4MjcnO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguYXJjKDEyLjIsIC00LCAyLjUsIDAsIE1hdGguUEkgKiAyKTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjRkZGRkZGJztcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4LmFyYygxMy4xLCAtNS4xLCAxLjAsIDAsIE1hdGguUEkgKiAyKTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgLy8gQW5pbWF0ZWQgd2luZyB3aXRoIGNyaXNwIGNyb3NzIHN5bWJvbCAoKylcbiAgICBjb25zdCBmbGFwQW5nbGUgPSBNYXRoLnNpbihiaXJkLndpbmdQaGFzZSkgKiAwLjMyO1xuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4LnRyYW5zbGF0ZSgtMywgMik7XG4gICAgY3R4LnJvdGF0ZShmbGFwQW5nbGUpO1xuXG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjQzgxRTMyJztcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAnIzdGMUQxRCc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDI7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5lbGxpcHNlKC0zLCAyLCAxMywgOS41LCAtMC4xOCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgIGN0eC5maWxsKCk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgLy8gQ3Jpc3Agd2hpdGUgY3Jvc3Mgc3ltYm9sIG9uIHRoZSB3aW5nXG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjRkZGRkZGJztcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAnIzdGMUQxRCc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDAuODtcbiAgICBjb25zdCBjcm9zc0N4ID0gLTMuNTtcbiAgICBjb25zdCBjcm9zc0N5ID0gMi4yO1xuICAgIGNvbnN0IGFybUxlbiA9IDUuNjtcbiAgICBjb25zdCBhcm1UaGljayA9IDIuNjtcblxuICAgIC8vIERyYXcgdW5pZmllZCBjcm9zcyBzaWxob3VldHRlXG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oY3Jvc3NDeCAtIGFybVRoaWNrIC8gMiwgY3Jvc3NDeSAtIGFybUxlbik7XG4gICAgY3R4LmxpbmVUbyhjcm9zc0N4ICsgYXJtVGhpY2sgLyAyLCBjcm9zc0N5IC0gYXJtTGVuKTtcbiAgICBjdHgubGluZVRvKGNyb3NzQ3ggKyBhcm1UaGljayAvIDIsIGNyb3NzQ3kgLSBhcm1UaGljayAvIDIpO1xuICAgIGN0eC5saW5lVG8oY3Jvc3NDeCArIGFybUxlbiwgY3Jvc3NDeSAtIGFybVRoaWNrIC8gMik7XG4gICAgY3R4LmxpbmVUbyhjcm9zc0N4ICsgYXJtTGVuLCBjcm9zc0N5ICsgYXJtVGhpY2sgLyAyKTtcbiAgICBjdHgubGluZVRvKGNyb3NzQ3ggKyBhcm1UaGljayAvIDIsIGNyb3NzQ3kgKyBhcm1UaGljayAvIDIpO1xuICAgIGN0eC5saW5lVG8oY3Jvc3NDeCArIGFybVRoaWNrIC8gMiwgY3Jvc3NDeSArIGFybUxlbik7XG4gICAgY3R4LmxpbmVUbyhjcm9zc0N4IC0gYXJtVGhpY2sgLyAyLCBjcm9zc0N5ICsgYXJtTGVuKTtcbiAgICBjdHgubGluZVRvKGNyb3NzQ3ggLSBhcm1UaGljayAvIDIsIGNyb3NzQ3kgKyBhcm1UaGljayAvIDIpO1xuICAgIGN0eC5saW5lVG8oY3Jvc3NDeCAtIGFybUxlbiwgY3Jvc3NDeSArIGFybVRoaWNrIC8gMik7XG4gICAgY3R4LmxpbmVUbyhjcm9zc0N4IC0gYXJtTGVuLCBjcm9zc0N5IC0gYXJtVGhpY2sgLyAyKTtcbiAgICBjdHgubGluZVRvKGNyb3NzQ3ggLSBhcm1UaGljayAvIDIsIGNyb3NzQ3kgLSBhcm1UaGljayAvIDIpO1xuICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICBjdHguZmlsbCgpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIGN0eC5yZXN0b3JlKCk7XG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd0JpcmROb3RlQmFkZ2Uoc3RhdGU6IFJlbmRlckNvbnRleHRTdGF0ZSk6IHZvaWQge1xuICAgIGNvbnN0IHsgY3R4IH0gPSB0aGlzO1xuICAgIGNvbnN0IHsgYmlyZCwgY3VycmVudE5vdGUsIHRhcmdldFBpcGUsIGxheW91dCB9ID0gc3RhdGU7XG4gICAgaWYgKCFjdXJyZW50Tm90ZSkgcmV0dXJuO1xuXG4gICAgY29uc3QgaXNNYXRjaGVkID1cbiAgICAgIHRhcmdldFBpcGUgIT09IG51bGwgJiYgTWF0aC5hYnMoYmlyZC5zZW1pdG9uZSAtIHRhcmdldFBpcGUudGFyZ2V0U2VtaXRvbmUpIDw9IDAuNDg7XG5cbiAgICBjb25zdCBiYWRnZVggPSBiaXJkLng7XG4gICAgY29uc3QgYmFkZ2VZID0gTWF0aC5tYXgobGF5b3V0LnBsYXlUb3AgLSA0LCBiaXJkLnkgLSAzMCAqIGxheW91dC5iaXJkVmlzdWFsU2NhbGUgLSAxMCk7XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIGNvbnN0IGZvbnRTaXplID0gbGF5b3V0LmNvbXBhY3QgPyAxMiA6IDEzO1xuICAgIGN0eC5mb250ID0gYDcwMCAke2ZvbnRTaXplfXB4IFwiVmFyZWxhIFJvdW5kXCIsIHNhbnMtc2VyaWZgO1xuICAgIGNvbnN0IHRleHRXID0gY3R4Lm1lYXN1cmVUZXh0KGN1cnJlbnROb3RlKS53aWR0aDtcbiAgICBjb25zdCBwaWxsVyA9IE1hdGgubWF4KDM2LCB0ZXh0VyArIDE0KTtcbiAgICBjb25zdCBwaWxsSCA9IDIxO1xuXG4gICAgY3R4LmZpbGxTdHlsZSA9IGlzTWF0Y2hlZCA/ICcjMTZBMzRBJyA6ICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuOTIpJztcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIGJhZGdlWCAtIHBpbGxXIC8gMiwgYmFkZ2VZIC0gcGlsbEggLyAyLCBwaWxsVywgcGlsbEgsIDEwLjUpO1xuICAgIGN0eC5maWxsKCk7XG5cbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBpc01hdGNoZWQgPyAnIzE0NTMyRCcgOiAnIzAzNjlBMSc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDEuODtcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIGJhZGdlWCAtIHBpbGxXIC8gMiwgYmFkZ2VZIC0gcGlsbEggLyAyLCBwaWxsVywgcGlsbEgsIDEwLjUpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIGN0eC5maWxsU3R5bGUgPSBpc01hdGNoZWQgPyAnI0ZGRkZGRicgOiAnIzBDNEE2RSc7XG4gICAgY3R4LnRleHRBbGlnbiA9ICdjZW50ZXInO1xuICAgIGN0eC50ZXh0QmFzZWxpbmUgPSAnbWlkZGxlJztcbiAgICBjdHguZmlsbFRleHQoY3VycmVudE5vdGUsIGJhZGdlWCwgYmFkZ2VZICsgMC41KTtcbiAgICBjdHgucmVzdG9yZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3Q291bnRkb3duKHN0YXRlOiBSZW5kZXJDb250ZXh0U3RhdGUpOiB2b2lkIHtcbiAgICBjb25zdCB7IGN0eCB9ID0gdGhpcztcbiAgICBjb25zdCB7IGxheW91dCwgY291bnRkb3duVmFsdWUsIGNvdW50ZG93bkZyYWMsIG9jdGF2ZSB9ID0gc3RhdGU7XG4gICAgaWYgKGNvdW50ZG93blZhbHVlIDw9IDApIHJldHVybjtcblxuICAgIGNvbnN0IGN4ID0gbGF5b3V0LndpZHRoIC8gMjtcbiAgICBjb25zdCBjeSA9IGxheW91dC5oZWlnaHQgKiAwLjQ0O1xuICAgIGNvbnN0IHB1bHNlID0gMSArICgxIC0gTWF0aC5taW4oMSwgY291bnRkb3duRnJhYyAqIDIuNSkpICogMC4yMjtcblxuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4LnRyYW5zbGF0ZShjeCwgY3kpO1xuICAgIGN0eC5zY2FsZShwdWxzZSwgcHVsc2UpO1xuXG4gICAgY29uc3QgbnVtU2l6ZSA9IGxheW91dC5jb21wYWN0ID8gODQgOiAxMTI7XG4gICAgY3R4LmZvbnQgPSBgNDAwICR7bnVtU2l6ZX1weCBcIkxpbGl0YSBPbmVcIiwgc2Fucy1zZXJpZmA7XG4gICAgY3R4LnRleHRBbGlnbiA9ICdjZW50ZXInO1xuICAgIGN0eC50ZXh0QmFzZWxpbmUgPSAnbWlkZGxlJztcblxuICAgIGN0eC5saW5lV2lkdGggPSAxMDtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAnIzBDNEE2RSc7XG4gICAgY3R4LmxpbmVKb2luID0gJ3JvdW5kJztcbiAgICBjdHguc3Ryb2tlVGV4dChTdHJpbmcoY291bnRkb3duVmFsdWUpLCAwLCAwKTtcblxuICAgIGN0eC5maWxsU3R5bGUgPSAnI0ZGRkZGRic7XG4gICAgY3R4LmZpbGxUZXh0KFN0cmluZyhjb3VudGRvd25WYWx1ZSksIDAsIDApO1xuICAgIGN0eC5yZXN0b3JlKCk7XG5cbiAgICAvLyBSZWZlcmVuY2UgcGl0Y2ggY2FwdGlvbiB1bmRlcm5lYXRoXG4gICAgY29uc3QgcmVmTm90ZSA9IG1pZGlUb05vdGVOYW1lKG9jdGF2ZS5yb290TWlkaSk7XG4gICAgY29uc3QgbGFiZWwgPSBgUmVmZXJlbmNlIFBpdGNoOiAke3JlZk5vdGV9YDtcbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5mb250ID0gYDcwMCAke2xheW91dC5jb21wYWN0ID8gMTQgOiAxNn1weCBcIlZhcmVsYSBSb3VuZFwiLCBzYW5zLXNlcmlmYDtcbiAgICBjb25zdCB3ID0gY3R4Lm1lYXN1cmVUZXh0KGxhYmVsKS53aWR0aCArIDI4O1xuICAgIGNvbnN0IGggPSAzNDtcbiAgICBjb25zdCBweSA9IGN5ICsgKGxheW91dC5jb21wYWN0ID8gNjQgOiA4NCk7XG5cbiAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMTIsIDc0LCAxMTAsIDAuODUpJztcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIGN4IC0gdyAvIDIsIHB5IC0gaCAvIDIsIHcsIGgsIDE3KTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoMjU1LCAyNTUsIDI1NSwgMC43NSknO1xuICAgIGN0eC5saW5lV2lkdGggPSAyO1xuICAgIHRoaXMucm91bmRSZWN0KGN0eCwgY3ggLSB3IC8gMiwgcHkgLSBoIC8gMiwgdywgaCwgMTcpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIGN0eC5maWxsU3R5bGUgPSAnI0ZGRkZGRic7XG4gICAgY3R4LnRleHRBbGlnbiA9ICdjZW50ZXInO1xuICAgIGN0eC50ZXh0QmFzZWxpbmUgPSAnbWlkZGxlJztcbiAgICBjdHguZmlsbFRleHQobGFiZWwsIGN4LCBweSArIDAuNSk7XG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd1Njb3JlQ291bnRlcihzdGF0ZTogUmVuZGVyQ29udGV4dFN0YXRlKTogdm9pZCB7XG4gICAgY29uc3QgeyBjdHggfSA9IHRoaXM7XG4gICAgY29uc3QgeyBsYXlvdXQsIHNjb3JlIH0gPSBzdGF0ZTtcblxuICAgIGNvbnN0IHRleHQgPSBTdHJpbmcoc2NvcmUpO1xuICAgIGN0eC5zYXZlKCk7XG4gICAgY29uc3QgZm9udFNpemUgPSBsYXlvdXQuY29tcGFjdCA/IDI4IDogMzQ7XG4gICAgY3R4LmZvbnQgPSBgNDAwICR7Zm9udFNpemV9cHggXCJMaWxpdGEgT25lXCIsIHNhbnMtc2VyaWZgO1xuICAgIGNvbnN0IHRleHRXID0gY3R4Lm1lYXN1cmVUZXh0KHRleHQpLndpZHRoO1xuXG4gICAgY29uc3QgcGlsbFcgPSBNYXRoLm1heChsYXlvdXQuY29tcGFjdCA/IDU4IDogNzAsIHRleHRXICsgMzApO1xuICAgIGNvbnN0IHBpbGxIID0gbGF5b3V0LmNvbXBhY3QgPyA0MiA6IDQ4O1xuICAgIC8vIExlYXZlIHJvb20gZm9yIHRoZSBwYXVzZSBidXR0b24gKHNhbWUgc2l6ZSBhcyB0aGlzIHBpbGwpIGluIHRoZSB0b3AtcmlnaHQgY29ybmVyLlxuICAgIGNvbnN0IHJpZ2h0TWFyZ2luID0gKGxheW91dC5jb21wYWN0ID8gMTQgOiAyMCkgKyBwaWxsSCArIDEwO1xuICAgIGNvbnN0IHRvcE1hcmdpbiA9IGxheW91dC5jb21wYWN0ID8gMTIgOiAxNjtcbiAgICBjb25zdCB4ID0gbGF5b3V0LndpZHRoIC0gcmlnaHRNYXJnaW4gLSBwaWxsVztcbiAgICBjb25zdCB5ID0gdG9wTWFyZ2luO1xuXG4gICAgLy8gQ2xlYW4gZnJvc3RlZCB3aGl0ZSBiYWNraW5nIGZvciBjcmlzcCByZWFkYWJpbGl0eSBvdmVyIHNreSBhbmQgY2xvdWRzXG4gICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuOSknO1xuICAgIHRoaXMucm91bmRSZWN0KGN0eCwgeCwgeSwgcGlsbFcsIHBpbGxILCAxNCk7XG4gICAgY3R4LmZpbGwoKTtcblxuICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjMDM2OUExJztcbiAgICBjdHgubGluZVdpZHRoID0gMi41O1xuICAgIHRoaXMucm91bmRSZWN0KGN0eCwgeCwgeSwgcGlsbFcsIHBpbGxILCAxNCk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjMEM0QTZFJztcbiAgICBjdHgudGV4dEFsaWduID0gJ2NlbnRlcic7XG4gICAgY3R4LnRleHRCYXNlbGluZSA9ICdtaWRkbGUnO1xuICAgIGN0eC5maWxsVGV4dCh0ZXh0LCB4ICsgcGlsbFcgLyAyLCB5ICsgcGlsbEggLyAyICsgMSk7XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIGlmIChzdGF0ZS5taWNMZXZlbCAhPT0gbnVsbCkge1xuICAgICAgdGhpcy5kcmF3TWljTGV2ZWxCYXIoeCAtIDEwLCB5LCBwaWxsSCwgc3RhdGUubWljTGV2ZWwpO1xuICAgIH1cbiAgfVxuXG4gIC8qKiBUaW55IHZlcnRpY2FsIG1pYyBsZXZlbCBtZXRlcjsgaXRzIHJpZ2h0IGVkZ2Ugc2l0cyBhdCBgcmlnaHRYYCwgYWxpZ25lZCB3aXRoIHRoZSBzY29yZSBwaWxsLiAqL1xuICBwcml2YXRlIGRyYXdNaWNMZXZlbEJhcihyaWdodFg6IG51bWJlciwgeTogbnVtYmVyLCBoOiBudW1iZXIsIGxldmVsOiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCB7IGN0eCB9ID0gdGhpcztcbiAgICBjb25zdCB3ID0gODtcbiAgICBjb25zdCB4ID0gcmlnaHRYIC0gdztcbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjkpJztcbiAgICB0aGlzLnJvdW5kUmVjdChjdHgsIHgsIHksIHcsIGgsIDQpO1xuICAgIGN0eC5maWxsKCk7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gJyMwMzY5QTEnO1xuICAgIGN0eC5saW5lV2lkdGggPSAyO1xuICAgIHRoaXMucm91bmRSZWN0KGN0eCwgeCwgeSwgdywgaCwgNCk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgY29uc3QgZmlsbEggPSBNYXRoLm1heCgwLCBNYXRoLm1pbigxLCBsZXZlbCkpICogKGggLSA0KTtcbiAgICBpZiAoZmlsbEggPiAwLjUpIHtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBsZXZlbCA+IDAuOSA/ICcjRjU5RTBCJyA6ICcjMjJDNTVFJztcbiAgICAgIHRoaXMucm91bmRSZWN0KGN0eCwgeCArIDIsIHkgKyBoIC0gMiAtIGZpbGxILCB3IC0gNCwgZmlsbEgsIDIpO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9XG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgcm91bmRSZWN0KFxuICAgIGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELFxuICAgIHg6IG51bWJlcixcbiAgICB5OiBudW1iZXIsXG4gICAgdzogbnVtYmVyLFxuICAgIGg6IG51bWJlcixcbiAgICByOiBudW1iZXIsXG4gICk6IHZvaWQge1xuICAgIGNvbnN0IHJhZGl1cyA9IE1hdGgubWluKHIsIHcgLyAyLCBoIC8gMik7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oeCArIHJhZGl1cywgeSk7XG4gICAgY3R4LmFyY1RvKHggKyB3LCB5LCB4ICsgdywgeSArIGgsIHJhZGl1cyk7XG4gICAgY3R4LmFyY1RvKHggKyB3LCB5ICsgaCwgeCwgeSArIGgsIHJhZGl1cyk7XG4gICAgY3R4LmFyY1RvKHgsIHkgKyBoLCB4LCB5LCByYWRpdXMpO1xuICAgIGN0eC5hcmNUbyh4LCB5LCB4ICsgdywgeSwgcmFkaXVzKTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gIH1cbn1cbiIsICJpbXBvcnQgeyBsb2FkU3RhdGUsIHJlZ2lzdGVyQXV0b1NhdmUsIHNhdmVTdGF0ZSB9IGZyb20gJ0BwaWxsb3dmb3J0L3dlYi1raXQvcGxhdGZvcm0nO1xuaW1wb3J0IHsgUGl0Y2hEZXRlY3RvciB9IGZyb20gJy4vcGl0Y2hEZXRlY3Rvcic7XG5pbXBvcnQgeyBjb21wdXRlTGF5b3V0LCBHYW1lUmVuZGVyZXIsIExheW91dE1ldHJpY3MsIHNlbWl0b25lVG9ZLCB5VG9TZW1pdG9uZSB9IGZyb20gJy4vcmVuZGVyZXInO1xuaW1wb3J0IHsgU291bmRNYW5hZ2VyIH0gZnJvbSAnLi9zb3VuZCc7XG5pbXBvcnQge1xuICBCaXJkU3RhdGUsXG4gIENsb3VkLFxuICBERUZBVUxUX1NBVkVEX0RBVEEsXG4gIEdhbWVQdWJsaWNTdGF0ZSxcbiAgR2FtZVNjcmVlbixcbiAgZ2V0T2N0YXZlQnlJZCxcbiAgTWljU3RhdHVzLFxuICBtaWRpVG9Ob3RlTmFtZSxcbiAgT2N0YXZlUmFuZ2UsXG4gIFBpcGUsXG4gIFNhdmVkRGF0YSxcbn0gZnJvbSAnLi90eXBlcyc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgR2FtZVVpQ2FsbGJhY2tzIHtcbiAgb25TdGF0ZUNoYW5nZShzdGF0ZTogR2FtZVB1YmxpY1N0YXRlKTogdm9pZDtcbn1cblxuZXhwb3J0IGNsYXNzIFBpdGNoV2luZ0dhbWUge1xuICBwcml2YXRlIGNhbnZhczogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIHByaXZhdGUgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQ7XG4gIHByaXZhdGUgcmVuZGVyZXI6IEdhbWVSZW5kZXJlcjtcbiAgcHJpdmF0ZSBzb3VuZDogU291bmRNYW5hZ2VyO1xuICBwcml2YXRlIHBpdGNoRGV0ZWN0b3I6IFBpdGNoRGV0ZWN0b3I7XG4gIHByaXZhdGUgY2FsbGJhY2tzOiBHYW1lVWlDYWxsYmFja3M7XG5cbiAgcHJpdmF0ZSBsYXlvdXQ6IExheW91dE1ldHJpY3M7XG4gIHByaXZhdGUgc2NyZWVuOiBHYW1lU2NyZWVuID0gJ3RpdGxlJztcbiAgcHJpdmF0ZSBvY3RhdmU6IE9jdGF2ZVJhbmdlID0gZ2V0T2N0YXZlQnlJZChERUZBVUxUX1NBVkVEX0RBVEEuc2VsZWN0ZWRPY3RhdmVJZCk7XG4gIHByaXZhdGUgc2NvcmUgPSAwO1xuICBwcml2YXRlIGhpZ2hTY29yZSA9IDA7XG4gIHByaXZhdGUgc2hvd05vdGVSYWlsID0gREVGQVVMVF9TQVZFRF9EQVRBLnNob3dOb3RlUmFpbDtcbiAgcHJpdmF0ZSBjbGlja1RvRHJhZyA9IERFRkFVTFRfU0FWRURfREFUQS5jbGlja1RvRHJhZztcbiAgcHJpdmF0ZSBwYXVzZWQgPSBmYWxzZTtcbiAgcHJpdmF0ZSB0aW1lID0gMDtcblxuICBwcml2YXRlIGNvdW50ZG93blRpbWVyID0gMDtcbiAgcHJpdmF0ZSBsYXN0Q291bnRkb3duQmVhdCA9IDA7XG5cbiAgcHJpdmF0ZSBiaXJkOiBCaXJkU3RhdGU7XG4gIHByaXZhdGUgcGlwZXM6IFBpcGVbXSA9IFtdO1xuICBwcml2YXRlIGNsb3VkczogQ2xvdWRbXSA9IFtdO1xuICBwcml2YXRlIG5leHRQaXBlSWQgPSAxO1xuICBwcml2YXRlIGxhc3RQaXBlU2VtaXRvbmUgPSAwO1xuICBwcml2YXRlIHBpcGVTcGF3bkFjY3VtID0gMDtcblxuICBwcml2YXRlIHJhZklkOiBudW1iZXIgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsYXN0RnJhbWVNcyA9IDA7XG4gIHByaXZhdGUgdW5zdWJzY3JpYmVBdXRvU2F2ZTogKCgpID0+IHZvaWQpIHwgbnVsbCA9IG51bGw7XG5cbiAgcHJpdmF0ZSBsYXN0TWljVm9pY2VUaW1lID0gLTEwO1xuICBwcml2YXRlIGN1cnJlbnROb3RlTGFiZWwgPSAnJztcbiAgcHJpdmF0ZSBwb2ludGVyRHJhZ2dpbmcgPSBmYWxzZTtcbiAgcHJpdmF0ZSBhY3RpdmVQb2ludGVySWQ6IG51bWJlciB8IG51bGwgPSBudWxsO1xuXG4gIGNvbnN0cnVjdG9yKGNhbnZhczogSFRNTENhbnZhc0VsZW1lbnQsIGNhbGxiYWNrczogR2FtZVVpQ2FsbGJhY2tzKSB7XG4gICAgdGhpcy5jYW52YXMgPSBjYW52YXM7XG4gICAgY29uc3QgY3R4ID0gY2FudmFzLmdldENvbnRleHQoJzJkJyk7XG4gICAgaWYgKCFjdHgpIHtcbiAgICAgIHRocm93IG5ldyBFcnJvcignQ291bGQgbm90IGluaXRpYWxpemUgMkQgY2FudmFzIGNvbnRleHQnKTtcbiAgICB9XG4gICAgdGhpcy5jdHggPSBjdHg7XG4gICAgdGhpcy5yZW5kZXJlciA9IG5ldyBHYW1lUmVuZGVyZXIoY3R4KTtcbiAgICB0aGlzLnNvdW5kID0gbmV3IFNvdW5kTWFuYWdlcigpO1xuICAgIHRoaXMucGl0Y2hEZXRlY3RvciA9IG5ldyBQaXRjaERldGVjdG9yKCk7XG4gICAgdGhpcy5jYWxsYmFja3MgPSBjYWxsYmFja3M7XG5cbiAgICB0aGlzLmxheW91dCA9IGNvbXB1dGVMYXlvdXQod2luZG93LmlubmVyV2lkdGggfHwgODAwLCB3aW5kb3cuaW5uZXJIZWlnaHQgfHwgNjAwKTtcbiAgICB0aGlzLmJpcmQgPSB0aGlzLmNyZWF0ZUluaXRpYWxCaXJkKCk7XG4gICAgdGhpcy5pbml0Q2xvdWRzKCk7XG4gICAgdGhpcy5yZXNpemUoKTtcbiAgICB0aGlzLmJpbmRJbnB1dHMoKTtcbiAgICB0aGlzLnJlZ2lzdGVyV2luZG93SGFuZGxlKCk7XG4gIH1cblxuICBwdWJsaWMgYXN5bmMgaW5pdCgpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICAvLyBIeWRyYXRlIHBlcnNpc3RlZCBzdGF0ZSBjbGVhbmx5IHZpYSBAcGlsbG93Zm9ydC93ZWIta2l0L3BsYXRmb3JtXG4gICAgY29uc3Qgc2F2ZWQgPSBhd2FpdCBsb2FkU3RhdGU8UGFydGlhbDxTYXZlZERhdGE+PigncGl0Y2hfd2luZ19zYXZlJywgREVGQVVMVF9TQVZFRF9EQVRBKTtcbiAgICBjb25zdCBtZXJnZWQ6IFNhdmVkRGF0YSA9IHtcbiAgICAgIC4uLkRFRkFVTFRfU0FWRURfREFUQSxcbiAgICAgIC4uLihzYXZlZCAmJiB0eXBlb2Ygc2F2ZWQgPT09ICdvYmplY3QnID8gc2F2ZWQgOiB7fSksXG4gICAgfTtcbiAgICB0aGlzLmhpZ2hTY29yZSA9IE51bWJlci5pc0Zpbml0ZShtZXJnZWQuaGlnaFNjb3JlKSAmJiBtZXJnZWQuaGlnaFNjb3JlID49IDAgPyBtZXJnZWQuaGlnaFNjb3JlIDogMDtcbiAgICB0aGlzLm9jdGF2ZSA9IGdldE9jdGF2ZUJ5SWQobWVyZ2VkLnNlbGVjdGVkT2N0YXZlSWQpO1xuICAgIHRoaXMuc2hvd05vdGVSYWlsID0gdHlwZW9mIG1lcmdlZC5zaG93Tm90ZVJhaWwgPT09ICdib29sZWFuJyA/IG1lcmdlZC5zaG93Tm90ZVJhaWwgOiBmYWxzZTtcbiAgICB0aGlzLmNsaWNrVG9EcmFnID0gdHlwZW9mIG1lcmdlZC5jbGlja1RvRHJhZyA9PT0gJ2Jvb2xlYW4nID8gbWVyZ2VkLmNsaWNrVG9EcmFnIDogZmFsc2U7XG5cbiAgICB0aGlzLnVuc3Vic2NyaWJlQXV0b1NhdmUgPSByZWdpc3RlckF1dG9TYXZlKFxuICAgICAgKCkgPT4gKHtcbiAgICAgICAgcGl0Y2hfd2luZ19zYXZlOiB7XG4gICAgICAgICAgc2NoZW1hVmVyc2lvbjogMSxcbiAgICAgICAgICBoaWdoU2NvcmU6IHRoaXMuaGlnaFNjb3JlLFxuICAgICAgICAgIHNlbGVjdGVkT2N0YXZlSWQ6IHRoaXMub2N0YXZlLmlkLFxuICAgICAgICAgIHNob3dOb3RlUmFpbDogdGhpcy5zaG93Tm90ZVJhaWwsXG4gICAgICAgICAgY2xpY2tUb0RyYWc6IHRoaXMuY2xpY2tUb0RyYWcsXG4gICAgICAgIH0gc2F0aXNmaWVzIFNhdmVkRGF0YSxcbiAgICAgIH0pLFxuICAgICAgeyBpbnRlcnZhbE1zOiAxMDAwMCB9LFxuICAgICk7XG5cbiAgICB0aGlzLnBpdGNoRGV0ZWN0b3IuY2hlY2tBdmFpbGFiaWxpdHkoKTtcbiAgICB0aGlzLmN1cnJlbnROb3RlTGFiZWwgPSBtaWRpVG9Ob3RlTmFtZSh0aGlzLm9jdGF2ZS5yb290TWlkaSk7XG4gICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICB0aGlzLnN0YXJ0TG9vcCgpO1xuICB9XG5cbiAgcHJpdmF0ZSBjYW5TdGFydFJ1bigpOiBib29sZWFuIHtcbiAgICByZXR1cm4gdGhpcy5jbGlja1RvRHJhZyB8fCB0aGlzLnBpdGNoRGV0ZWN0b3IuaXNBY3RpdmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgaGFuZGxlTWljU3RhdHVzQ2hhbmdlKCk6IHZvaWQge1xuICAgIGlmIChcbiAgICAgICF0aGlzLmNsaWNrVG9EcmFnICYmXG4gICAgICAhdGhpcy5waXRjaERldGVjdG9yLmlzQWN0aXZlKCkgJiZcbiAgICAgICh0aGlzLnNjcmVlbiA9PT0gJ2NvdW50ZG93bicgfHwgdGhpcy5zY3JlZW4gPT09ICdwbGF5aW5nJylcbiAgICApIHtcbiAgICAgIHRoaXMuc2NyZWVuID0gJ3RpdGxlJztcbiAgICAgIHRoaXMucGlwZXMgPSBbXTtcbiAgICAgIHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSA9IDQ7XG4gICAgfVxuICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gIH1cblxuICBwcml2YXRlIGNyZWF0ZUluaXRpYWxCaXJkKCk6IEJpcmRTdGF0ZSB7XG4gICAgY29uc3Qgc3RhcnRTZW1pID0gNDsgLy8gUGxlYXNhbnQgbWlkLWxvd2VyIHN0YXJ0aW5nIGhlaWdodCBvbiB0aXRsZVxuICAgIHJldHVybiB7XG4gICAgICB4OiB0aGlzLmxheW91dC5iaXJkWCxcbiAgICAgIHk6IHNlbWl0b25lVG9ZKHN0YXJ0U2VtaSwgdGhpcy5sYXlvdXQpLFxuICAgICAgc2VtaXRvbmU6IHN0YXJ0U2VtaSxcbiAgICAgIHRhcmdldFNlbWl0b25lOiBzdGFydFNlbWksXG4gICAgICB2ZWxvY2l0eVk6IDAsXG4gICAgICB3aW5nUGhhc2U6IDAsXG4gICAgICB0aWx0OiAwLFxuICAgICAgc2luZ2luZzogZmFsc2UsXG4gICAgfTtcbiAgfVxuXG4gIHByaXZhdGUgaW5pdENsb3VkcygpOiB2b2lkIHtcbiAgICB0aGlzLmNsb3VkcyA9IFtcbiAgICAgIHsgeDogdGhpcy5sYXlvdXQud2lkdGggKiAwLjE0LCB5RnJhYzogMC4xOCwgc2NhbGU6IDEuMDUsIHNwZWVkOiAxNCwgb3BhY2l0eTogMC44OCwgdmFyaWFudDogMCB9LFxuICAgICAgeyB4OiB0aGlzLmxheW91dC53aWR0aCAqIDAuNDgsIHlGcmFjOiAwLjI4LCBzY2FsZTogMC44Miwgc3BlZWQ6IDEwLCBvcGFjaXR5OiAwLjc4LCB2YXJpYW50OiAxIH0sXG4gICAgICB7IHg6IHRoaXMubGF5b3V0LndpZHRoICogMC44MiwgeUZyYWM6IDAuMTUsIHNjYWxlOiAxLjE4LCBzcGVlZDogMTYsIG9wYWNpdHk6IDAuOSwgdmFyaWFudDogMCB9LFxuICAgICAgeyB4OiB0aGlzLmxheW91dC53aWR0aCAqIDAuMjgsIHlGcmFjOiAwLjYyLCBzY2FsZTogMC43Miwgc3BlZWQ6IDgsIG9wYWNpdHk6IDAuNTgsIHZhcmlhbnQ6IDEgfSxcbiAgICAgIHsgeDogdGhpcy5sYXlvdXQud2lkdGggKiAwLjc0LCB5RnJhYzogMC43Miwgc2NhbGU6IDAuOTIsIHNwZWVkOiAxMiwgb3BhY2l0eTogMC42NSwgdmFyaWFudDogMCB9LFxuICAgIF07XG4gIH1cblxuICBwdWJsaWMgcmVzaXplKCk6IHZvaWQge1xuICAgIGNvbnN0IHdpZHRoID0gTWF0aC5tYXgoMzIwLCB3aW5kb3cuaW5uZXJXaWR0aCk7XG4gICAgY29uc3QgaGVpZ2h0ID0gTWF0aC5tYXgoMjQwLCB3aW5kb3cuaW5uZXJIZWlnaHQpO1xuICAgIGNvbnN0IGRwciA9IE1hdGgubWluKHdpbmRvdy5kZXZpY2VQaXhlbFJhdGlvIHx8IDEsIDIpO1xuXG4gICAgdGhpcy5jYW52YXMud2lkdGggPSBNYXRoLnJvdW5kKHdpZHRoICogZHByKTtcbiAgICB0aGlzLmNhbnZhcy5oZWlnaHQgPSBNYXRoLnJvdW5kKGhlaWdodCAqIGRwcik7XG4gICAgdGhpcy5jYW52YXMuc3R5bGUud2lkdGggPSBgJHt3aWR0aH1weGA7XG4gICAgdGhpcy5jYW52YXMuc3R5bGUuaGVpZ2h0ID0gYCR7aGVpZ2h0fXB4YDtcbiAgICB0aGlzLmN0eC5zZXRUcmFuc2Zvcm0oZHByLCAwLCAwLCBkcHIsIDAsIDApO1xuXG4gICAgdGhpcy5sYXlvdXQgPSBjb21wdXRlTGF5b3V0KHdpZHRoLCBoZWlnaHQpO1xuICAgIHRoaXMuYmlyZC54ID0gdGhpcy5sYXlvdXQuYmlyZFg7XG4gICAgdGhpcy5iaXJkLnkgPSBzZW1pdG9uZVRvWSh0aGlzLmJpcmQuc2VtaXRvbmUsIHRoaXMubGF5b3V0KTtcbiAgfVxuXG4gIHB1YmxpYyBzZWxlY3RPY3RhdmUob2N0YXZlSWQ6IHN0cmluZyk6IHZvaWQge1xuICAgIHRoaXMuc291bmQudW5sb2NrKCk7XG4gICAgdGhpcy5vY3RhdmUgPSBnZXRPY3RhdmVCeUlkKG9jdGF2ZUlkKTtcbiAgICB0aGlzLmN1cnJlbnROb3RlTGFiZWwgPSBtaWRpVG9Ob3RlTmFtZSh0aGlzLm9jdGF2ZS5yb290TWlkaSk7XG4gICAgdGhpcy5zb3VuZC5wbGF5UmVmZXJlbmNlUGl0Y2godGhpcy5vY3RhdmUucm9vdE1pZGksIDAuMzIsIDAuMyk7XG4gICAgdGhpcy5wZXJzaXN0U3RhdGUoKTtcbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICB9XG5cbiAgcHVibGljIHRvZ2dsZVNob3dOb3RlUmFpbCgpOiB2b2lkIHtcbiAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgIHRoaXMuc2hvd05vdGVSYWlsID0gIXRoaXMuc2hvd05vdGVSYWlsO1xuICAgIHRoaXMuc291bmQucGxheVVpVGFwKCk7XG4gICAgdGhpcy5wZXJzaXN0U3RhdGUoKTtcbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgIHRoaXMucmVuZGVyKCk7XG4gIH1cblxuICBwdWJsaWMgdG9nZ2xlQ2xpY2tUb0RyYWcoKTogdm9pZCB7XG4gICAgdGhpcy5zZXRDbGlja1RvRHJhZyghdGhpcy5jbGlja1RvRHJhZywgdHJ1ZSk7XG4gIH1cblxuICBwdWJsaWMgc2V0Q2xpY2tUb0RyYWcoZW5hYmxlZDogYm9vbGVhbiwgcGxheVNvdW5kID0gZmFsc2UpOiB2b2lkIHtcbiAgICBpZiAocGxheVNvdW5kKSB7XG4gICAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgICAgdGhpcy5zb3VuZC5wbGF5VWlUYXAoKTtcbiAgICB9XG4gICAgdGhpcy5jbGlja1RvRHJhZyA9IEJvb2xlYW4oZW5hYmxlZCk7XG4gICAgdGhpcy5wb2ludGVyRHJhZ2dpbmcgPSBmYWxzZTtcbiAgICB0aGlzLmFjdGl2ZVBvaW50ZXJJZCA9IG51bGw7XG4gICAgaWYgKFxuICAgICAgIXRoaXMuY2xpY2tUb0RyYWcgJiZcbiAgICAgICF0aGlzLnBpdGNoRGV0ZWN0b3IuaXNBY3RpdmUoKSAmJlxuICAgICAgKHRoaXMuc2NyZWVuID09PSAnY291bnRkb3duJyB8fCB0aGlzLnNjcmVlbiA9PT0gJ3BsYXlpbmcnKVxuICAgICkge1xuICAgICAgdGhpcy5zY3JlZW4gPSAndGl0bGUnO1xuICAgICAgdGhpcy5waXBlcyA9IFtdO1xuICAgICAgdGhpcy5iaXJkLnRhcmdldFNlbWl0b25lID0gNDtcbiAgICB9XG4gICAgdGhpcy5wZXJzaXN0U3RhdGUoKTtcbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgIHRoaXMucmVuZGVyKCk7XG4gIH1cblxuICBwdWJsaWMgZW5hYmxlTWljKCk6IFByb21pc2U8TWljU3RhdHVzPiB7XG4gICAgLy8gRG8gTk9UIGNyZWF0ZS9yZXN1bWUgYW4gb3V0cHV0LW9ubHkgQXVkaW9Db250ZXh0IGJlZm9yZSBnZXRVc2VyTWVkaWEgKGJyZWFrcyBpT1MgQXVkaW9TZXNzaW9uKVxuICAgIHJldHVybiB0aGlzLnBpdGNoRGV0ZWN0b3IucmVxdWVzdE1pYyhcbiAgICAgICgpID0+IHRoaXMuc291bmQudW5sb2NrKCksXG4gICAgICAoKSA9PiB0aGlzLmhhbmRsZU1pY1N0YXR1c0NoYW5nZSgpLFxuICAgICAgKCkgPT4gdGhpcy5zb3VuZC5zdXNwZW5kKCksXG4gICAgICAoKSA9PiB0aGlzLnNvdW5kLnJlc2V0Q29udGV4dCgpLFxuICAgICk7XG4gIH1cblxuICBwdWJsaWMgZ2V0UGl0Y2hEZXRlY3RvcigpOiBQaXRjaERldGVjdG9yIHtcbiAgICByZXR1cm4gdGhpcy5waXRjaERldGVjdG9yO1xuICB9XG5cbiAgcHVibGljIGFzeW5jIHJldHJ5TWljKCk6IFByb21pc2U8dm9pZD4ge1xuICAgIGF3YWl0IHRoaXMuZW5hYmxlTWljKCk7XG4gIH1cblxuICBwdWJsaWMgYXN5bmMgc3RhcnRSdW4oKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgLy8gR2F0ZSBnYW1lcGxheSBvbiBhbiBhY3RpdmUgbWljcm9waG9uZSB1bmxlc3MgQ2xpY2sgdG8gRHJhZyBkZWJ1ZyBtb2RlIG92ZXJyaWRlcyBpdFxuICAgIGlmICghdGhpcy5jYW5TdGFydFJ1bigpKSB7XG4gICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIHRoaXMuc291bmQudW5sb2NrKCk7XG4gICAgaWYgKCF0aGlzLmNsaWNrVG9EcmFnKSB7XG4gICAgICB0aGlzLnBpdGNoRGV0ZWN0b3IucmVzdW1lQ29udGV4dCgpO1xuICAgIH1cblxuICAgIHRoaXMucGF1c2VkID0gZmFsc2U7XG5cbiAgICAvLyBSZXNldCBydW4gc3RhdGUgaW1tZWRpYXRlbHkgc28gU3RhcnQgQ1RBIGRpc21pc3NlcyB0aGUgdGl0bGUgb3ZlcmxheSBjbGVhbmx5IG9uIGZpcnN0IHRhcFxuICAgIHRoaXMuc2NvcmUgPSAwO1xuICAgIHRoaXMucGlwZXMgPSBbXTtcbiAgICB0aGlzLnBpcGVTcGF3bkFjY3VtID0gMDtcbiAgICB0aGlzLmxhc3RQaXBlU2VtaXRvbmUgPSAwO1xuICAgIHRoaXMuY291bnRkb3duVGltZXIgPSAzLjA7XG4gICAgdGhpcy5sYXN0Q291bnRkb3duQmVhdCA9IDM7XG4gICAgdGhpcy5zY3JlZW4gPSAnY291bnRkb3duJztcbiAgICB0aGlzLnBvaW50ZXJEcmFnZ2luZyA9IGZhbHNlO1xuICAgIHRoaXMuYWN0aXZlUG9pbnRlcklkID0gbnVsbDtcbiAgICB0aGlzLmJpcmQuc2VtaXRvbmUgPSAwO1xuICAgIHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSA9IDA7XG4gICAgdGhpcy5iaXJkLnkgPSBzZW1pdG9uZVRvWSgwLCB0aGlzLmxheW91dCk7XG4gICAgdGhpcy5iaXJkLnRpbHQgPSAwO1xuICAgIHRoaXMuYmlyZC5zaW5naW5nID0gZmFsc2U7XG4gICAgdGhpcy5jdXJyZW50Tm90ZUxhYmVsID0gbWlkaVRvTm90ZU5hbWUodGhpcy5vY3RhdmUucm9vdE1pZGkpO1xuXG4gICAgLy8gUGxheSBiZWF0IDMgcmVmZXJlbmNlIHBpdGNoIGltbWVkaWF0ZWx5IG9uIHN0YXJ0XG4gICAgdGhpcy5zb3VuZC5wbGF5UmVmZXJlbmNlUGl0Y2godGhpcy5vY3RhdmUucm9vdE1pZGksIDAuNSwgMC40NCk7XG4gICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgfVxuXG4gIHB1YmxpYyBnb1RvVGl0bGUoKTogdm9pZCB7XG4gICAgdGhpcy5zb3VuZC51bmxvY2soKTtcbiAgICB0aGlzLnNvdW5kLnBsYXlVaVRhcCgpO1xuICAgIHRoaXMucGF1c2VkID0gZmFsc2U7XG4gICAgdGhpcy5zY3JlZW4gPSAndGl0bGUnO1xuICAgIHRoaXMucGlwZXMgPSBbXTtcbiAgICB0aGlzLnBvaW50ZXJEcmFnZ2luZyA9IGZhbHNlO1xuICAgIHRoaXMuYWN0aXZlUG9pbnRlcklkID0gbnVsbDtcbiAgICB0aGlzLmJpcmQudGFyZ2V0U2VtaXRvbmUgPSA0O1xuICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gIH1cblxuICBwdWJsaWMgc2V0UGl0Y2hTZW1pdG9uZShzZW1pdG9uZTogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3QgY2xhbXBlZCA9IE1hdGgubWF4KDAsIE1hdGgubWluKDEyLCBzZW1pdG9uZSkpO1xuICAgIHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSA9IGNsYW1wZWQ7XG4gICAgdGhpcy5iaXJkLnNpbmdpbmcgPSB0cnVlO1xuICAgIHRoaXMuY3VycmVudE5vdGVMYWJlbCA9IG1pZGlUb05vdGVOYW1lKHRoaXMub2N0YXZlLnJvb3RNaWRpICsgTWF0aC5yb3VuZChjbGFtcGVkKSk7XG4gIH1cblxuICBwdWJsaWMgZ2V0UHVibGljU3RhdGUoKTogR2FtZVB1YmxpY1N0YXRlIHtcbiAgICBjb25zdCB0YXJnZXRQaXBlID0gdGhpcy5nZXROZXh0VGFyZ2V0UGlwZSgpO1xuICAgIGNvbnN0IGNvdW50ZG93blZhbHVlID0gdGhpcy5zY3JlZW4gPT09ICdjb3VudGRvd24nID8gTWF0aC5tYXgoMSwgTWF0aC5jZWlsKHRoaXMuY291bnRkb3duVGltZXIpKSA6IDA7XG4gICAgcmV0dXJuIHtcbiAgICAgIHNjcmVlbjogdGhpcy5zY3JlZW4sXG4gICAgICBzY29yZTogdGhpcy5zY29yZSxcbiAgICAgIGhpZ2hTY29yZTogdGhpcy5oaWdoU2NvcmUsXG4gICAgICBsaXZlczogdGhpcy5zY3JlZW4gPT09ICdnYW1lb3ZlcicgPyAwIDogMSxcbiAgICAgIG9jdGF2ZUlkOiB0aGlzLm9jdGF2ZS5pZCxcbiAgICAgIGNvdW50ZG93blZhbHVlLFxuICAgICAgY3VycmVudE5vdGU6IHRoaXMuY3VycmVudE5vdGVMYWJlbCB8fCBtaWRpVG9Ob3RlTmFtZSh0aGlzLm9jdGF2ZS5yb290TWlkaSArIE1hdGgucm91bmQodGhpcy5iaXJkLnNlbWl0b25lKSksXG4gICAgICB0YXJnZXROb3RlOiB0YXJnZXRQaXBlXG4gICAgICAgID8gbWlkaVRvTm90ZU5hbWUodGhpcy5vY3RhdmUucm9vdE1pZGkgKyB0YXJnZXRQaXBlLnRhcmdldFNlbWl0b25lKVxuICAgICAgICA6IG1pZGlUb05vdGVOYW1lKHRoaXMub2N0YXZlLnJvb3RNaWRpKSxcbiAgICAgIG1pY1N0YXR1czogdGhpcy5waXRjaERldGVjdG9yLmdldFN0YXR1cygpLFxuICAgICAgbWljRXJyb3I6IHRoaXMucGl0Y2hEZXRlY3Rvci5nZXRFcnJvcigpLFxuICAgICAgbWljQmxvY2tSZWFzb246IHRoaXMucGl0Y2hEZXRlY3Rvci5nZXRCbG9ja1JlYXNvbigpLFxuICAgICAgbWljTGV2ZWw6IHRoaXMucGl0Y2hEZXRlY3Rvci5nZXRMZXZlbCgpLFxuICAgICAgc2hvd05vdGVSYWlsOiB0aGlzLnNob3dOb3RlUmFpbCxcbiAgICAgIGNsaWNrVG9EcmFnOiB0aGlzLmNsaWNrVG9EcmFnLFxuICAgICAgcGxheWVyOiB7XG4gICAgICAgIHg6IE1hdGgucm91bmQodGhpcy5iaXJkLngpLFxuICAgICAgICB5OiBNYXRoLnJvdW5kKHRoaXMuYmlyZC55KSxcbiAgICAgICAgc2VtaXRvbmU6IE1hdGgucm91bmQodGhpcy5iaXJkLnNlbWl0b25lICogMTAwKSAvIDEwMCxcbiAgICAgIH0sXG4gICAgfTtcbiAgfVxuXG4gIHB1YmxpYyBzaW0oc2Vjb25kczogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3Qgc3RlcHMgPSBNYXRoLm1heCgxLCBNYXRoLnJvdW5kKHNlY29uZHMgKiA2MCkpO1xuICAgIGNvbnN0IGR0ID0gc2Vjb25kcyAvIHN0ZXBzO1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgc3RlcHM7IGkrKykge1xuICAgICAgdGhpcy51cGRhdGUoZHQpO1xuICAgIH1cbiAgICB0aGlzLnJlbmRlcigpO1xuICB9XG5cbiAgcHVibGljIHBhdXNlKCk6IHZvaWQge1xuICAgIHRoaXMucGF1c2VkID0gdHJ1ZTtcbiAgfVxuXG4gIHB1YmxpYyByZXN1bWUoKTogdm9pZCB7XG4gICAgdGhpcy5wYXVzZWQgPSBmYWxzZTtcbiAgICB0aGlzLmxhc3RGcmFtZU1zID0gcGVyZm9ybWFuY2Uubm93KCk7XG4gIH1cblxuICBwcml2YXRlIGdldE5leHRUYXJnZXRQaXBlKCk6IFBpcGUgfCBudWxsIHtcbiAgICBmb3IgKGNvbnN0IHBpcGUgb2YgdGhpcy5waXBlcykge1xuICAgICAgaWYgKCFwaXBlLmNsZWFyZWQpIHJldHVybiBwaXBlO1xuICAgIH1cbiAgICByZXR1cm4gbnVsbDtcbiAgfVxuXG4gIHByaXZhdGUgZ2V0UGlwZVNwZWVkKCk6IG51bWJlciB7XG4gICAgLy8gQ29uc3RhbnQgY29tZm9ydGFibGUgc2Nyb2xsaW5nIHJhdGUsIHByb3BvcnRpb25hbCB0byB2aWV3cG9ydCBzbyBwbGF5ZXJzIGFsd2F5cyBnZXQgfjMuMnMgcGVyIHBpcGVcbiAgICByZXR1cm4gTWF0aC5tYXgoMTE1LCBNYXRoLm1pbigxODUsIHRoaXMubGF5b3V0LndpZHRoICogMC4yMikpO1xuICB9XG5cbiAgcHJpdmF0ZSBnZXRQaXBlU3BhY2luZygpOiBudW1iZXIge1xuICAgIHJldHVybiBNYXRoLm1heCgyOTAsIE1hdGgubWluKDQ0MCwgdGhpcy5sYXlvdXQud2lkdGggKiAwLjYyKSk7XG4gIH1cblxuICBwcml2YXRlIHNwYXduUGlwZSh4UG9zOiBudW1iZXIpOiB2b2lkIHtcbiAgICBsZXQgdGFyZ2V0U2VtaTogbnVtYmVyO1xuICAgIGlmICh0aGlzLnBpcGVzLmxlbmd0aCA9PT0gMCAmJiB0aGlzLnNjb3JlID09PSAwKSB7XG4gICAgICAvLyBGaXJzdCBwaXBlIHN0YXJ0cyBnZW50bHkgbmVhciB0aGUgYm90dG9tIHRoaXJkIChyb290LCAybmQsIDNyZCwgb3IgNHRoKVxuICAgICAgY29uc3Qgb3BlbmVycyA9IFswLCAyLCA0LCA1XTtcbiAgICAgIHRhcmdldFNlbWkgPSBvcGVuZXJzW01hdGguZmxvb3IoTWF0aC5yYW5kb20oKSAqIG9wZW5lcnMubGVuZ3RoKV07XG4gICAgfSBlbHNlIHtcbiAgICAgIC8vIFBpY2sgYSBtdXNpY2FsIHNlbWl0b25lIGFjcm9zcyAwLi4xMiB0aGF0IGRpZmZlcnMgZnJvbSB0aGUgcHJldmlvdXMgcGlwZVxuICAgICAgLy8gd2hpbGUgYXZvaWRpbmcgZXh0cmVtZSAxMS0xMiBzZW1pdG9uZSBqdW1wcyByaWdodCBhd2F5XG4gICAgICBjb25zdCBtYXhKdW1wID0gdGhpcy5zY29yZSA8IDMgPyA2IDogMTA7XG4gICAgICBjb25zdCBjYW5kaWRhdGVzOiBudW1iZXJbXSA9IFtdO1xuICAgICAgZm9yIChsZXQgcyA9IDA7IHMgPD0gMTI7IHMrKykge1xuICAgICAgICBjb25zdCBkaWZmID0gTWF0aC5hYnMocyAtIHRoaXMubGFzdFBpcGVTZW1pdG9uZSk7XG4gICAgICAgIGlmIChkaWZmID49IDEgJiYgZGlmZiA8PSBtYXhKdW1wKSB7XG4gICAgICAgICAgY2FuZGlkYXRlcy5wdXNoKHMpO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgICB0YXJnZXRTZW1pID1cbiAgICAgICAgY2FuZGlkYXRlcy5sZW5ndGggPiAwXG4gICAgICAgICAgPyBjYW5kaWRhdGVzW01hdGguZmxvb3IoTWF0aC5yYW5kb20oKSAqIGNhbmRpZGF0ZXMubGVuZ3RoKV1cbiAgICAgICAgICA6IE1hdGguZmxvb3IoTWF0aC5yYW5kb20oKSAqIDEzKTtcbiAgICB9XG5cbiAgICB0aGlzLmxhc3RQaXBlU2VtaXRvbmUgPSB0YXJnZXRTZW1pO1xuICAgIHRoaXMucGlwZXMucHVzaCh7XG4gICAgICBpZDogdGhpcy5uZXh0UGlwZUlkKyssXG4gICAgICB4OiB4UG9zLFxuICAgICAgd2lkdGg6IHRoaXMubGF5b3V0LnBpcGVXaWR0aCxcbiAgICAgIHRhcmdldFNlbWl0b25lOiB0YXJnZXRTZW1pLFxuICAgICAgY2xlYXJlZDogZmFsc2UsXG4gICAgfSk7XG4gIH1cblxuICBwcml2YXRlIHVwZGF0ZShkdDogbnVtYmVyKTogdm9pZCB7XG4gICAgdGhpcy50aW1lICs9IGR0O1xuXG4gICAgLy8gMS4gQWx3YXlzIGRyaWZ0IGNsb3VkcyBnZW50bHlcbiAgICBmb3IgKGNvbnN0IGNsb3VkIG9mIHRoaXMuY2xvdWRzKSB7XG4gICAgICBjbG91ZC54IC09IGNsb3VkLnNwZWVkICogZHQ7XG4gICAgICBpZiAoY2xvdWQueCA8IC0xMTApIHtcbiAgICAgICAgY2xvdWQueCA9IHRoaXMubGF5b3V0LndpZHRoICsgMTEwO1xuICAgICAgICBjbG91ZC55RnJhYyA9IDAuMSArIE1hdGgucmFuZG9tKCkgKiAwLjcyO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIDIuIFRpdGxlIGlkbGUgYW5pbWF0aW9uXG4gICAgaWYgKHRoaXMuc2NyZWVuID09PSAndGl0bGUnKSB7XG4gICAgICB0aGlzLmJpcmQud2luZ1BoYXNlICs9IGR0ICogNy41O1xuICAgICAgdGhpcy5iaXJkLnNlbWl0b25lID0gNS41ICsgTWF0aC5zaW4odGhpcy50aW1lICogMi4xKSAqIDAuNDU7XG4gICAgICB0aGlzLmJpcmQueSA9IHNlbWl0b25lVG9ZKHRoaXMuYmlyZC5zZW1pdG9uZSwgdGhpcy5sYXlvdXQpO1xuICAgICAgdGhpcy5iaXJkLnRpbHQgPSBNYXRoLmNvcyh0aGlzLnRpbWUgKiAyLjEpICogMC4wODtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5zY3JlZW4gPT09ICdnYW1lb3ZlcicpIHtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICAvLyAzLiBQcm9jZXNzIHZvY2FsIHBpdGNoIGRldGVjdGlvbiAoc2tpcHBlZCB3aGVuIENsaWNrIHRvIERyYWcgZGVidWcgb3ZlcnJpZGUgaXMgYWN0aXZlKVxuICAgIGlmICghdGhpcy5jbGlja1RvRHJhZykge1xuICAgICAgY29uc3QgcmVhZGluZyA9IHRoaXMucGl0Y2hEZXRlY3Rvci5kZXRlY3QodGhpcy5vY3RhdmUsIHRoaXMudGltZSk7XG4gICAgICBpZiAocmVhZGluZykge1xuICAgICAgICBjb25zdCBjbGFtcGVkU2VtaSA9IE1hdGgubWF4KDAsIE1hdGgubWluKDEyLCByZWFkaW5nLnNlbWl0b25lKSk7XG4gICAgICAgIHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSA9IGNsYW1wZWRTZW1pO1xuICAgICAgICB0aGlzLmJpcmQuc2luZ2luZyA9IHRydWU7XG4gICAgICAgIHRoaXMubGFzdE1pY1ZvaWNlVGltZSA9IHRoaXMudGltZTtcbiAgICAgICAgdGhpcy5jdXJyZW50Tm90ZUxhYmVsID0gbWlkaVRvTm90ZU5hbWUodGhpcy5vY3RhdmUucm9vdE1pZGkgKyBNYXRoLnJvdW5kKGNsYW1wZWRTZW1pKSk7XG4gICAgICB9IGVsc2UgaWYgKHRoaXMudGltZSAtIHRoaXMubGFzdE1pY1ZvaWNlVGltZSA+IDAuMjUpIHtcbiAgICAgICAgdGhpcy5iaXJkLnNpbmdpbmcgPSBmYWxzZTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBTbW9vdGggYmlyZCB2ZXJ0aWNhbCBnbGlkZSB0b3dhcmQgdGFyZ2V0IHNlbWl0b25lXG4gICAgY29uc3QgcHJldlkgPSB0aGlzLmJpcmQueTtcbiAgICBjb25zdCBsZXJwUmF0ZSA9IDEgLSBNYXRoLmV4cCgtMTIuNSAqIGR0KTtcbiAgICB0aGlzLmJpcmQuc2VtaXRvbmUgKz0gKHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSAtIHRoaXMuYmlyZC5zZW1pdG9uZSkgKiBsZXJwUmF0ZTtcbiAgICBjb25zdCBpZGxlQm9iID0gdGhpcy5iaXJkLnNpbmdpbmcgPyAwIDogTWF0aC5zaW4odGhpcy50aW1lICogNC4yKSAqIDIuNTtcbiAgICB0aGlzLmJpcmQueSA9IHNlbWl0b25lVG9ZKHRoaXMuYmlyZC5zZW1pdG9uZSwgdGhpcy5sYXlvdXQpICsgaWRsZUJvYjtcbiAgICB0aGlzLmJpcmQudmVsb2NpdHlZID0gKHRoaXMuYmlyZC55IC0gcHJldlkpIC8gTWF0aC5tYXgoZHQsIDAuMDAxKTtcbiAgICB0aGlzLmJpcmQudGlsdCA9IE1hdGgubWF4KC0wLjM4LCBNYXRoLm1pbigwLjM4LCB0aGlzLmJpcmQudmVsb2NpdHlZICogMC4wMDE0KSk7XG4gICAgdGhpcy5iaXJkLndpbmdQaGFzZSArPSBkdCAqICh0aGlzLmJpcmQuc2luZ2luZyA/IDEyLjUgOiA4LjUpO1xuXG4gICAgLy8gNC4gQ291bnRkb3duIHBoYXNlICgzIC0+IDIgLT4gMSAtPiBwbGF5aW5nKVxuICAgIGlmICh0aGlzLnNjcmVlbiA9PT0gJ2NvdW50ZG93bicpIHtcbiAgICAgIHRoaXMuY291bnRkb3duVGltZXIgLT0gZHQ7XG4gICAgICBjb25zdCBiZWF0ID0gTWF0aC5jZWlsKHRoaXMuY291bnRkb3duVGltZXIpO1xuICAgICAgaWYgKGJlYXQgPCB0aGlzLmxhc3RDb3VudGRvd25CZWF0ICYmIGJlYXQgPj0gMSkge1xuICAgICAgICB0aGlzLmxhc3RDb3VudGRvd25CZWF0ID0gYmVhdDtcbiAgICAgICAgdGhpcy5zb3VuZC5wbGF5UmVmZXJlbmNlUGl0Y2godGhpcy5vY3RhdmUucm9vdE1pZGksIDAuNSwgMC40NCk7XG4gICAgICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gICAgICB9XG5cbiAgICAgIGlmICh0aGlzLmNvdW50ZG93blRpbWVyIDw9IDApIHtcbiAgICAgICAgdGhpcy5zY3JlZW4gPSAncGxheWluZyc7XG4gICAgICAgIHRoaXMuY291bnRkb3duVGltZXIgPSAwO1xuICAgICAgICB0aGlzLnNwYXduUGlwZSh0aGlzLmxheW91dC53aWR0aCArIDYwKTtcbiAgICAgICAgdGhpcy5waXBlU3Bhd25BY2N1bSA9IDA7XG4gICAgICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgLy8gNS4gUGxheWluZyBwaGFzZTogc2Nyb2xsIHBpcGVzLCBjaGVjayBjb2xsaXNpb25zICYgY2xlYXJzXG4gICAgY29uc3Qgc3BlZWQgPSB0aGlzLmdldFBpcGVTcGVlZCgpO1xuICAgIGNvbnN0IHNwYWNpbmcgPSB0aGlzLmdldFBpcGVTcGFjaW5nKCk7XG5cbiAgICB0aGlzLnBpcGVTcGF3bkFjY3VtICs9IHNwZWVkICogZHQ7XG4gICAgaWYgKHRoaXMucGlwZVNwYXduQWNjdW0gPj0gc3BhY2luZykge1xuICAgICAgdGhpcy5waXBlU3Bhd25BY2N1bSAtPSBzcGFjaW5nO1xuICAgICAgdGhpcy5zcGF3blBpcGUodGhpcy5sYXlvdXQud2lkdGggKyA0MCk7XG4gICAgfVxuXG4gICAgbGV0IHN0YXRlQ2hhbmdlZCA9IGZhbHNlO1xuICAgIGNvbnN0IGJpcmRSID0gdGhpcy5sYXlvdXQuYmlyZEhpdFJhZGl1cztcblxuICAgIGZvciAoY29uc3QgcGlwZSBvZiB0aGlzLnBpcGVzKSB7XG4gICAgICBwaXBlLnggLT0gc3BlZWQgKiBkdDtcblxuICAgICAgY29uc3QgZ2FwQ2VudGVyWSA9IHNlbWl0b25lVG9ZKHBpcGUudGFyZ2V0U2VtaXRvbmUsIHRoaXMubGF5b3V0KTtcbiAgICAgIGNvbnN0IGdhcFRvcCA9IGdhcENlbnRlclkgLSB0aGlzLmxheW91dC5nYXBIYWxmSGVpZ2h0O1xuICAgICAgY29uc3QgZ2FwQm90dG9tID0gZ2FwQ2VudGVyWSArIHRoaXMubGF5b3V0LmdhcEhhbGZIZWlnaHQ7XG5cbiAgICAgIC8vIENpcmNsZSB2cyB0b3AvYm90dG9tIHBpcGUgQUFCQiBjb2xsaXNpb24gY2hlY2tcbiAgICAgIGNvbnN0IGhvcml6T3ZlcmxhcCA9XG4gICAgICAgIHRoaXMuYmlyZC54ICsgYmlyZFIgPiBwaXBlLnggJiYgdGhpcy5iaXJkLnggLSBiaXJkUiA8IHBpcGUueCArIHBpcGUud2lkdGg7XG5cbiAgICAgIGlmIChob3Jpek92ZXJsYXApIHtcbiAgICAgICAgaWYgKHRoaXMuYmlyZC55IC0gYmlyZFIgPCBnYXBUb3AgfHwgdGhpcy5iaXJkLnkgKyBiaXJkUiA+IGdhcEJvdHRvbSkge1xuICAgICAgICAgIHRoaXMudHJpZ2dlckdhbWVPdmVyKCk7XG4gICAgICAgICAgcmV0dXJuO1xuICAgICAgICB9XG4gICAgICB9XG5cbiAgICAgIC8vIENsZWFuIHBpcGUgY2xlYXI6IGJpcmQgY2VudGVyIHBhc3NlcyBwaXBlIHJpZ2h0IGVkZ2UgLT4gdHVybiBncmVlbiAmIGluY3JlbWVudCBzY29yZSBieSAxXG4gICAgICAvLyBQZXIgc3BlYzogbm8gZXh0cmEgYXVkaW8gb3IgdmlzdWFsIGZsb3VyaXNoZXMgb24gcGlwZSBjbGVhclxuICAgICAgaWYgKCFwaXBlLmNsZWFyZWQgJiYgdGhpcy5iaXJkLnggLSBiaXJkUiA+IHBpcGUueCArIHBpcGUud2lkdGgpIHtcbiAgICAgICAgcGlwZS5jbGVhcmVkID0gdHJ1ZTtcbiAgICAgICAgdGhpcy5zY29yZSArPSAxO1xuICAgICAgICBpZiAodGhpcy5zY29yZSA+IHRoaXMuaGlnaFNjb3JlKSB7XG4gICAgICAgICAgdGhpcy5oaWdoU2NvcmUgPSB0aGlzLnNjb3JlO1xuICAgICAgICAgIHRoaXMucGVyc2lzdFN0YXRlKCk7XG4gICAgICAgIH1cbiAgICAgICAgc3RhdGVDaGFuZ2VkID0gdHJ1ZTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBDdWxsIG9mZi1zY3JlZW4gcGlwZXNcbiAgICBpZiAodGhpcy5waXBlcy5sZW5ndGggPiAwICYmIHRoaXMucGlwZXNbMF0ueCArIHRoaXMucGlwZXNbMF0ud2lkdGggPCAtNDApIHtcbiAgICAgIHRoaXMucGlwZXMuc2hpZnQoKTtcbiAgICB9XG5cbiAgICBpZiAoc3RhdGVDaGFuZ2VkKSB7XG4gICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgdHJpZ2dlckdhbWVPdmVyKCk6IHZvaWQge1xuICAgIHRoaXMuc2NyZWVuID0gJ2dhbWVvdmVyJztcbiAgICB0aGlzLnBvaW50ZXJEcmFnZ2luZyA9IGZhbHNlO1xuICAgIHRoaXMuYWN0aXZlUG9pbnRlcklkID0gbnVsbDtcbiAgICB0aGlzLmJpcmQuc2luZ2luZyA9IGZhbHNlO1xuICAgIHRoaXMuc291bmQucGxheUdhbWVPdmVyKCk7XG4gICAgaWYgKHRoaXMuc2NvcmUgPiB0aGlzLmhpZ2hTY29yZSkge1xuICAgICAgdGhpcy5oaWdoU2NvcmUgPSB0aGlzLnNjb3JlO1xuICAgIH1cbiAgICB0aGlzLnBlcnNpc3RTdGF0ZSgpO1xuICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gIH1cblxuICBwcml2YXRlIHBlcnNpc3RTdGF0ZSgpOiB2b2lkIHtcbiAgICB2b2lkIHNhdmVTdGF0ZTxTYXZlZERhdGE+KCdwaXRjaF93aW5nX3NhdmUnLCB7XG4gICAgICBzY2hlbWFWZXJzaW9uOiAxLFxuICAgICAgaGlnaFNjb3JlOiB0aGlzLmhpZ2hTY29yZSxcbiAgICAgIHNlbGVjdGVkT2N0YXZlSWQ6IHRoaXMub2N0YXZlLmlkLFxuICAgICAgc2hvd05vdGVSYWlsOiB0aGlzLnNob3dOb3RlUmFpbCxcbiAgICAgIGNsaWNrVG9EcmFnOiB0aGlzLmNsaWNrVG9EcmFnLFxuICAgIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSByZW5kZXIoKTogdm9pZCB7XG4gICAgY29uc3QgY291bnRkb3duVmFsdWUgPSB0aGlzLnNjcmVlbiA9PT0gJ2NvdW50ZG93bicgPyBNYXRoLm1heCgxLCBNYXRoLmNlaWwodGhpcy5jb3VudGRvd25UaW1lcikpIDogMDtcbiAgICBjb25zdCBjb3VudGRvd25GcmFjID1cbiAgICAgIHRoaXMuc2NyZWVuID09PSAnY291bnRkb3duJyA/IDEgLSAodGhpcy5jb3VudGRvd25UaW1lciAtIE1hdGguZmxvb3IodGhpcy5jb3VudGRvd25UaW1lcikpIDogMDtcblxuICAgIHRoaXMucmVuZGVyZXIucmVuZGVyKHtcbiAgICAgIHNjcmVlbjogdGhpcy5zY3JlZW4sXG4gICAgICBsYXlvdXQ6IHRoaXMubGF5b3V0LFxuICAgICAgb2N0YXZlOiB0aGlzLm9jdGF2ZSxcbiAgICAgIGJpcmQ6IHRoaXMuYmlyZCxcbiAgICAgIHBpcGVzOiB0aGlzLnBpcGVzLFxuICAgICAgY2xvdWRzOiB0aGlzLmNsb3VkcyxcbiAgICAgIHNjb3JlOiB0aGlzLnNjb3JlLFxuICAgICAgY291bnRkb3duVmFsdWUsXG4gICAgICBjb3VudGRvd25GcmFjLFxuICAgICAgY3VycmVudE5vdGU6IHRoaXMuY3VycmVudE5vdGVMYWJlbCxcbiAgICAgIHRhcmdldFBpcGU6IHRoaXMuZ2V0TmV4dFRhcmdldFBpcGUoKSxcbiAgICAgIHNob3dOb3RlUmFpbDogdGhpcy5zaG93Tm90ZVJhaWwsXG4gICAgICB0aW1lOiB0aGlzLnRpbWUsXG4gICAgICBtaWNMZXZlbDogdGhpcy5jbGlja1RvRHJhZyA/IG51bGwgOiB0aGlzLnBpdGNoRGV0ZWN0b3IuaXNBY3RpdmUoKSA/IHRoaXMucGl0Y2hEZXRlY3Rvci5nZXRMZXZlbCgpIDogbnVsbCxcbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgc3RhcnRMb29wKCk6IHZvaWQge1xuICAgIHRoaXMubGFzdEZyYW1lTXMgPSBwZXJmb3JtYW5jZS5ub3coKTtcbiAgICBjb25zdCB0aWNrID0gKG5vd01zOiBudW1iZXIpID0+IHtcbiAgICAgIHRoaXMucmFmSWQgPSByZXF1ZXN0QW5pbWF0aW9uRnJhbWUodGljayk7XG4gICAgICBpZiAodGhpcy5wYXVzZWQpIHJldHVybjtcbiAgICAgIGNvbnN0IGR0ID0gTWF0aC5taW4oMC4wNSwgTWF0aC5tYXgoMC4wMDEsIChub3dNcyAtIHRoaXMubGFzdEZyYW1lTXMpIC8gMTAwMCkpO1xuICAgICAgdGhpcy5sYXN0RnJhbWVNcyA9IG5vd01zO1xuICAgICAgdGhpcy51cGRhdGUoZHQpO1xuICAgICAgdGhpcy5yZW5kZXIoKTtcbiAgICB9O1xuICAgIHRoaXMucmFmSWQgPSByZXF1ZXN0QW5pbWF0aW9uRnJhbWUodGljayk7XG4gIH1cblxuICBwcml2YXRlIGFwcGx5UG9pbnRlckRyYWdZKGNsaWVudFk6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IHJlY3QgPSB0aGlzLmNhbnZhcy5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTtcbiAgICBjb25zdCBsb2NhbFkgPSBjbGllbnRZIC0gcmVjdC50b3A7XG4gICAgY29uc3Qgc2VtaSA9IHlUb1NlbWl0b25lKGxvY2FsWSwgdGhpcy5sYXlvdXQpO1xuICAgIHRoaXMuYmlyZC50YXJnZXRTZW1pdG9uZSA9IHNlbWk7XG4gICAgdGhpcy5iaXJkLnNpbmdpbmcgPSB0cnVlO1xuICAgIHRoaXMuY3VycmVudE5vdGVMYWJlbCA9IG1pZGlUb05vdGVOYW1lKHRoaXMub2N0YXZlLnJvb3RNaWRpICsgTWF0aC5yb3VuZChzZW1pKSk7XG4gIH1cblxuICBwcml2YXRlIGJpbmRJbnB1dHMoKTogdm9pZCB7XG4gICAgLy8gQWxsb3cgU3BhY2UvRW50ZXIgdG8gc3RhcnQgb3IgcmVzdGFydCB3aGVuIG1pYyBpcyBhY3RpdmUgb3IgQ2xpY2sgdG8gRHJhZyBvdmVycmlkZSBpcyBPTlxuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdrZXlkb3duJywgKGUpID0+IHtcbiAgICAgIGlmIChlLmNvZGUgPT09ICdTcGFjZScgfHwgZS5jb2RlID09PSAnRW50ZXInKSB7XG4gICAgICAgIGlmICgodGhpcy5zY3JlZW4gPT09ICd0aXRsZScgfHwgdGhpcy5zY3JlZW4gPT09ICdnYW1lb3ZlcicpICYmIHRoaXMuY2FuU3RhcnRSdW4oKSkge1xuICAgICAgICAgIGUucHJldmVudERlZmF1bHQoKTtcbiAgICAgICAgICB2b2lkIHRoaXMuc3RhcnRSdW4oKTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH0pO1xuXG4gICAgLy8gQ2xpY2svdG91Y2ggYW5kIGRyYWcgdmVydGljYWxseSBvbiBjYW52YXMgd2hlbiBDbGljayB0byBEcmFnIGRlYnVnIG1vZGUgaXMgT05cbiAgICB0aGlzLmNhbnZhcy5hZGRFdmVudExpc3RlbmVyKCdwb2ludGVyZG93bicsIChlKSA9PiB7XG4gICAgICBpZiAoIXRoaXMuY2xpY2tUb0RyYWcgfHwgdGhpcy5wYXVzZWQpIHJldHVybjtcbiAgICAgIGlmICh0aGlzLnNjcmVlbiAhPT0gJ2NvdW50ZG93bicgJiYgdGhpcy5zY3JlZW4gIT09ICdwbGF5aW5nJykgcmV0dXJuO1xuICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgdGhpcy5wb2ludGVyRHJhZ2dpbmcgPSB0cnVlO1xuICAgICAgdGhpcy5hY3RpdmVQb2ludGVySWQgPSBlLnBvaW50ZXJJZDtcbiAgICAgIHRyeSB7XG4gICAgICAgIHRoaXMuY2FudmFzLnNldFBvaW50ZXJDYXB0dXJlKGUucG9pbnRlcklkKTtcbiAgICAgIH0gY2F0Y2gge31cbiAgICAgIHRoaXMuYXBwbHlQb2ludGVyRHJhZ1koZS5jbGllbnRZKTtcbiAgICB9KTtcblxuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJtb3ZlJywgKGUpID0+IHtcbiAgICAgIGlmICghdGhpcy5jbGlja1RvRHJhZyB8fCAhdGhpcy5wb2ludGVyRHJhZ2dpbmcgfHwgdGhpcy5wYXVzZWQpIHJldHVybjtcbiAgICAgIGlmICh0aGlzLmFjdGl2ZVBvaW50ZXJJZCAhPT0gbnVsbCAmJiBlLnBvaW50ZXJJZCAhPT0gdGhpcy5hY3RpdmVQb2ludGVySWQpIHJldHVybjtcbiAgICAgIGlmICh0aGlzLnNjcmVlbiAhPT0gJ2NvdW50ZG93bicgJiYgdGhpcy5zY3JlZW4gIT09ICdwbGF5aW5nJykgcmV0dXJuO1xuICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgdGhpcy5hcHBseVBvaW50ZXJEcmFnWShlLmNsaWVudFkpO1xuICAgIH0pO1xuXG4gICAgY29uc3QgZW5kRHJhZyA9IChlOiBQb2ludGVyRXZlbnQpID0+IHtcbiAgICAgIGlmICh0aGlzLmFjdGl2ZVBvaW50ZXJJZCAhPT0gbnVsbCAmJiBlLnBvaW50ZXJJZCAhPT0gdGhpcy5hY3RpdmVQb2ludGVySWQpIHJldHVybjtcbiAgICAgIHRoaXMucG9pbnRlckRyYWdnaW5nID0gZmFsc2U7XG4gICAgICB0aGlzLmFjdGl2ZVBvaW50ZXJJZCA9IG51bGw7XG4gICAgICBpZiAodGhpcy5jbGlja1RvRHJhZykge1xuICAgICAgICB0aGlzLmJpcmQuc2luZ2luZyA9IGZhbHNlO1xuICAgICAgfVxuICAgIH07XG5cbiAgICB0aGlzLmNhbnZhcy5hZGRFdmVudExpc3RlbmVyKCdwb2ludGVydXAnLCBlbmREcmFnKTtcbiAgICB0aGlzLmNhbnZhcy5hZGRFdmVudExpc3RlbmVyKCdwb2ludGVyY2FuY2VsJywgZW5kRHJhZyk7XG5cbiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigncmVzaXplJywgKCkgPT4gdGhpcy5yZXNpemUoKSk7XG4gIH1cblxuICBwcml2YXRlIGVtaXRTdGF0ZSgpOiB2b2lkIHtcbiAgICB0aGlzLmNhbGxiYWNrcy5vblN0YXRlQ2hhbmdlKHRoaXMuZ2V0UHVibGljU3RhdGUoKSk7XG4gIH1cblxuICBwcml2YXRlIHJlZ2lzdGVyV2luZG93SGFuZGxlKCk6IHZvaWQge1xuICAgIGNvbnN0IHNlbGYgPSB0aGlzO1xuICAgIHdpbmRvdy5nYW1lID0ge1xuICAgICAgZ2V0IHN0YXRlKCkge1xuICAgICAgICByZXR1cm4gc2VsZi5nZXRQdWJsaWNTdGF0ZSgpO1xuICAgICAgfSxcbiAgICAgIHNpbShzZWNvbmRzOiBudW1iZXIpIHtcbiAgICAgICAgc2VsZi5zaW0oc2Vjb25kcyk7XG4gICAgICB9LFxuICAgICAgc2V0UGl0Y2hTZW1pdG9uZShzZW1pdG9uZTogbnVtYmVyKSB7XG4gICAgICAgIHNlbGYuc2V0UGl0Y2hTZW1pdG9uZShzZW1pdG9uZSk7XG4gICAgICB9LFxuICAgICAgc2V0Q2xpY2tUb0RyYWcoZW5hYmxlZDogYm9vbGVhbikge1xuICAgICAgICBzZWxmLnNldENsaWNrVG9EcmFnKGVuYWJsZWQpO1xuICAgICAgfSxcbiAgICAgIHN0YXJ0R2FtZSgpIHtcbiAgICAgICAgdm9pZCBzZWxmLnN0YXJ0UnVuKCk7XG4gICAgICB9LFxuICAgICAgcGF1c2UoKSB7XG4gICAgICAgIHNlbGYucGF1c2UoKTtcbiAgICAgIH0sXG4gICAgICByZXN1bWUoKSB7XG4gICAgICAgIHNlbGYucmVzdW1lKCk7XG4gICAgICB9LFxuICAgIH07XG4gIH1cblxuICBwdWJsaWMgZGlzcG9zZSgpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5yYWZJZCAhPT0gbnVsbCkge1xuICAgICAgY2FuY2VsQW5pbWF0aW9uRnJhbWUodGhpcy5yYWZJZCk7XG4gICAgICB0aGlzLnJhZklkID0gbnVsbDtcbiAgICB9XG4gICAgdGhpcy51bnN1YnNjcmliZUF1dG9TYXZlPy4oKTtcbiAgICB0aGlzLnBpdGNoRGV0ZWN0b3IuZGlzcG9zZSgpO1xuICAgIHRoaXMuc291bmQuZGlzcG9zZSgpO1xuICB9XG59XG4iLCAiaW1wb3J0IHsgUGl0Y2hEZXRlY3RvciB9IGZyb20gJy4vcGl0Y2hEZXRlY3Rvcic7XG5pbXBvcnQgeyBtaWRpVG9Ob3RlTmFtZSwgT2N0YXZlUmFuZ2UsIFBpdGNoUmVhZGluZyB9IGZyb20gJy4vdHlwZXMnO1xuXG4vLyBXaWRlIGRldGVjdGlvbiByYW5nZSAoQzJcdTIwMTNDNikuIFRoZSBnYW1lIGlzIGEgbmFycm93ZXIgc3BlY2lhbCBjYXNlIG9mIHRoaXMuXG5jb25zdCBURVNUX1JBTkdFOiBPY3RhdmVSYW5nZSA9IHtcbiAgaWQ6ICd0ZXN0JyxcbiAgbGFiZWw6ICdDMlx1MjAxM0M2JyxcbiAgcm9vdE1pZGk6IDM2LFxuICB0b3BNaWRpOiA4NCxcbiAgdm9pY2VIaW50OiAnVGVzdCcsXG59O1xuXG5jb25zdCBUUkFDRV9TRUNPTkRTID0gNjtcbi8vIFRyYWNlIG9wYWNpdHkgcmVhY2hlcyAxIG9uY2UgY2xhcml0eSBoYXMgc3RheWVkID49IENMQVJJVFlfSElHSCBmb3IgU1VTVEFJTl9TRUMuXG5jb25zdCBDTEFSSVRZX0hJR0ggPSAwLjk7XG5jb25zdCBTVVNUQUlOX1NFQyA9IDAuMDU7XG5jb25zdCBNSU5fT1BBQ0lUWSA9IDAuMjtcbmNvbnN0IE1BUkdJTl9QWCA9IDM0OyAvLyByaWdodCBtYXJnaW4gcmVzZXJ2ZWQgZm9yIHRoZSBiaXJkIGRvdFxuXG4vLyBNaXJyb3JzIFBpdGNoV2luZ0dhbWUudXBkYXRlKCkgKGdsaWRlLCBob2xkLCBzaW5naW5nIHN0YXRlKSBvbiBhYnNvbHV0ZSBwaXRjaCwgd2l0aCBubyBvY3RhdmUgY2xhbXAuXG5jb25zdCBCSVJEX0xFUlBfUkFURSA9IDEyLjU7XG5jb25zdCBCSVJEX1NJTkdJTkdfSE9MRF9TRUMgPSAwLjI1O1xuY29uc3QgQklSRF9NSU5fRFQgPSAwLjAwMTtcbmNvbnN0IEJJUkRfTUFYX0RUID0gMC4wNTtcbmNvbnN0IFRSQUNFX0xPVyA9IDQ4OyAvLyBDM1xuY29uc3QgVFJBQ0VfSElHSCA9IDgxOyAvLyBBNVxuXG5pbnRlcmZhY2UgVHJhY2VTYW1wbGUge1xuICB0OiBudW1iZXI7XG4gIG1pZGk6IG51bWJlciB8IG51bGw7XG4gIG9wYWNpdHk6IG51bWJlcjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBQaXRjaFRlc3RlckVsZW1lbnRzIHtcbiAgbm90ZUVsOiBIVE1MRWxlbWVudDtcbiAgaHpFbDogSFRNTEVsZW1lbnQ7XG4gIGxldmVsRmlsbDogSFRNTEVsZW1lbnQ7XG4gIGNsYXJpdHlGaWxsOiBIVE1MRWxlbWVudDtcbiAgdHVuZU5lZWRsZTogSFRNTEVsZW1lbnQ7XG4gIGNhbnZhczogSFRNTENhbnZhc0VsZW1lbnQ7XG59XG5cbi8qKiBMaXZlIHJlYWRvdXQgb2Ygd2hhdCB0aGUgcGl0Y2ggZGV0ZWN0b3IgaGVhcnM6IG5vdGUsIEh6LCBjZW50cywgY2xhcml0eSwgbGV2ZWwgYW5kIGEgdHJhY2UuICovXG5leHBvcnQgY2xhc3MgUGl0Y2hUZXN0ZXIge1xuICBwcml2YXRlIHJhZiA9IDA7XG4gIHByaXZhdGUgc2FtcGxlczogVHJhY2VTYW1wbGVbXSA9IFtdO1xuICBwcml2YXRlIGhpZ2hTaW5jZTogbnVtYmVyIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgbGFzdEZyYW1lVCA9IDA7XG4gIHByaXZhdGUgYmlyZDogeyBtaWRpOiBudW1iZXIgfCBudWxsOyB0YXJnZXQ6IG51bWJlcjsgc2luZ2luZzogYm9vbGVhbjsgbGFzdFZvaWNlVDogbnVtYmVyIH0gPSB7XG4gICAgbWlkaTogbnVsbCxcbiAgICB0YXJnZXQ6IDAsXG4gICAgc2luZ2luZzogZmFsc2UsXG4gICAgbGFzdFZvaWNlVDogLTEwLFxuICB9O1xuXG4gIC8vIE5vdGUgbmFtZSBpcyBzcGxpdCBpbnRvIGZpeGVkLXdpZHRoIHNsb3RzIChsZXR0ZXIsIGFjY2lkZW50YWwsIG9jdGF2ZSkgc28gdGhlIGxheW91dCBuZXZlciBzaGlmdHMuXG4gIHByaXZhdGUgcmVhZG9ubHkgbGV0dGVyRWwgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7XG4gIHByaXZhdGUgcmVhZG9ubHkgYWNjaWRlbnRhbEVsID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO1xuICBwcml2YXRlIHJlYWRvbmx5IG9jdGF2ZUVsID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO1xuXG4gIGNvbnN0cnVjdG9yKFxuICAgIHByaXZhdGUgcmVhZG9ubHkgZGV0ZWN0b3I6IFBpdGNoRGV0ZWN0b3IsXG4gICAgcHJpdmF0ZSByZWFkb25seSBlbHM6IFBpdGNoVGVzdGVyRWxlbWVudHMsXG4gICkge1xuICAgIGZvciAoY29uc3QgW2VsLCBjbHNdIG9mIFtcbiAgICAgIFt0aGlzLmxldHRlckVsLCAncHQtc2xvdCBwdC1zbG90LWxldHRlciddLFxuICAgICAgW3RoaXMuYWNjaWRlbnRhbEVsLCAncHQtc2xvdCBwdC1zbG90LWFjYyddLFxuICAgICAgW3RoaXMub2N0YXZlRWwsICdwdC1zbG90IHB0LXNsb3Qtb2N0J10sXG4gICAgXSBhcyBjb25zdCkge1xuICAgICAgZWwuY2xhc3NOYW1lID0gY2xzO1xuICAgICAgZWxzLm5vdGVFbC5hcHBlbmRDaGlsZChlbCk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBzZXROb3RlKG1pZGk6IG51bWJlciB8IG51bGwpOiB2b2lkIHtcbiAgICBjb25zdCBtID0gbWlkaSA9PT0gbnVsbCA/IG51bGwgOiAvXihbQS1HXSkoIz8pKC0/XFxkKykkLy5leGVjKG1pZGlUb05vdGVOYW1lKG1pZGkpKTtcbiAgICB0aGlzLmxldHRlckVsLnRleHRDb250ZW50ID0gbSA/IG1bMV0gOiAnXHUyMDEzJztcbiAgICB0aGlzLmFjY2lkZW50YWxFbC50ZXh0Q29udGVudCA9IG0gPyBtWzJdIDogJyc7XG4gICAgdGhpcy5vY3RhdmVFbC50ZXh0Q29udGVudCA9IG0gPyBtWzNdIDogJyc7XG4gIH1cblxuICAvLyBGaXhlZC13aWR0aCBcIjEwNDYuNSBIelwiIChyaWdodC1hbGlnbmVkIGluIGEgbW9ub3NwYWNlIGZvbnQpIHNvIGRpZ2l0cyBkb24ndCBqdW1wIGFyb3VuZC5cbiAgcHJpdmF0ZSBzZXRIeihoejogbnVtYmVyIHwgbnVsbCk6IHZvaWQge1xuICAgIHRoaXMuZWxzLmh6RWwudGV4dENvbnRlbnQgPSBgJHsoaHogPT09IG51bGwgPyAnXHUyMDEzJyA6IGh6LnRvRml4ZWQoMSkpLnBhZFN0YXJ0KDYpfSBIemA7XG4gIH1cblxuICBwdWJsaWMgaXNSdW5uaW5nKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLnJhZiAhPT0gMDtcbiAgfVxuXG4gIHB1YmxpYyBzdGFydCgpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5yYWYpIHJldHVybjtcbiAgICB0aGlzLnNhbXBsZXMgPSBbXTtcbiAgICB0aGlzLmhpZ2hTaW5jZSA9IG51bGw7XG4gICAgdGhpcy5sYXN0RnJhbWVUID0gcGVyZm9ybWFuY2Uubm93KCkgLyAxMDAwO1xuICAgIHRoaXMuYmlyZCA9IHsgbWlkaTogbnVsbCwgdGFyZ2V0OiAwLCBzaW5naW5nOiBmYWxzZSwgbGFzdFZvaWNlVDogLTEwIH07XG4gICAgY29uc3QgdGljayA9ICgpID0+IHtcbiAgICAgIHRoaXMucmFmID0gcmVxdWVzdEFuaW1hdGlvbkZyYW1lKHRpY2spO1xuICAgICAgdGhpcy5mcmFtZShwZXJmb3JtYW5jZS5ub3coKSAvIDEwMDApO1xuICAgIH07XG4gICAgdGhpcy5yYWYgPSByZXF1ZXN0QW5pbWF0aW9uRnJhbWUodGljayk7XG4gIH1cblxuICBwdWJsaWMgc3RvcCgpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5yYWYpIGNhbmNlbEFuaW1hdGlvbkZyYW1lKHRoaXMucmFmKTtcbiAgICB0aGlzLnJhZiA9IDA7XG4gICAgdGhpcy5zYW1wbGVzID0gW107XG4gICAgdGhpcy5oaWdoU2luY2UgPSBudWxsO1xuICAgIHRoaXMuc2hvd0lkbGUoKTtcbiAgICB0aGlzLmRyYXdUcmFjZSgwKTtcbiAgfVxuXG4gIHB1YmxpYyBzaG93SWRsZSgpOiB2b2lkIHtcbiAgICB0aGlzLnNldE5vdGUobnVsbCk7XG4gICAgdGhpcy5zZXRIeihudWxsKTtcbiAgICB0aGlzLmVscy5sZXZlbEZpbGwuc3R5bGUud2lkdGggPSAnMCUnO1xuICAgIHRoaXMuZWxzLmNsYXJpdHlGaWxsLnN0eWxlLndpZHRoID0gJzAlJztcbiAgICB0aGlzLmVscy50dW5lTmVlZGxlLnN0eWxlLmxlZnQgPSAnNTAlJztcbiAgfVxuXG4gIHByaXZhdGUgc3RlcEJpcmQocmVhZGluZzogUGl0Y2hSZWFkaW5nIHwgbnVsbCwgbm93OiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCBkdCA9IE1hdGgubWluKEJJUkRfTUFYX0RULCBNYXRoLm1heChCSVJEX01JTl9EVCwgbm93IC0gdGhpcy5sYXN0RnJhbWVUKSk7XG4gICAgdGhpcy5sYXN0RnJhbWVUID0gbm93O1xuICAgIGNvbnN0IGIgPSB0aGlzLmJpcmQ7XG4gICAgaWYgKHJlYWRpbmcpIHtcbiAgICAgIGIudGFyZ2V0ID0gcmVhZGluZy5taWRpO1xuICAgICAgaWYgKGIubWlkaSA9PT0gbnVsbCkgYi5taWRpID0gcmVhZGluZy5taWRpO1xuICAgICAgYi5zaW5naW5nID0gdHJ1ZTtcbiAgICAgIGIubGFzdFZvaWNlVCA9IG5vdztcbiAgICB9IGVsc2UgaWYgKG5vdyAtIGIubGFzdFZvaWNlVCA+IEJJUkRfU0lOR0lOR19IT0xEX1NFQykge1xuICAgICAgYi5zaW5naW5nID0gZmFsc2U7XG4gICAgfVxuICAgIGlmIChiLm1pZGkgIT09IG51bGwpIGIubWlkaSArPSAoYi50YXJnZXQgLSBiLm1pZGkpICogKDEgLSBNYXRoLmV4cCgtQklSRF9MRVJQX1JBVEUgKiBkdCkpO1xuICB9XG5cbiAgcHJpdmF0ZSBmcmFtZShub3c6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IHJlYWRpbmcgPSB0aGlzLmRldGVjdG9yLmRldGVjdChURVNUX1JBTkdFLCBub3cpO1xuICAgIHRoaXMuc3RlcEJpcmQocmVhZGluZywgbm93KTtcbiAgICBjb25zdCBsZXZlbCA9IHRoaXMuZGV0ZWN0b3IuZ2V0TGV2ZWwoKTtcbiAgICB0aGlzLmVscy5sZXZlbEZpbGwuc3R5bGUud2lkdGggPSBgJHtNYXRoLnJvdW5kKGxldmVsICogMTAwKX0lYDtcblxuICAgIGlmIChyZWFkaW5nICYmIHJlYWRpbmcuY2xhcml0eSA+PSBDTEFSSVRZX0hJR0gpIHtcbiAgICAgIGlmICh0aGlzLmhpZ2hTaW5jZSA9PT0gbnVsbCkgdGhpcy5oaWdoU2luY2UgPSBub3c7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMuaGlnaFNpbmNlID0gbnVsbDtcbiAgICB9XG4gICAgY29uc3QgaGVsZCA9IHRoaXMuaGlnaFNpbmNlID09PSBudWxsID8gMCA6IG5vdyAtIHRoaXMuaGlnaFNpbmNlO1xuICAgIGNvbnN0IG9wYWNpdHkgPSBNSU5fT1BBQ0lUWSArICgxIC0gTUlOX09QQUNJVFkpICogTWF0aC5taW4oMSwgaGVsZCAvIFNVU1RBSU5fU0VDKTtcblxuICAgIHRoaXMuc2FtcGxlcy5wdXNoKHsgdDogbm93LCBtaWRpOiByZWFkaW5nID8gcmVhZGluZy5taWRpIDogbnVsbCwgb3BhY2l0eSB9KTtcbiAgICB3aGlsZSAodGhpcy5zYW1wbGVzLmxlbmd0aCAmJiBub3cgLSB0aGlzLnNhbXBsZXNbMF0udCA+IFRSQUNFX1NFQ09ORFMpIHRoaXMuc2FtcGxlcy5zaGlmdCgpO1xuXG4gICAgaWYgKHJlYWRpbmcpIHtcbiAgICAgIGNvbnN0IHJvdW5kZWQgPSBNYXRoLnJvdW5kKHJlYWRpbmcubWlkaSk7XG4gICAgICBjb25zdCBjZW50cyA9IE1hdGgucm91bmQoKHJlYWRpbmcubWlkaSAtIHJvdW5kZWQpICogMTAwKTtcbiAgICAgIHRoaXMuc2V0Tm90ZShyZWFkaW5nLm1pZGkpO1xuICAgICAgdGhpcy5zZXRIeihyZWFkaW5nLmZyZXF1ZW5jeSk7XG4gICAgICB0aGlzLmVscy5jbGFyaXR5RmlsbC5zdHlsZS53aWR0aCA9IGAke01hdGgucm91bmQocmVhZGluZy5jbGFyaXR5ICogMTAwKX0lYDtcbiAgICAgIHRoaXMuZWxzLnR1bmVOZWVkbGUuc3R5bGUubGVmdCA9IGAkezUwICsgTWF0aC5tYXgoLTUwLCBNYXRoLm1pbig1MCwgY2VudHMpKX0lYDtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5zZXROb3RlKG51bGwpO1xuICAgICAgdGhpcy5zZXRIeihudWxsKTtcbiAgICAgIHRoaXMuZWxzLmNsYXJpdHlGaWxsLnN0eWxlLndpZHRoID0gJzAlJztcbiAgICAgIHRoaXMuZWxzLnR1bmVOZWVkbGUuc3R5bGUubGVmdCA9ICc1MCUnO1xuICAgIH1cbiAgICB0aGlzLmRyYXdUcmFjZShub3cpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3VHJhY2Uobm93OiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCBjYW52YXMgPSB0aGlzLmVscy5jYW52YXM7XG4gICAgY29uc3QgZHByID0gd2luZG93LmRldmljZVBpeGVsUmF0aW8gfHwgMTtcbiAgICBjb25zdCB3ID0gTWF0aC5tYXgoMSwgTWF0aC5yb3VuZChjYW52YXMuY2xpZW50V2lkdGggKiBkcHIpKTtcbiAgICBjb25zdCBoID0gTWF0aC5tYXgoMSwgTWF0aC5yb3VuZChjYW52YXMuY2xpZW50SGVpZ2h0ICogZHByKSk7XG4gICAgaWYgKGNhbnZhcy53aWR0aCAhPT0gdyB8fCBjYW52YXMuaGVpZ2h0ICE9PSBoKSB7XG4gICAgICBjYW52YXMud2lkdGggPSB3O1xuICAgICAgY2FudmFzLmhlaWdodCA9IGg7XG4gICAgfVxuICAgIGNvbnN0IGN0eCA9IGNhbnZhcy5nZXRDb250ZXh0KCcyZCcpO1xuICAgIGlmICghY3R4KSByZXR1cm47XG4gICAgY3R4LmNsZWFyUmVjdCgwLCAwLCB3LCBoKTtcblxuICAgIC8vIEZpeGVkIHNjYWxlOiBzZW1pdG9uZSBsaW5lcywgdGhpY2tlciBsaW5lICsgbGFiZWwgYXQgZWFjaCBDICh3aGVyZSB0aGUgb2N0YXZlIG51bWJlciBjaGFuZ2VzKS5cbiAgICBjb25zdCB5ID0gKG1pZGk6IG51bWJlcikgPT4gaCAtICgobWlkaSAtIChUUkFDRV9MT1cgLSAwLjUpKSAvIChUUkFDRV9ISUdIIC0gVFJBQ0VfTE9XICsgMSkpICogaDtcbiAgICBjdHguZm9udCA9IGBib2xkICR7TWF0aC5yb3VuZCgxMiAqIGRwcil9cHggc3lzdGVtLXVpLCBzYW5zLXNlcmlmYDtcbiAgICBjdHgudGV4dEJhc2VsaW5lID0gJ2JvdHRvbSc7XG4gICAgZm9yIChsZXQgbSA9IFRSQUNFX0xPVzsgbSA8PSBUUkFDRV9ISUdIOyBtKyspIHtcbiAgICAgIGNvbnN0IGlzQyA9IG0gJSAxMiA9PT0gMDtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9IGlzQyA/ICcjN0REM0ZDJyA6ICcjRTBGMkZFJztcbiAgICAgIGN0eC5saW5lV2lkdGggPSAoaXNDID8gMiA6IDEpICogZHByO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4Lm1vdmVUbygwLCB5KG0pKTtcbiAgICAgIGN0eC5saW5lVG8odywgeShtKSk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICBpZiAoaXNDKSB7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSAnIzAzNjlBMSc7XG4gICAgICAgIGN0eC5maWxsVGV4dChtaWRpVG9Ob3RlTmFtZShtKSwgNiAqIGRwciwgeShtKSAtIDMgKiBkcHIpO1xuICAgICAgfVxuICAgIH1cblxuICAgIGNvbnN0IHBsb3RSaWdodCA9IHcgLSBNQVJHSU5fUFggKiBkcHI7XG4gICAgY29uc3QgeE9mID0gKHQ6IG51bWJlcikgPT4gcGxvdFJpZ2h0IC0gKChub3cgLSB0KSAvIFRSQUNFX1NFQ09ORFMpICogcGxvdFJpZ2h0O1xuICAgIGNvbnN0IGNsYW1wWSA9ICh2OiBudW1iZXIpID0+IE1hdGgubWF4KDAsIE1hdGgubWluKGgsIHYpKTtcblxuICAgIC8vIFRyYWNlOiBvcGFjaXR5IHJhbXBzIHRvIDEgYWZ0ZXIgY2xhcml0eSBzdGF5cyBoaWdoIGZvciBTVVNUQUlOX1NFQywgc28gc2hha3kgZGV0ZWN0aW9ucyBsb29rIGZhaW50LlxuICAgIGN0eC5saW5lV2lkdGggPSAyLjUgKiBkcHI7XG4gICAgY3R4LmxpbmVKb2luID0gJ3JvdW5kJztcbiAgICBjdHgubGluZUNhcCA9ICdyb3VuZCc7XG4gICAgZm9yIChsZXQgaSA9IDE7IGkgPCB0aGlzLnNhbXBsZXMubGVuZ3RoOyBpKyspIHtcbiAgICAgIGNvbnN0IHByZXYgPSB0aGlzLnNhbXBsZXNbaSAtIDFdO1xuICAgICAgY29uc3QgY3VyID0gdGhpcy5zYW1wbGVzW2ldO1xuICAgICAgaWYgKHByZXYubWlkaSA9PT0gbnVsbCB8fCBjdXIubWlkaSA9PT0gbnVsbCkgY29udGludWU7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBgcmdiYSgyLCAxMzIsIDE5OSwgJHtjdXIub3BhY2l0eS50b0ZpeGVkKDIpfSlgO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4Lm1vdmVUbyh4T2YocHJldi50KSwgY2xhbXBZKHkocHJldi5taWRpKSkpO1xuICAgICAgY3R4LmxpbmVUbyh4T2YoY3VyLnQpLCBjbGFtcFkoeShjdXIubWlkaSkpKTtcbiAgICAgIGN0eC5zdHJva2UoKTtcbiAgICB9XG5cbiAgICAvLyBCaXJkIGRvdCBpbiB0aGUgcmlnaHQgbWFyZ2luOiB3aGVyZSB0aGUgYmlyZCB3b3VsZCBiZSwgZmlsbGVkIHdoaWxlIFwic2luZ2luZ1wiLCBob2xsb3cgd2hlbiBpZGxlLlxuICAgIGlmICh0aGlzLnJhZiAhPT0gMCAmJiB0aGlzLmJpcmQubWlkaSAhPT0gbnVsbCkge1xuICAgICAgY29uc3QgYmlyZE1pZGkgPSB0aGlzLmJpcmQubWlkaTtcbiAgICAgIGNvbnN0IGN4ID0gcGxvdFJpZ2h0ICsgKE1BUkdJTl9QWCAqIGRwcikgLyAyO1xuICAgICAgY29uc3QgY3kgPSBjbGFtcFkoeShiaXJkTWlkaSkpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYyhjeCwgY3ksIDcgKiBkcHIsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGlmICh0aGlzLmJpcmQuc2luZ2luZykge1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gJyNGOTczMTYnO1xuICAgICAgICBjdHguZmlsbCgpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDIuNSAqIGRwcjtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJyNGOTczMTYnO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICB9XG4gICAgfVxuXG4gIH1cbn1cbiIsICJpbXBvcnQgeyBQaXRjaFdpbmdHYW1lIH0gZnJvbSAnLi9nYW1lJztcbmltcG9ydCB7IFBpdGNoVGVzdGVyIH0gZnJvbSAnLi9waXRjaFRlc3Rlcic7XG5pbXBvcnQgeyBlbnN1cmVQbGF5QW5kUmVjb3JkQXVkaW9TZXNzaW9uIH0gZnJvbSAnLi9zb3VuZCc7XG5pbXBvcnQgeyBHYW1lUHVibGljU3RhdGUsIE1pY0Jsb2NrUmVhc29uLCBNaWNTdGF0dXMsIE9DVEFWRV9SQU5HRVMgfSBmcm9tICcuL3R5cGVzJztcblxuZnVuY3Rpb24gYnlJZDxUIGV4dGVuZHMgSFRNTEVsZW1lbnQ+KGlkOiBzdHJpbmcpOiBUIHtcbiAgY29uc3QgZWwgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZChpZCk7XG4gIGlmICghZWwpIHtcbiAgICB0aHJvdyBuZXcgRXJyb3IoYE1pc3NpbmcgcmVxdWlyZWQgRE9NIGVsZW1lbnQgIyR7aWR9YCk7XG4gIH1cbiAgcmV0dXJuIGVsIGFzIFQ7XG59XG5cbmZ1bmN0aW9uIGZvcm1hdE1pY1N0YXR1cyhcbiAgc3RhdHVzOiBNaWNTdGF0dXMsXG4gIG1pY0Vycm9yOiBzdHJpbmcsXG4gIHJlYXNvbjogTWljQmxvY2tSZWFzb24sXG4pOiB7IGh1ZFRleHQ6IHN0cmluZzsgdGl0bGVUZXh0OiBzdHJpbmc7IGhlbHBUZXh0OiBzdHJpbmc7IHRvbmU6IHN0cmluZyB9IHtcbiAgc3dpdGNoIChzdGF0dXMpIHtcbiAgICBjYXNlICdhY3RpdmUnOlxuICAgICAgcmV0dXJuIHtcbiAgICAgICAgaHVkVGV4dDogJ01pYzogTGlzdGVuaW5nJyxcbiAgICAgICAgdGl0bGVUZXh0OiAnTWljOiBBY3RpdmUgXHUyMDE0IHJlYWR5IHRvIHNpbmchJyxcbiAgICAgICAgaGVscFRleHQ6ICcnLFxuICAgICAgICB0b25lOiAnYWN0aXZlJyxcbiAgICAgIH07XG4gICAgY2FzZSAncmVxdWVzdGluZyc6XG4gICAgICByZXR1cm4ge1xuICAgICAgICBodWRUZXh0OiAnTWljOiBXYWl0aW5nIGZvciBwZXJtaXNzaW9uLi4uJyxcbiAgICAgICAgdGl0bGVUZXh0OiAnTWljOiBXYWl0aW5nIGZvciBwZXJtaXNzaW9uLi4uJyxcbiAgICAgICAgaGVscFRleHQ6ICcnLFxuICAgICAgICB0b25lOiAncGVuZGluZycsXG4gICAgICB9O1xuICAgIGNhc2UgJ2RlbmllZCc6XG4gICAgY2FzZSAndW5hdmFpbGFibGUnOiB7XG4gICAgICBzd2l0Y2ggKHJlYXNvbikge1xuICAgICAgICBjYXNlICdvcGFxdWVfb3JpZ2luJzpcbiAgICAgICAgICByZXR1cm4ge1xuICAgICAgICAgICAgaHVkVGV4dDogJ01pYzogQmxvY2tlZCBieSBmcmFtZScsXG4gICAgICAgICAgICB0aXRsZVRleHQ6ICdNaWM6IEJsb2NrZWQgYnkgc2FuZGJveGVkIGZyYW1lJyxcbiAgICAgICAgICAgIGhlbHBUZXh0OlxuICAgICAgICAgICAgICAnQ2hyb21lIGJsb2NrcyBtaWNyb3Bob25lIGFjY2VzcyBpbnNpZGUgYSBzYW5kYm94ZWQvb3BhcXVlIGZyYW1lIGV2ZW4gd2hlbiBtaWMgaXMgYWxsb3dlZCBpbiBicm93c2VyIHNldHRpbmdzLiBPcGVuIG9uIGEgc3RhbmRhbG9uZSBIVFRQUyBvciBsb2NhbGhvc3QgcGFnZSB0byBzaW5nLCBvciB1c2UgRGVidWcgXHUyMTkyIENsaWNrIHRvIERyYWcgaW4gU2V0dGluZ3MuJyxcbiAgICAgICAgICAgIHRvbmU6ICd3YXJuJyxcbiAgICAgICAgICB9O1xuICAgICAgICBjYXNlICdpbnNlY3VyZV9jb250ZXh0JzpcbiAgICAgICAgICByZXR1cm4ge1xuICAgICAgICAgICAgaHVkVGV4dDogJ01pYzogSFRUUFMgcmVxdWlyZWQnLFxuICAgICAgICAgICAgdGl0bGVUZXh0OiAnTWljOiBIVFRQUyByZXF1aXJlZCcsXG4gICAgICAgICAgICBoZWxwVGV4dDpcbiAgICAgICAgICAgICAgJ1lvdXIgYnJvd3NlciByZXF1aXJlcyBhIHNlY3VyZSBIVFRQUyAob3IgbG9jYWxob3N0KSBwYWdlIGZvciBtaWNyb3Bob25lIGFjY2Vzcy4gT3BlbiBvdmVyIEhUVFBTIHRvIHNpbmcsIG9yIHVzZSBEZWJ1ZyBcdTIxOTIgQ2xpY2sgdG8gRHJhZyBpbiBTZXR0aW5ncy4nLFxuICAgICAgICAgICAgdG9uZTogJ3dhcm4nLFxuICAgICAgICAgIH07XG4gICAgICAgIGNhc2UgJ3Blcm1pc3Npb25zX3BvbGljeSc6XG4gICAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICAgIGh1ZFRleHQ6ICdNaWM6IEJsb2NrZWQgYnkgZnJhbWUnLFxuICAgICAgICAgICAgdGl0bGVUZXh0OiAnTWljOiBCbG9ja2VkIGJ5IGhvc3QgZnJhbWUgcG9saWN5JyxcbiAgICAgICAgICAgIGhlbHBUZXh0OlxuICAgICAgICAgICAgICAnVGhlIGVtYmVkZGluZyBwYWdlIGRvZXMgbm90IGFsbG93IG1pY3JvcGhvbmUgYWNjZXNzIGluIHRoaXMgZnJhbWUuIE9wZW4gdGhlIGdhbWUgc3RhbmRhbG9uZSB0byBzaW5nLCBvciB1c2UgRGVidWcgXHUyMTkyIENsaWNrIHRvIERyYWcgaW4gU2V0dGluZ3MuJyxcbiAgICAgICAgICAgIHRvbmU6ICd3YXJuJyxcbiAgICAgICAgICB9O1xuICAgICAgICBjYXNlICdhdWRpb19zZXNzaW9uJzpcbiAgICAgICAgICByZXR1cm4ge1xuICAgICAgICAgICAgaHVkVGV4dDogJ01pYzogQXVkaW8gc2Vzc2lvbiBibG9ja2VkJyxcbiAgICAgICAgICAgIHRpdGxlVGV4dDogJ01pYzogQmxvY2tlZCBieSBtb2JpbGUgYXVkaW8gc2Vzc2lvbicsXG4gICAgICAgICAgICBoZWxwVGV4dDpcbiAgICAgICAgICAgICAgJ1RoaXMgbW9iaWxlIGJyb3dzZXIgb3IgYXBwIGF1ZGlvIHNlc3Npb24gYmxvY2tzIG1pY3JvcGhvbmUgY2FwdHVyZSBpbnNpZGUgdGhpcyB2aWV3LiBPcGVuIGRpcmVjdGx5IGluIFNhZmFyaS9DaHJvbWUgdG8gc2luZywgb3IgdXNlIERlYnVnIFx1MjE5MiBDbGljayB0byBEcmFnIGluIFNldHRpbmdzLicsXG4gICAgICAgICAgICB0b25lOiAnd2FybicsXG4gICAgICAgICAgfTtcbiAgICAgICAgY2FzZSAncGVybWlzc2lvbl9kZW5pZWQnOlxuICAgICAgICAgIHJldHVybiB7XG4gICAgICAgICAgICBodWRUZXh0OiAnTWljOiBQZXJtaXNzaW9uIGJsb2NrZWQnLFxuICAgICAgICAgICAgdGl0bGVUZXh0OiAnTWljOiBQZXJtaXNzaW9uIGJsb2NrZWQgXHUyMDE0IHRhcCB0byByZXRyeScsXG4gICAgICAgICAgICBoZWxwVGV4dDpcbiAgICAgICAgICAgICAgJ0FsbG93IG1pY3JvcGhvbmUgYWNjZXNzIGluIHlvdXIgYnJvd3NlciBzaXRlIHNldHRpbmdzIGFuZCB0YXAgYWJvdmUgdG8gcmV0cnksIG9yIHVzZSBEZWJ1ZyBcdTIxOTIgQ2xpY2sgdG8gRHJhZyBpbiBTZXR0aW5ncy4nLFxuICAgICAgICAgICAgdG9uZTogJ3dhcm4nLFxuICAgICAgICAgIH07XG4gICAgICAgIGNhc2UgJ25vdF9mb3VuZCc6XG4gICAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICAgIGh1ZFRleHQ6ICdNaWM6IE5vdCBmb3VuZCcsXG4gICAgICAgICAgICB0aXRsZVRleHQ6ICdNaWM6IE5vIG1pY3JvcGhvbmUgZm91bmQgXHUyMDE0IHRhcCB0byByZXRyeScsXG4gICAgICAgICAgICBoZWxwVGV4dDpcbiAgICAgICAgICAgICAgJ0Nvbm5lY3QgYSBtaWNyb3Bob25lIGFuZCB0YXAgYWJvdmUgdG8gcmV0cnksIG9yIHVzZSBEZWJ1ZyBcdTIxOTIgQ2xpY2sgdG8gRHJhZyBpbiBTZXR0aW5ncy4nLFxuICAgICAgICAgICAgdG9uZTogJ3dhcm4nLFxuICAgICAgICAgIH07XG4gICAgICAgIGNhc2UgJ2J1c3knOlxuICAgICAgICAgIHJldHVybiB7XG4gICAgICAgICAgICBodWRUZXh0OiAnTWljOiBCdXN5JyxcbiAgICAgICAgICAgIHRpdGxlVGV4dDogJ01pYzogQnVzeSBpbiBhbm90aGVyIGFwcCBcdTIwMTQgdGFwIHRvIHJldHJ5JyxcbiAgICAgICAgICAgIGhlbHBUZXh0OlxuICAgICAgICAgICAgICAnQ2xvc2Ugb3RoZXIgYXBwcyB1c2luZyB5b3VyIG1pY3JvcGhvbmUgYW5kIHRhcCBhYm92ZSB0byByZXRyeSwgb3IgdXNlIERlYnVnIFx1MjE5MiBDbGljayB0byBEcmFnIGluIFNldHRpbmdzLicsXG4gICAgICAgICAgICB0b25lOiAnd2FybicsXG4gICAgICAgICAgfTtcbiAgICAgICAgZGVmYXVsdDoge1xuICAgICAgICAgIGNvbnN0IGRldGFpbCA9IG1pY0Vycm9yID8gYCAoJHttaWNFcnJvcn0pYCA6ICcnO1xuICAgICAgICAgIHJldHVybiB7XG4gICAgICAgICAgICBodWRUZXh0OiBgTWljOiBVbmF2YWlsYWJsZSR7ZGV0YWlsfWAsXG4gICAgICAgICAgICB0aXRsZVRleHQ6IGBNaWM6IFVuYXZhaWxhYmxlJHtkZXRhaWx9IFx1MjAxNCB0YXAgdG8gcmV0cnlgLFxuICAgICAgICAgICAgaGVscFRleHQ6XG4gICAgICAgICAgICAgICdNaWNyb3Bob25lIGNhcHR1cmUgaXMgdW5hdmFpbGFibGUgaW4gdGhpcyBicm93c2VyIGNvbnRleHQuIFlvdSBjYW4gc3RpbGwgcGxheSB1c2luZyBEZWJ1ZyBcdTIxOTIgQ2xpY2sgdG8gRHJhZyBpbiBTZXR0aW5ncy4nLFxuICAgICAgICAgICAgdG9uZTogJ3dhcm4nLFxuICAgICAgICAgIH07XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG4gICAgZGVmYXVsdDoge1xuICAgICAgY29uc3QgZGV0YWlsID0gbWljRXJyb3IgPyBgICgke21pY0Vycm9yfSlgIDogJyc7XG4gICAgICByZXR1cm4ge1xuICAgICAgICBodWRUZXh0OiAnTWljOiBPZmYnLFxuICAgICAgICB0aXRsZVRleHQ6IGRldGFpbCA/IGBNaWM6IE9mZiR7ZGV0YWlsfSBcdTIwMTQgdGFwIHRvIGVuYWJsZWAgOiAnVGFwIHRvIEVuYWJsZSBNaWNyb3Bob25lJyxcbiAgICAgICAgaGVscFRleHQ6ICcnLFxuICAgICAgICB0b25lOiBkZXRhaWwgPyAnd2FybicgOiAnaWRsZScsXG4gICAgICB9O1xuICAgIH1cbiAgfVxufVxuXG5hc3luYyBmdW5jdGlvbiBib290c3RyYXAoKTogUHJvbWlzZTx2b2lkPiB7XG4gIGVuc3VyZVBsYXlBbmRSZWNvcmRBdWRpb1Nlc3Npb24oKTtcbiAgaWYgKGRvY3VtZW50LmZvbnRzICYmIGRvY3VtZW50LmZvbnRzLnJlYWR5KSB7XG4gICAgYXdhaXQgZG9jdW1lbnQuZm9udHMucmVhZHkuY2F0Y2goKCkgPT4ge30pO1xuICB9XG5cbiAgY29uc3QgY2FudmFzID0gYnlJZDxIVE1MQ2FudmFzRWxlbWVudD4oJ2dhbWUtY2FudmFzJyk7XG4gIGNvbnN0IHRpdGxlT3ZlcmxheSA9IGJ5SWQ8SFRNTERpdkVsZW1lbnQ+KCd0aXRsZS1vdmVybGF5Jyk7XG4gIGNvbnN0IGdhbWVvdmVyT3ZlcmxheSA9IGJ5SWQ8SFRNTERpdkVsZW1lbnQ+KCdnYW1lb3Zlci1vdmVybGF5Jyk7XG4gIGNvbnN0IHNldHRpbmdzT3ZlcmxheSA9IGJ5SWQ8SFRNTERpdkVsZW1lbnQ+KCdzZXR0aW5ncy1vdmVybGF5Jyk7XG4gIGNvbnN0IGh1ZEJhciA9IGJ5SWQ8SFRNTERpdkVsZW1lbnQ+KCdodWQtYmFyJyk7XG4gIGNvbnN0IG9jdGF2ZUdyaWQgPSBieUlkPEhUTUxEaXZFbGVtZW50Pignb2N0YXZlLWdyaWQnKTtcbiAgY29uc3QgdGl0bGVNaWNCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PigndGl0bGUtbWljLWJ0bicpO1xuICBjb25zdCB0aXRsZU1pY1RleHQgPSBieUlkPEhUTUxTcGFuRWxlbWVudD4oJ3RpdGxlLW1pYy10ZXh0Jyk7XG4gIGNvbnN0IG1pY0hlbHBCb3ggPSBieUlkPEhUTUxEaXZFbGVtZW50PignbWljLWhlbHAtYm94Jyk7XG4gIGNvbnN0IG1pY0hlbHBUZXh0ID0gYnlJZDxIVE1MUGFyYWdyYXBoRWxlbWVudD4oJ21pYy1oZWxwLXRleHQnKTtcbiAgY29uc3QgbWljSGVscERyYWdCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PignbWljLWhlbHAtZHJhZy1idG4nKTtcbiAgY29uc3QgbWljSGVscFNldHRpbmdzQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ21pYy1oZWxwLXNldHRpbmdzLWJ0bicpO1xuICBjb25zdCB0aXRsZVNldHRpbmdzQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ3RpdGxlLXNldHRpbmdzLWJ0bicpO1xuICBjb25zdCBwYXVzZUJ0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdwYXVzZS1idG4nKTtcbiAgY29uc3QgdG9nZ2xlTm90ZVJhaWxCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PigndG9nZ2xlLW5vdGUtcmFpbC1idG4nKTtcbiAgY29uc3QgdG9nZ2xlQ2xpY2tEcmFnQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ3RvZ2dsZS1jbGljay1kcmFnLWJ0bicpO1xuICBjb25zdCBzZXR0aW5nc0Nsb3NlQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ3NldHRpbmdzLWNsb3NlLWJ0bicpO1xuICBjb25zdCBzdGFydEJ0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdzdGFydC1idG4nKTtcbiAgY29uc3QgcmVzdGFydEJ0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdyZXN0YXJ0LWJ0bicpO1xuICBjb25zdCBob21lQnRuID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ2hvbWUtYnRuJyk7XG4gIGNvbnN0IG1pY0JhZGdlID0gYnlJZDxIVE1MQnV0dG9uRWxlbWVudD4oJ21pYy1iYWRnZScpO1xuICBjb25zdCBtaWNCYWRnZVRleHQgPSBieUlkPEhUTUxTcGFuRWxlbWVudD4oJ21pYy1iYWRnZS10ZXh0Jyk7XG4gIGNvbnN0IHRpdGxlQmVzdCA9IGJ5SWQ8SFRNTERpdkVsZW1lbnQ+KCd0aXRsZS1iZXN0Jyk7XG4gIGNvbnN0IGZpbmFsU2NvcmVFbCA9IGJ5SWQ8SFRNTFNwYW5FbGVtZW50PignZmluYWwtc2NvcmUnKTtcbiAgY29uc3QgYmVzdFNjb3JlRWwgPSBieUlkPEhUTUxTcGFuRWxlbWVudD4oJ2Jlc3Qtc2NvcmUnKTtcbiAgY29uc3QgZ2FtZW92ZXJPY3RhdmVFbCA9IGJ5SWQ8SFRNTFNwYW5FbGVtZW50PignZ2FtZW92ZXItb2N0YXZlJyk7XG5cbiAgY29uc3QgcHRUb2dnbGVCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PigncHQtdG9nZ2xlLWJ0bicpO1xuICBjb25zdCBwdEJhY2tCdG4gPSBieUlkPEhUTUxCdXR0b25FbGVtZW50PigncHQtYmFjay1idG4nKTtcbiAgY29uc3Qgb3BlblBpdGNoVGVzdEJ0biA9IGJ5SWQ8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdvcGVuLXBpdGNoLXRlc3QtYnRuJyk7XG4gIGNvbnN0IHBpdGNoVGVzdE92ZXJsYXkgPSBieUlkPEhUTUxEaXZFbGVtZW50PigncGl0Y2h0ZXN0LW92ZXJsYXknKTtcblxuICBjb25zdCBvY3RhdmVCdXR0b25zID0gbmV3IE1hcDxzdHJpbmcsIEhUTUxCdXR0b25FbGVtZW50PigpO1xuICBsZXQgc2V0dGluZ3NPcGVuID0gZmFsc2U7XG4gIGxldCBwaXRjaFRlc3RPcGVuID0gZmFsc2U7XG4gIGxldCB1c2VyUGF1c2VkID0gZmFsc2U7XG4gIGxldCBwYXVzZWRGb3JTZXR0aW5ncyA9IGZhbHNlO1xuXG4gIC8vIEJ1aWxkIHF1aWNrLXRhcCBvY3RhdmUgc2VsZWN0b3IgcGlsbHNcbiAgZm9yIChjb25zdCBvY3Qgb2YgT0NUQVZFX1JBTkdFUykge1xuICAgIGNvbnN0IGJ0biA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO1xuICAgIGJ0bi50eXBlID0gJ2J1dHRvbic7XG4gICAgYnRuLmNsYXNzTmFtZSA9ICdvY3RhdmUtcGlsbCc7XG4gICAgYnRuLmRhdGFzZXQub2N0YXZlSWQgPSBvY3QuaWQ7XG4gICAgYnRuLmlubmVySFRNTCA9IGA8c3BhbiBjbGFzcz1cIm9jdGF2ZS1ub3Rlc1wiPiR7b2N0LmxhYmVsfTwvc3Bhbj48c3BhbiBjbGFzcz1cIm9jdGF2ZS1oaW50XCI+JHtvY3Qudm9pY2VIaW50fTwvc3Bhbj5gO1xuICAgIG9jdGF2ZUdyaWQuYXBwZW5kQ2hpbGQoYnRuKTtcbiAgICBvY3RhdmVCdXR0b25zLnNldChvY3QuaWQsIGJ0bik7XG4gIH1cblxuICBjb25zdCB1cGRhdGVVaSA9IChzdGF0ZTogR2FtZVB1YmxpY1N0YXRlKSA9PiB7XG5cbiAgICB0aXRsZU92ZXJsYXkuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgc3RhdGUuc2NyZWVuICE9PSAndGl0bGUnIHx8IHNldHRpbmdzT3Blbik7XG4gICAgZ2FtZW92ZXJPdmVybGF5LmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsIHN0YXRlLnNjcmVlbiAhPT0gJ2dhbWVvdmVyJyB8fCBzZXR0aW5nc09wZW4pO1xuICAgIHNldHRpbmdzT3ZlcmxheS5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCAhc2V0dGluZ3NPcGVuIHx8IHBpdGNoVGVzdE9wZW4pO1xuICAgIHBpdGNoVGVzdE92ZXJsYXkuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgIXNldHRpbmdzT3BlbiB8fCAhcGl0Y2hUZXN0T3Blbik7XG4gICAgaHVkQmFyLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsIHN0YXRlLnNjcmVlbiA9PT0gJ3RpdGxlJyk7XG5cbiAgICBjb25zdCBpblJ1biA9IHN0YXRlLnNjcmVlbiA9PT0gJ2NvdW50ZG93bicgfHwgc3RhdGUuc2NyZWVuID09PSAncGxheWluZyc7XG4gICAgcGF1c2VCdG4uY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgIWluUnVuIHx8IHNldHRpbmdzT3Blbik7XG4gICAgaWYgKCFpblJ1biAmJiB1c2VyUGF1c2VkKSB7XG4gICAgICB1c2VyUGF1c2VkID0gZmFsc2U7XG4gICAgICBwYXVzZUJ0bi5pbm5lckhUTUwgPSBQQVVTRV9JQ09OO1xuICAgICAgcGF1c2VCdG4uc2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJywgJ1BhdXNlJyk7XG4gICAgfVxuXG4gICAgLy8gU3luYyBhY3RpdmUgb2N0YXZlIHBpbGxcbiAgICBmb3IgKGNvbnN0IFtpZCwgYnRuXSBvZiBvY3RhdmVCdXR0b25zKSB7XG4gICAgICBjb25zdCBhY3RpdmUgPSBpZCA9PT0gc3RhdGUub2N0YXZlSWQ7XG4gICAgICBidG4uY2xhc3NMaXN0LnRvZ2dsZSgnc2VsZWN0ZWQnLCBhY3RpdmUpO1xuICAgICAgYnRuLnNldEF0dHJpYnV0ZSgnYXJpYS1wcmVzc2VkJywgYWN0aXZlID8gJ3RydWUnIDogJ2ZhbHNlJyk7XG4gICAgfVxuXG4gICAgLy8gQmVzdCBzY29yZSBiYWRnZSBvbiB0aXRsZVxuICAgIGlmIChzdGF0ZS5oaWdoU2NvcmUgPiAwKSB7XG4gICAgICB0aXRsZUJlc3QudGV4dENvbnRlbnQgPSBgQmVzdCBTY29yZTogJHtzdGF0ZS5oaWdoU2NvcmV9YDtcbiAgICAgIHRpdGxlQmVzdC5jbGFzc0xpc3QucmVtb3ZlKCdoaWRkZW4nKTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGl0bGVCZXN0LmNsYXNzTGlzdC5hZGQoJ2hpZGRlbicpO1xuICAgIH1cblxuICAgIC8vIEdhbWUgb3ZlciBzdGF0c1xuICAgIGZpbmFsU2NvcmVFbC50ZXh0Q29udGVudCA9IFN0cmluZyhzdGF0ZS5zY29yZSk7XG4gICAgYmVzdFNjb3JlRWwudGV4dENvbnRlbnQgPSBTdHJpbmcoc3RhdGUuaGlnaFNjb3JlKTtcbiAgICBnYW1lb3Zlck9jdGF2ZUVsLnRleHRDb250ZW50ID0gc3RhdGUub2N0YXZlSWQucmVwbGFjZSgnLScsICdcdTIwMTMnKTtcblxuICAgIC8vIFNldHRpbmdzIHRvZ2dsZXNcbiAgICB0b2dnbGVOb3RlUmFpbEJ0bi50ZXh0Q29udGVudCA9IHN0YXRlLnNob3dOb3RlUmFpbCA/ICdPTicgOiAnT0ZGJztcbiAgICB0b2dnbGVOb3RlUmFpbEJ0bi5zZXRBdHRyaWJ1dGUoJ2FyaWEtcHJlc3NlZCcsIHN0YXRlLnNob3dOb3RlUmFpbCA/ICd0cnVlJyA6ICdmYWxzZScpO1xuXG4gICAgdG9nZ2xlQ2xpY2tEcmFnQnRuLnRleHRDb250ZW50ID0gc3RhdGUuY2xpY2tUb0RyYWcgPyAnT04nIDogJ09GRic7XG4gICAgdG9nZ2xlQ2xpY2tEcmFnQnRuLnNldEF0dHJpYnV0ZSgnYXJpYS1wcmVzc2VkJywgc3RhdGUuY2xpY2tUb0RyYWcgPyAndHJ1ZScgOiAnZmFsc2UnKTtcblxuICAgIC8vIE1pYyBzdGF0dXMgYnV0dG9uICh0aXRsZSkgYW5kIEhVRCBiYWRnZVxuICAgIGNvbnN0IG1pY1JlYWR5ID0gc3RhdGUubWljU3RhdHVzID09PSAnYWN0aXZlJztcbiAgICBjb25zdCBjYW5TdGFydCA9IHN0YXRlLmNsaWNrVG9EcmFnIHx8IG1pY1JlYWR5O1xuXG4gICAgaWYgKHN0YXRlLmNsaWNrVG9EcmFnKSB7XG4gICAgICB0aXRsZU1pY1RleHQudGV4dENvbnRlbnQgPSAnRGVidWc6IENsaWNrIHRvIERyYWcgKE1pYyBPdmVycmlkZGVuKSc7XG4gICAgICB0aXRsZU1pY0J0bi5kYXRhc2V0LnRvbmUgPSAnYWN0aXZlJztcbiAgICAgIG1pY0JhZGdlVGV4dC50ZXh0Q29udGVudCA9ICdEZWJ1ZzogQ2xpY2sgdG8gRHJhZyc7XG4gICAgICBtaWNCYWRnZS5kYXRhc2V0LnRvbmUgPSAnYWN0aXZlJztcbiAgICAgIG1pY0hlbHBCb3guY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgfSBlbHNlIHtcbiAgICAgIGNvbnN0IGluZm8gPSBmb3JtYXRNaWNTdGF0dXMoc3RhdGUubWljU3RhdHVzLCBzdGF0ZS5taWNFcnJvciwgc3RhdGUubWljQmxvY2tSZWFzb24pO1xuICAgICAgdGl0bGVNaWNUZXh0LnRleHRDb250ZW50ID0gaW5mby50aXRsZVRleHQ7XG4gICAgICB0aXRsZU1pY0J0bi5kYXRhc2V0LnRvbmUgPSBpbmZvLnRvbmU7XG4gICAgICBtaWNCYWRnZVRleHQudGV4dENvbnRlbnQgPSBpbmZvLmh1ZFRleHQ7XG4gICAgICBtaWNCYWRnZS5kYXRhc2V0LnRvbmUgPSBpbmZvLnRvbmU7XG4gICAgICBpZiAoaW5mby5oZWxwVGV4dCkge1xuICAgICAgICBtaWNIZWxwVGV4dC50ZXh0Q29udGVudCA9IGluZm8uaGVscFRleHQ7XG4gICAgICAgIG1pY0hlbHBCb3guY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBtaWNIZWxwQm94LmNsYXNzTGlzdC5hZGQoJ2hpZGRlbicpO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIFRoZSBsZXZlbCBtZXRlciBvbiB0aGUgY2FudmFzIHJlcGxhY2VzIHRoZSBcIk1pYzogTGlzdGVuaW5nXCIgcGlsbDsga2VlcCB0aGUgcGlsbCBmb3IgZXJyb3JzL3JldHJ5LlxuICAgIG1pY0JhZGdlLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsIG1pY1JlYWR5ICYmICFzdGF0ZS5jbGlja1RvRHJhZyk7XG5cbiAgICAvLyBHYXRlIFN0YXJ0ICYgUmVzdGFydCBvbiBhY3RpdmUgbWljIHVubGVzcyBDbGljayB0byBEcmFnIGRlYnVnIG1vZGUgb3ZlcnJpZGVzIGl0XG4gICAgc3RhcnRCdG4uZGlzYWJsZWQgPSAhY2FuU3RhcnQ7XG4gICAgc3RhcnRCdG4udGV4dENvbnRlbnQgPSAnU1RBUlQnO1xuICAgIHJlc3RhcnRCdG4uZGlzYWJsZWQgPSAhY2FuU3RhcnQ7XG4gIH07XG5cbiAgY29uc3QgZ2FtZSA9IG5ldyBQaXRjaFdpbmdHYW1lKGNhbnZhcywgeyBvblN0YXRlQ2hhbmdlOiB1cGRhdGVVaSB9KTtcblxuICBjb25zdCBwaXRjaFRlc3RlciA9IG5ldyBQaXRjaFRlc3RlcihnYW1lLmdldFBpdGNoRGV0ZWN0b3IoKSwge1xuICAgIG5vdGVFbDogYnlJZDxIVE1MRWxlbWVudD4oJ3B0LW5vdGUnKSxcbiAgICBoekVsOiBieUlkPEhUTUxFbGVtZW50PigncHQtaHonKSxcbiAgICBsZXZlbEZpbGw6IGJ5SWQ8SFRNTEVsZW1lbnQ+KCdwdC1sZXZlbCcpLFxuICAgIGNsYXJpdHlGaWxsOiBieUlkPEhUTUxFbGVtZW50PigncHQtY2xhcml0eScpLFxuICAgIHR1bmVOZWVkbGU6IGJ5SWQ8SFRNTEVsZW1lbnQ+KCdwdC1uZWVkbGUnKSxcbiAgICBjYW52YXM6IGJ5SWQ8SFRNTENhbnZhc0VsZW1lbnQ+KCdwdC1jYW52YXMnKSxcbiAgfSk7XG5cbiAgY29uc3Qgc2V0VGVzdEJ1dHRvbiA9IChydW5uaW5nOiBib29sZWFuLCBsYWJlbD86IHN0cmluZykgPT4ge1xuICAgIHB0VG9nZ2xlQnRuLnRleHRDb250ZW50ID0gbGFiZWwgPz8gKHJ1bm5pbmcgPyAnU1RPUCBURVNUJyA6ICdTVEFSVCBURVNUJyk7XG4gICAgcHRUb2dnbGVCdG4uc2V0QXR0cmlidXRlKCdhcmlhLXByZXNzZWQnLCBydW5uaW5nID8gJ3RydWUnIDogJ2ZhbHNlJyk7XG4gIH07XG5cbiAgY29uc3Qgc3RvcFBpdGNoVGVzdCA9ICgpID0+IHtcbiAgICBwaXRjaFRlc3Rlci5zdG9wKCk7XG4gICAgc2V0VGVzdEJ1dHRvbihmYWxzZSk7XG4gIH07XG5cbiAgb3BlblBpdGNoVGVzdEJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICBwaXRjaFRlc3RPcGVuID0gdHJ1ZTtcbiAgICB1cGRhdGVVaShnYW1lLmdldFB1YmxpY1N0YXRlKCkpO1xuICB9KTtcblxuICBwdEJhY2tCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgcGl0Y2hUZXN0T3BlbiA9IGZhbHNlO1xuICAgIHN0b3BQaXRjaFRlc3QoKTtcbiAgICB1cGRhdGVVaShnYW1lLmdldFB1YmxpY1N0YXRlKCkpO1xuICB9KTtcblxuICBwdFRvZ2dsZUJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICBpZiAocGl0Y2hUZXN0ZXIuaXNSdW5uaW5nKCkpIHtcbiAgICAgIHN0b3BQaXRjaFRlc3QoKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgcGl0Y2hUZXN0ZXIuc2hvd0lkbGUoKTtcbiAgICBzZXRUZXN0QnV0dG9uKGZhbHNlLCAnUkVRVUVTVElORyBNSUNcdTIwMjYnKTtcbiAgICB2b2lkIGdhbWUuZW5hYmxlTWljKCkudGhlbigoc3RhdHVzKSA9PiB7XG4gICAgICBpZiAoc3RhdHVzID09PSAnYWN0aXZlJykge1xuICAgICAgICBwaXRjaFRlc3Rlci5zdGFydCgpO1xuICAgICAgICBzZXRUZXN0QnV0dG9uKHRydWUpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgY29uc3Qgc3QgPSBnYW1lLmdldFB1YmxpY1N0YXRlKCk7XG4gICAgICAgIHNldFRlc3RCdXR0b24oZmFsc2UsIGBNSUMgVU5BVkFJTEFCTEUgKCR7c3QubWljRXJyb3IgfHwgc3RhdHVzfSkgXHUyMDEzIFJFVFJZYCk7XG4gICAgICB9XG4gICAgfSk7XG4gIH0pO1xuXG4gIGNvbnN0IG9wZW5TZXR0aW5ncyA9ICgpID0+IHtcbiAgICBzZXR0aW5nc09wZW4gPSB0cnVlO1xuICAgIGNvbnN0IHN0ID0gZ2FtZS5nZXRQdWJsaWNTdGF0ZSgpO1xuICAgIGlmIChzdC5zY3JlZW4gPT09ICdjb3VudGRvd24nIHx8IHN0LnNjcmVlbiA9PT0gJ3BsYXlpbmcnKSB7XG4gICAgICBnYW1lLnBhdXNlKCk7XG4gICAgICBwYXVzZWRGb3JTZXR0aW5ncyA9IHRydWU7XG4gICAgfVxuICAgIHVwZGF0ZVVpKHN0KTtcbiAgfTtcblxuICBjb25zdCBjbG9zZVNldHRpbmdzID0gKCkgPT4ge1xuICAgIGlmICghc2V0dGluZ3NPcGVuKSByZXR1cm47XG4gICAgc2V0dGluZ3NPcGVuID0gZmFsc2U7XG4gICAgcGl0Y2hUZXN0T3BlbiA9IGZhbHNlO1xuICAgIHN0b3BQaXRjaFRlc3QoKTtcbiAgICBpZiAocGF1c2VkRm9yU2V0dGluZ3MpIHtcbiAgICAgIHBhdXNlZEZvclNldHRpbmdzID0gZmFsc2U7XG4gICAgICBnYW1lLnJlc3VtZSgpO1xuICAgIH1cbiAgICB1cGRhdGVVaShnYW1lLmdldFB1YmxpY1N0YXRlKCkpO1xuICB9O1xuXG4gIGZvciAoY29uc3QgW2lkLCBidG5dIG9mIG9jdGF2ZUJ1dHRvbnMpIHtcbiAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiBnYW1lLnNlbGVjdE9jdGF2ZShpZCkpO1xuICB9XG5cbiAgdGl0bGVNaWNCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgaWYgKGdhbWUuZ2V0UHVibGljU3RhdGUoKS5jbGlja1RvRHJhZykgcmV0dXJuO1xuICAgIHZvaWQgZ2FtZS5lbmFibGVNaWMoKTtcbiAgfSk7XG5cbiAgbWljSGVscERyYWdCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgZ2FtZS5zZXRDbGlja1RvRHJhZyh0cnVlLCB0cnVlKTtcbiAgfSk7XG5cbiAgbWljSGVscFNldHRpbmdzQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgb3BlblNldHRpbmdzKTtcbiAgdGl0bGVTZXR0aW5nc0J0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIG9wZW5TZXR0aW5ncyk7XG4gIHNldHRpbmdzQ2xvc2VCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBjbG9zZVNldHRpbmdzKTtcblxuICB0b2dnbGVOb3RlUmFpbEJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICBnYW1lLnRvZ2dsZVNob3dOb3RlUmFpbCgpO1xuICB9KTtcblxuICB0b2dnbGVDbGlja0RyYWdCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgZ2FtZS50b2dnbGVDbGlja1RvRHJhZygpO1xuICB9KTtcblxuICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigna2V5ZG93bicsIChlKSA9PiB7XG4gICAgaWYgKGUuY29kZSA9PT0gJ0VzY2FwZScgJiYgc2V0dGluZ3NPcGVuKSB7XG4gICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICBpZiAocGl0Y2hUZXN0T3Blbikge1xuICAgICAgICBwdEJhY2tCdG4uY2xpY2soKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgY2xvc2VTZXR0aW5ncygpO1xuICAgIH1cbiAgfSk7XG5cbiAgc3RhcnRCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgaWYgKHN0YXJ0QnRuLmRpc2FibGVkKSByZXR1cm47XG4gICAgc2V0dGluZ3NPcGVuID0gZmFsc2U7XG4gICAgcGF1c2VkRm9yU2V0dGluZ3MgPSBmYWxzZTtcbiAgICB2b2lkIGdhbWUuc3RhcnRSdW4oKTtcbiAgfSk7XG5cbiAgcmVzdGFydEJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICBpZiAocmVzdGFydEJ0bi5kaXNhYmxlZCkgcmV0dXJuO1xuICAgIHNldHRpbmdzT3BlbiA9IGZhbHNlO1xuICAgIHBhdXNlZEZvclNldHRpbmdzID0gZmFsc2U7XG4gICAgdm9pZCBnYW1lLnN0YXJ0UnVuKCk7XG4gIH0pO1xuXG4gIGNvbnN0IGdvSG9tZSA9ICgpID0+IHtcbiAgICBzZXR0aW5nc09wZW4gPSBmYWxzZTtcbiAgICBwYXVzZWRGb3JTZXR0aW5ncyA9IGZhbHNlO1xuICAgIGdhbWUuZ29Ub1RpdGxlKCk7XG4gIH07XG4gIGhvbWVCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBnb0hvbWUpO1xuXG4gIGNvbnN0IFBBVVNFX0lDT04gPSAnPHN2ZyB2aWV3Qm94PVwiMCAwIDI0IDI0XCIgYXJpYS1oaWRkZW49XCJ0cnVlXCI+PHJlY3QgeD1cIjVcIiB5PVwiNFwiIHdpZHRoPVwiNVwiIGhlaWdodD1cIjE2XCIgcng9XCIxLjVcIi8+PHJlY3QgeD1cIjE0XCIgeT1cIjRcIiB3aWR0aD1cIjVcIiBoZWlnaHQ9XCIxNlwiIHJ4PVwiMS41XCIvPjwvc3ZnPic7XG4gIGNvbnN0IFBMQVlfSUNPTiA9ICc8c3ZnIHZpZXdCb3g9XCIwIDAgMjQgMjRcIiBhcmlhLWhpZGRlbj1cInRydWVcIj48cGF0aCBkPVwiTTcgNC41djE1YTEgMSAwIDAgMCAxLjUuODZsMTItNy41YTEgMSAwIDAgMCAwLTEuNzJsLTEyLTcuNUExIDEgMCAwIDAgNyA0LjV6XCIvPjwvc3ZnPic7XG4gIGNvbnN0IHNldFBhdXNlZCA9IChwYXVzZWQ6IGJvb2xlYW4pID0+IHtcbiAgICB1c2VyUGF1c2VkID0gcGF1c2VkO1xuICAgIGlmIChwYXVzZWQpIGdhbWUucGF1c2UoKTtcbiAgICBlbHNlIGdhbWUucmVzdW1lKCk7XG4gICAgcGF1c2VCdG4uaW5uZXJIVE1MID0gcGF1c2VkID8gUExBWV9JQ09OIDogUEFVU0VfSUNPTjtcbiAgICBwYXVzZUJ0bi5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWwnLCBwYXVzZWQgPyAnUmVzdW1lJyA6ICdQYXVzZScpO1xuICB9O1xuICBwYXVzZUJ0bi5pbm5lckhUTUwgPSBQQVVTRV9JQ09OO1xuICBwYXVzZUJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHNldFBhdXNlZCghdXNlclBhdXNlZCkpO1xuXG4gIG1pY0JhZGdlLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgIGlmIChnYW1lLmdldFB1YmxpY1N0YXRlKCkuY2xpY2tUb0RyYWcpIHJldHVybjtcbiAgICB2b2lkIGdhbWUucmV0cnlNaWMoKTtcbiAgfSk7XG5cbiAgYXdhaXQgZ2FtZS5pbml0KCk7XG59XG5cbnZvaWQgYm9vdHN0cmFwKCk7XG4iXSwKICAibWFwcGluZ3MiOiAiOztBQUFBLE1BQUksMEJBQTBCO0FBQzlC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O0FBRUQsdUJBQW1CLGlCQUFpQixTQUFTLFlBQVk7QUFDekQscUJBQWlCLGlCQUFpQixTQUFTLFlBQVk7QUFDdkQscUJBQWlCLGlCQUFpQixTQUFTLGFBQWE7QUFFeEQsc0JBQWtCLGlCQUFpQixTQUFTLE1BQU07QUFDaEQsV0FBSyxtQkFBbUI7QUFBQSxJQUMxQixDQUFDO0FBRUQsdUJBQW1CLGlCQUFpQixTQUFTLE1BQU07QUFDakQsV0FBSyxrQkFBa0I7QUFBQSxJQUN6QixDQUFDO0FBRUQsV0FBTyxpQkFBaUIsV0FBVyxDQUFDLE1BQU07QUFDeEMsVUFBSSxFQUFFLFNBQVMsWUFBWSxjQUFjO0FBQ3ZDLFVBQUUsZUFBZTtBQUNqQixZQUFJLGVBQWU7QUFDakIsb0JBQVUsTUFBTTtBQUNoQjtBQUFBLFFBQ0Y7QUFDQSxzQkFBYztBQUFBLE1BQ2hCO0FBQUEsSUFDRixDQUFDO0FBRUQsYUFBUyxpQkFBaUIsU0FBUyxNQUFNO0FBQ3ZDLFVBQUksU0FBUyxTQUFVO0FBQ3ZCLHFCQUFlO0FBQ2YsMEJBQW9CO0FBQ3BCLFdBQUssS0FBSyxTQUFTO0FBQUEsSUFDckIsQ0FBQztBQUVELGVBQVcsaUJBQWlCLFNBQVMsTUFBTTtBQUN6QyxVQUFJLFdBQVcsU0FBVTtBQUN6QixxQkFBZTtBQUNmLDBCQUFvQjtBQUNwQixXQUFLLEtBQUssU0FBUztBQUFBLElBQ3JCLENBQUM7QUFFRCxVQUFNLFNBQVMsTUFBTTtBQUNuQixxQkFBZTtBQUNmLDBCQUFvQjtBQUNwQixXQUFLLFVBQVU7QUFBQSxJQUNqQjtBQUNBLFlBQVEsaUJBQWlCLFNBQVMsTUFBTTtBQUV4QyxVQUFNLGFBQWE7QUFDbkIsVUFBTSxZQUFZO0FBQ2xCLFVBQU0sWUFBWSxDQUFDLFdBQW9CO0FBQ3JDLG1CQUFhO0FBQ2IsVUFBSSxPQUFRLE1BQUssTUFBTTtBQUFBLFVBQ2xCLE1BQUssT0FBTztBQUNqQixlQUFTLFlBQVksU0FBUyxZQUFZO0FBQzFDLGVBQVMsYUFBYSxjQUFjLFNBQVMsV0FBVyxPQUFPO0FBQUEsSUFDakU7QUFDQSxhQUFTLFlBQVk7QUFDckIsYUFBUyxpQkFBaUIsU0FBUyxNQUFNLFVBQVUsQ0FBQyxVQUFVLENBQUM7QUFFL0QsYUFBUyxpQkFBaUIsU0FBUyxNQUFNO0FBQ3ZDLFVBQUksS0FBSyxlQUFlLEVBQUUsWUFBYTtBQUN2QyxXQUFLLEtBQUssU0FBUztBQUFBLElBQ3JCLENBQUM7QUFFRCxVQUFNLEtBQUssS0FBSztBQUFBLEVBQ2xCO0FBRUEsT0FBSyxVQUFVOyIsCiAgIm5hbWVzIjogW10KfQo=
