// Utilidad de sintetizador de audio y voz hablada (TTS Híbrido: AudioContext HD cacheado + Fallback SAPI5 blindado)

const KNOWN_ACRONYMS = new Set(['AMC', 'SAC', 'SRL', 'EIRL', 'DNI', 'RUC', 'TIB', 'USA', 'MIA']);
const SPANISH_LOWER_CONNECTORS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'en', 'da', 'do']);

const PREFERRED_LOCAL_VOICE_HINTS = [
  'sabina',
  'helena',
  'laura',
  'raul',
  'pablo',
  'paulina',
  'monica',
  'camila',
  'paloma',
  'dalia',
  'jorge',
  'natural',
  'neural'
];

const TTS_CACHE_NAME = 'amex-tts-audio-v1';
const TTS_CACHE_VERSION = 'v1';
const MAX_RAM_BUFFERS = 400;
const MAX_PERSISTENT_CACHE_ENTRIES = 500;
const NEURAL_WAIT_BUDGET_MS = 1200;
const NEURAL_FAILURE_COOLDOWN_MS = 60_000;

/**
 * Normaliza un nombre o frase para pronunciación natural en español (tanto para voz neural HD como SAPI5).
 * - Conserva el nombre completo (incluyendo "AMEX" si figura en la hoja).
 * - Elimina barras `/`, `|`, corchetes, guiones bajos y caracteres de control invisibles.
 * - Convierte cadenas en MAYÚSCULAS a Title Case natural preservando siglas legítimas como "AMC".
 */
export function normalizeTextForSpeech(text: string): string {
  if (!text) return '';

  const cleaned = text
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, (email) => {
      return email.split('@')[0].replace(/[._-]+/g, ' ').trim();
    })
    .replace(/[\[\](){}|\\/*#:;]+/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const letters = cleaned.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) || [];
  const upperLetters = cleaned.match(/[A-ZÁÉÍÓÚÜÑ]/g) || [];
  const isPredominantlyUppercase =
    letters.length >= 2 && upperLetters.length / letters.length >= 0.8;

  if (!isPredominantlyUppercase) {
    return cleaned;
  }

  return cleaned
    .split(' ')
    .map((word, index) => {
      if (!word) return '';
      const upper = word.toLocaleUpperCase('es-PE');
      if (KNOWN_ACRONYMS.has(upper)) {
        return upper;
      }
      const lower = word.toLocaleLowerCase('es-PE');
      if (index > 0 && SPANISH_LOWER_CONNECTORS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toLocaleUpperCase('es-PE') + lower.slice(1);
    })
    .filter(Boolean)
    .join(' ');
}

/**
 * Selecciona la mejor voz en español disponible del navegador (usada como fallback offline/instantáneo),
 * priorizando siempre voces locales (offline) sobre voces remotas de Chrome.
 */
export function selectBestSpanishVoice(
  voices: SpeechSynthesisVoice[] | null | undefined
): SpeechSynthesisVoice | null {
  if (!voices || voices.length === 0) return null;

  const esVoices = voices.filter((v) => {
    const normLang = (v.lang || '').toLowerCase().replace(/_/g, '-');
    return normLang === 'es' || normLang.startsWith('es-');
  });

  if (esVoices.length === 0) return null;

  const scoreVoice = (voice: SpeechSynthesisVoice): number => {
    const normLang = (voice.lang || '').toLowerCase().replace(/_/g, '-');
    const normName = (voice.name || '').toLowerCase();
    let score = 0;

    if (voice.localService) {
      score += 1000;
    }

    if (normLang === 'es-pe') score += 100;
    else if (normLang === 'es-419') score += 95;
    else if (normLang === 'es-mx') score += 90;
    else if (
      normLang === 'es-co' ||
      normLang === 'es-cl' ||
      normLang === 'es-ar' ||
      normLang === 'es-ec' ||
      normLang === 'es-bo'
    ) {
      score += 85;
    } else if (normLang === 'es-us') score += 80;
    else if (normLang === 'es-es') score += 75;
    else score += 60;

    if (PREFERRED_LOCAL_VOICE_HINTS.some((hint) => normName.includes(hint))) {
      score += 15;
    }
    if (normName.includes('compact')) {
      score -= 10;
    }

    return score;
  };

  let best = esVoices[0];
  let bestScore = scoreVoice(best);
  for (let i = 1; i < esVoices.length; i++) {
    const candidate = esVoices[i];
    const candidateScore = scoreVoice(candidate);
    if (candidateScore > bestScore) {
      best = candidate;
      bestScore = candidateScore;
    }
  }
  return best;
}

export interface SpeakOptions {
  force?: boolean;
  delayMs?: number;
  ignoreMute?: boolean;
  /** Permite desactivar voz neural HD en pruebas o modo 100% offline */
  preferLocalOnly?: boolean;
}

export class SoundSynthesizer {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  private volume: number = 0.95;
  private voiceEnabled: boolean = true;
  private neuralTtsEnabled: boolean = true;
  private neuralTtsCooldownUntil: number = 0;

  // Caché L1 en RAM (AudioBuffer listo para reproducir en 0.001ms por el mismo canal del BIP)
  private ramAudioCache: Map<string, AudioBuffer> = new Map();
  private pendingAudioLoads: Map<string, Promise<AudioBuffer | null>> = new Map();
  private activeVoiceSource: AudioBufferSourceNode | null = null;

  // Keep-Alive inaudible opcional para evitar suspensión de drivers Realtek SST / Bluetooth / FxSound
  private keepAliveDesired: boolean = false;
  private keepAliveOsc: OscillatorNode | null = null;
  private keepAliveGain: GainNode | null = null;
  private visibilityListenerAttached: boolean = false;

  // Fallback local del navegador (speechSynthesis) blindado
  private cachedVoices: SpeechSynthesisVoice[] = [];
  private voicesListenerAttached: boolean = false;
  private voiceWaiters: Array<() => void> = [];
  private activeUtterances: Set<SpeechSynthesisUtterance> = new Set();
  private speechGeneration: number = 0;
  private speechTimer: ReturnType<typeof setTimeout> | null = null;
  private startWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private endWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSpokenText: string = '';
  private lastSpokenAt: number = 0;
  private lastSpokenStarted: boolean = false;
  private lastBrowserSpeakAt: number = 0;
  private unlocked: boolean = false;
  private ttsWarmedUp: boolean = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.initVoices();
      this.setupAutoUnlock();
      this.setupVisibilityHandler();
    }
  }

  private getCacheKey(cleanText: string): string {
    return `${TTS_CACHE_VERSION}:${cleanText}`;
  }

  private getCacheRequestUrl(cacheKey: string): string {
    return `/__amex_tts_cache__/${encodeURIComponent(cacheKey)}`;
  }

  private refreshVoices(): SpeechSynthesisVoice[] {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
    try {
      const voices = window.speechSynthesis.getVoices();
      if (voices && voices.length > 0) {
        this.cachedVoices = voices;
        if (this.voiceWaiters.length > 0) {
          const waiters = this.voiceWaiters.splice(0, this.voiceWaiters.length);
          waiters.forEach((resolve) => resolve());
        }
      }
      return this.cachedVoices;
    } catch {
      return this.cachedVoices;
    }
  }

  private initVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const loadVoices = () => {
      this.refreshVoices();
    };

    loadVoices();

    if (this.voicesListenerAttached) return;
    this.voicesListenerAttached = true;

    try {
      const synth = window.speechSynthesis;
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', loadVoices);
      } else {
        synth.onvoiceschanged = loadVoices;
      }
    } catch {
      // ignore
    }
  }

  private setupVisibilityHandler() {
    if (typeof document === 'undefined' || this.visibilityListenerAttached) return;
    this.visibilityListenerAttached = true;
    try {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          this.stopKeepAliveNode();
        } else if (this.keepAliveDesired && !this.isMuted && this.voiceEnabled) {
          this.startKeepAliveNode();
        }
      });
    } catch {
      // ignore
    }
  }

  /**
   * Mantiene despierto el canal WebAudio (señal sub-audible de -86 dB) mientras la Hoja de Cotejo está abierta
   * con Voz ON para evitar que drivers Realtek SST, Bluetooth o FxSound duerman el parlante tras unos segundos.
   */
  public setKeepAlive(enabled: boolean) {
    this.keepAliveDesired = enabled;
    if (!enabled || this.isMuted || !this.voiceEnabled) {
      this.stopKeepAliveNode();
      return;
    }
    if (this.unlocked) {
      this.startKeepAliveNode();
    }
  }

  private startKeepAliveNode() {
    if (typeof window === 'undefined') return;
    if (this.keepAliveOsc) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    try {
      const ctx = this.getAudioContext();
      if (!ctx || ctx.state !== 'running') return;
      if (typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') return;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(20, ctx.currentTime);
      // -86 dB: totalmente inaudible para el oído humano, suficiente para mantener abierto el stream WASAPI/Bluetooth
      gain.gain.setValueAtTime(0.00005, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);

      this.keepAliveOsc = osc;
      this.keepAliveGain = gain;
    } catch {
      // ignore
    }
  }

  private stopKeepAliveNode() {
    if (this.keepAliveOsc) {
      try {
        this.keepAliveOsc.stop();
        this.keepAliveOsc.disconnect();
      } catch {
        // ignore
      }
      this.keepAliveOsc = null;
    }
    if (this.keepAliveGain) {
      try {
        this.keepAliveGain.disconnect();
      } catch {
        // ignore
      }
      this.keepAliveGain = null;
    }
  }

  /**
   * Desbloquea AudioContext (usado por BIP + Voz HD) y precalienta el fallback SAPI5 en silencio.
   */
  public primeAudio(options?: { skipWarmupUtterance?: boolean }) {
    if (typeof window === 'undefined') return;
    this.unlocked = true;

    try {
      const ctx = this.getAudioContext();
      if (ctx) {
        if (ctx.state === 'suspended') {
          void ctx
            .resume()
            .then(() => {
              if (this.keepAliveDesired && !this.isMuted && this.voiceEnabled) {
                this.startKeepAliveNode();
              }
            })
            .catch(() => {});
        } else if (this.keepAliveDesired && !this.isMuted && this.voiceEnabled) {
          this.startKeepAliveNode();
        }
      }
    } catch {
      // ignore
    }

    if (!('speechSynthesis' in window)) return;

    try {
      this.initVoices();
      const synth = window.speechSynthesis;
      if (synth.paused) {
        synth.resume();
      }

      if (
        !options?.skipWarmupUtterance &&
        !this.ttsWarmedUp &&
        !this.isMuted &&
        this.voiceEnabled &&
        !synth.speaking &&
        !synth.pending &&
        typeof SpeechSynthesisUtterance !== 'undefined'
      ) {
        this.ttsWarmedUp = true;
        const warmup = new SpeechSynthesisUtterance(' ');
        const bestVoice = this.getBestSpanishVoice();
        if (bestVoice) {
          warmup.voice = bestVoice;
          warmup.lang = bestVoice.lang || 'es-MX';
        } else {
          warmup.lang = 'es-MX';
        }
        warmup.volume = 0;
        warmup.rate = 2.0;

        this.activeUtterances.add(warmup);
        const cleanupWarmup = () => {
          this.activeUtterances.delete(warmup);
          this.refreshVoices();
        };
        warmup.onend = cleanupWarmup;
        warmup.onerror = cleanupWarmup;

        synth.speak(warmup);
      }
    } catch {
      // ignore
    }
  }

  private setupAutoUnlock() {
    if (typeof window === 'undefined') return;

    const unlock = () => {
      this.primeAudio();
      if (this.unlocked && this.ttsWarmedUp && this.cachedVoices.length > 0) {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        window.removeEventListener('touchstart', unlock, true);
      }
    };

    // Fase CAPTURE (true) para que e.stopImmediatePropagation() del interceptor de pistola nunca bloquee el desbloqueo
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
    window.addEventListener('touchstart', unlock, { capture: true, passive: true });
  }

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    return this.ctx;
  }

  private withRunningAudioContext(fn: (ctx: AudioContext) => void) {
    const ctx = this.getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (this.keepAliveDesired && !this.isMuted && this.voiceEnabled) {
            this.startKeepAliveNode();
          }
          fn(ctx);
        })
        .catch(() => {
          try {
            fn(ctx);
          } catch {
            // ignore
          }
        });
      return;
    }

    fn(ctx);
  }

  private putRamAudioBuffer(cacheKey: string, buffer: AudioBuffer) {
    if (this.ramAudioCache.has(cacheKey)) {
      this.ramAudioCache.delete(cacheKey);
    } else if (this.ramAudioCache.size >= MAX_RAM_BUFFERS) {
      const oldestKey = this.ramAudioCache.keys().next().value;
      if (oldestKey) this.ramAudioCache.delete(oldestKey);
    }
    this.ramAudioCache.set(cacheKey, buffer);
  }

  private async decodeAudioBytes(arrayBuffer: ArrayBuffer): Promise<AudioBuffer | null> {
    const ctx = this.getAudioContext();
    if (!ctx || typeof ctx.decodeAudioData !== 'function') return null;
    try {
      // Copiar buffer porque decodeAudioData puede transferir/desvincular el ArrayBuffer original
      const copy = arrayBuffer.slice(0);
      return await ctx.decodeAudioData(copy);
    } catch {
      return null;
    }
  }

  private async readFromPersistentCache(cacheKey: string): Promise<ArrayBuffer | null> {
    if (typeof window === 'undefined' || !('caches' in window)) return null;
    try {
      const cache = await window.caches.open(TTS_CACHE_NAME);
      const cachedRes = await cache.match(this.getCacheRequestUrl(cacheKey));
      if (!cachedRes) return null;
      const buf = await cachedRes.arrayBuffer();
      return buf.byteLength > 0 ? buf : null;
    } catch {
      return null;
    }
  }

  private async writeToPersistentCache(cacheKey: string, arrayBuffer: ArrayBuffer): Promise<void> {
    if (typeof window === 'undefined' || !('caches' in window)) return;
    if (typeof Response === 'undefined') return;
    try {
      const cache = await window.caches.open(TTS_CACHE_NAME);
      const res = new Response(arrayBuffer.slice(0), {
        headers: {
          'Content-Type': 'audio/mpeg',
          'X-Cached-At': String(Date.now())
        }
      });
      await cache.put(this.getCacheRequestUrl(cacheKey), res);

      // Poda suave si el caché persistente supera el límite
      const keys = await cache.keys();
      if (keys.length > MAX_PERSISTENT_CACHE_ENTRIES) {
        const overflow = keys.length - MAX_PERSISTENT_CACHE_ENTRIES + 40;
        for (let i = 0; i < Math.min(overflow, keys.length); i++) {
          await cache.delete(keys[i]);
        }
      }
    } catch {
      // Ignorar si almacenamiento está lleno o en modo privado restrictivo
    }
  }

  private isNeuralAvailable(): boolean {
    if (!this.neuralTtsEnabled) return false;
    if (typeof fetch !== 'function') return false;
    if (Date.now() < this.neuralTtsCooldownUntil) return false;
    const ctx = this.getAudioContext();
    if (!ctx || typeof ctx.decodeAudioData !== 'function') return false;
    return true;
  }

  /**
   * Obtiene el AudioBuffer de voz HD desde L1 RAM → L2 Cache Storage → /api/ai/tts.
   * Deduplica peticiones simultáneas para el mismo texto.
   */
  private loadNeuralAudioBuffer(cleanText: string): Promise<AudioBuffer | null> {
    const cacheKey = this.getCacheKey(cleanText);
    const ramHit = this.ramAudioCache.get(cacheKey);
    if (ramHit) {
      // Actualizar orden LRU
      this.ramAudioCache.delete(cacheKey);
      this.ramAudioCache.set(cacheKey, ramHit);
      return Promise.resolve(ramHit);
    }

    const existingPromise = this.pendingAudioLoads.get(cacheKey);
    if (existingPromise) return existingPromise;

    const loader = (async (): Promise<AudioBuffer | null> => {
      try {
        // 1. Intentar L2 Cache Storage persistente del navegador (0 llamadas de red)
        const cachedBytes = await this.readFromPersistentCache(cacheKey);
        if (cachedBytes) {
          const decoded = await this.decodeAudioBytes(cachedBytes);
          if (decoded) {
            this.putRamAudioBuffer(cacheKey, decoded);
            return decoded;
          }
        }

        if (!this.isNeuralAvailable()) return null;

        // 2. Pedir audio MP3 HD al endpoint autenticado /api/ai/tts
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const abortTimer = controller ? setTimeout(() => controller.abort(), 5000) : null;

        let res: Response;
        try {
          res = await fetch('/api/ai/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: cleanText }),
            ...(controller ? { signal: controller.signal } : {})
          });
        } finally {
          if (abortTimer) clearTimeout(abortTimer);
        }

        if (!res.ok) {
          if (res.status === 401 || res.status === 403 || res.status === 503) {
            this.neuralTtsCooldownUntil = Date.now() + NEURAL_FAILURE_COOLDOWN_MS;
          }
          return null;
        }

        const rawBytes = await res.arrayBuffer();
        if (!rawBytes || rawBytes.byteLength === 0) return null;

        const decoded = await this.decodeAudioBytes(rawBytes);
        if (!decoded) return null;

        this.putRamAudioBuffer(cacheKey, decoded);
        void this.writeToPersistentCache(cacheKey, rawBytes);
        return decoded;
      } catch {
        return null;
      } finally {
        this.pendingAudioLoads.delete(cacheKey);
      }
    })();

    this.pendingAudioLoads.set(cacheKey, loader);
    return loader;
  }

  /**
   * Precarga en segundo plano los nombres únicos de la Hoja de Cotejo + frases fijas ("No encontrado", "Encontrado")
   * en L1 RAM + L2 Cache Storage para que al pistolear suenen en 0 ms por el canal WebAudio del BIP.
   */
  public prefetchTexts(texts: string[], options?: { maxItems?: number; concurrency?: number }) {
    if (typeof window === 'undefined') return;
    if (this.isMuted || !this.voiceEnabled || !this.isNeuralAvailable()) return;

    const maxItems = options?.maxItems ?? 60;
    const concurrency = Math.max(1, Math.min(4, options?.concurrency ?? 3));

    const uniqueClean: string[] = [];
    const seen = new Set<string>();

    for (const raw of texts) {
      if (uniqueClean.length >= maxItems) break;
      const clean = normalizeTextForSpeech(raw);
      if (!clean || clean.length > 155) continue;
      if (seen.has(clean)) continue;
      seen.add(clean);

      const cacheKey = this.getCacheKey(clean);
      if (this.ramAudioCache.has(cacheKey) || this.pendingAudioLoads.has(cacheKey)) {
        continue;
      }
      uniqueClean.push(clean);
    }

    if (uniqueClean.length === 0) return;

    let cursor = 0;
    const worker = async () => {
      while (cursor < uniqueClean.length) {
        if (this.isMuted || !this.voiceEnabled || !this.isNeuralAvailable()) return;
        const item = uniqueClean[cursor++];
        if (!item) continue;
        await this.loadNeuralAudioBuffer(item);
      }
    };

    const workerCount = Math.min(concurrency, uniqueClean.length);
    for (let i = 0; i < workerCount; i++) {
      void worker();
    }
  }

  private stopActiveAudioBufferVoice() {
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.onended = null;
        this.activeVoiceSource.stop();
        this.activeVoiceSource.disconnect();
      } catch {
        // ignore
      }
      this.activeVoiceSource = null;
    }
  }

  private playAudioBufferVoice(buffer: AudioBuffer, token: number, startDelayMs: number = 0) {
    if (token !== this.speechGeneration) return;
    this.stopActiveAudioBufferVoice();
    this.cancelBrowserSpeechOnly();

    this.withRunningAudioContext((ctx) => {
      if (token !== this.speechGeneration) return;
      try {
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        source.buffer = buffer;
        gain.gain.setValueAtTime(Math.min(1.25, Math.max(0.9, this.volume * 1.1)), ctx.currentTime);
        source.connect(gain);
        gain.connect(ctx.destination);

        this.activeVoiceSource = source;
        this.lastSpokenStarted = true;

        source.onended = () => {
          if (this.activeVoiceSource === source) {
            this.activeVoiceSource = null;
          }
          try {
            source.disconnect();
            gain.disconnect();
          } catch {
            // ignore
          }
        };

        const startAt = ctx.currentTime + Math.max(0, startDelayMs) / 1000;
        source.start(startAt);
      } catch (err) {
        console.warn('WebAudio TTS playback error:', err);
      }
    });
  }

  private cancelBrowserSpeechOnly() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        const synth = window.speechSynthesis;
        if (synth.speaking || synth.pending) {
          synth.cancel();
        }
      } catch {
        // ignore
      }
    }
  }

  private waitForVoices(maxWaitMs: number = 260): Promise<SpeechSynthesisVoice[]> {
    const existing = this.refreshVoices();
    if (existing.length > 0) {
      return Promise.resolve(existing);
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return Promise.resolve([]);
    }

    return new Promise((resolve) => {
      let done = false;
      let pollTimer: ReturnType<typeof setTimeout> | null = null;
      let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

      const finish = () => {
        if (done) return;
        done = true;
        if (pollTimer) clearTimeout(pollTimer);
        if (timeoutTimer) clearTimeout(timeoutTimer);
        const idx = this.voiceWaiters.indexOf(finish);
        if (idx !== -1) this.voiceWaiters.splice(idx, 1);
        resolve(this.refreshVoices());
      };

      this.voiceWaiters.push(finish);

      pollTimer = setTimeout(() => {
        if (this.refreshVoices().length > 0) {
          finish();
        }
      }, 100);

      timeoutTimer = setTimeout(finish, maxWaitMs);
    });
  }

  private getBestSpanishVoice(): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = this.cachedVoices.length > 0 ? this.cachedVoices : this.refreshVoices();
    return selectBestSpanishVoice(voices);
  }

  private clearAllSpeechTimers() {
    if (this.speechTimer) {
      clearTimeout(this.speechTimer);
      this.speechTimer = null;
    }
    if (this.startWatchdogTimer) {
      clearTimeout(this.startWatchdogTimer);
      this.startWatchdogTimer = null;
    }
    if (this.endWatchdogTimer) {
      clearTimeout(this.endWatchdogTimer);
      this.endWatchdogTimer = null;
    }
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (muted) {
      this.speechGeneration += 1;
      this.clearAllSpeechTimers();
      this.stopActiveAudioBufferVoice();
      this.stopKeepAliveNode();
      this.lastSpokenStarted = false;
      this.cancelBrowserSpeechOnly();
    } else if (this.keepAliveDesired && this.voiceEnabled && this.unlocked) {
      this.startKeepAliveNode();
    }
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVoiceEnabled(enabled: boolean) {
    this.voiceEnabled = enabled;
    if (!enabled) {
      this.speechGeneration += 1;
      this.clearAllSpeechTimers();
      this.stopActiveAudioBufferVoice();
      this.stopKeepAliveNode();
      this.lastSpokenStarted = false;
      this.cancelBrowserSpeechOnly();
    } else if (this.keepAliveDesired && !this.isMuted && this.unlocked) {
      this.startKeepAliveNode();
    }
  }

  public getVoiceEnabled(): boolean {
    return this.voiceEnabled;
  }

  public setNeuralTtsEnabled(enabled: boolean) {
    this.neuralTtsEnabled = enabled;
  }

  // 1. Sonido de Éxito: Bip agudo doble y limpio (Match encontrado)
  public playSuccess(options?: { ignoreMute?: boolean }) {
    if (this.isMuted && !options?.ignoreMute) return;
    try {
      this.withRunningAudioContext((ctx) => {
        const now = ctx.currentTime;
        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(this.volume * 0.4, now);
        masterGain.connect(ctx.destination);

        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(880, now);
        gain1.gain.setValueAtTime(0.3, now);
        gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc1.connect(gain1);
        gain1.connect(masterGain);
        osc1.start(now);
        osc1.stop(now + 0.08);

        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(1320, now + 0.07);
        gain2.gain.setValueAtTime(0.35, now + 0.07);
        gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc2.connect(gain2);
        gain2.connect(masterGain);
        osc2.start(now + 0.07);
        osc2.stop(now + 0.2);
      });

      this.triggerHaptic([60, 40, 80]);
    } catch (e) {
      console.warn('Audio playSuccess error:', e);
    }
  }

  // 2. Sonido de Duplicado: Advertencia de código ya escaneado
  public playDuplicate() {
    if (this.isMuted) return;
    try {
      this.withRunningAudioContext((ctx) => {
        const now = ctx.currentTime;
        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(this.volume * 0.45, now);
        masterGain.connect(ctx.destination);

        [0, 0.13].forEach((offset) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(587.33, now + offset);
          gain.gain.setValueAtTime(0.35, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.01, now + offset + 0.1);
          osc.connect(gain);
          gain.connect(masterGain);
          osc.start(now + offset);
          osc.stop(now + offset + 0.1);
        });
      });

      this.triggerHaptic([100, 50, 100]);
    } catch (e) {
      console.warn('Audio playDuplicate error:', e);
    }
  }

  // 3. Sonido de Error / No Encontrado: Zumbido grave de rechazo
  public playNotFound() {
    if (this.isMuted) return;
    try {
      this.withRunningAudioContext((ctx) => {
        const now = ctx.currentTime;
        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(this.volume * 0.45, now);
        masterGain.connect(ctx.destination);

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.linearRampToValueAtTime(150, now + 0.28);

        gain.gain.setValueAtTime(0.35, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.28);

        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now);
        osc.stop(now + 0.28);
      });

      this.triggerHaptic([250]);
    } catch (e) {
      console.warn('Audio playNotFound error:', e);
    }
  }

  // 4. Sonido de Importación / Carga de Lista
  public playBulkLoaded() {
    if (this.isMuted) return;
    try {
      this.withRunningAudioContext((ctx) => {
        const now = ctx.currentTime;
        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(this.volume * 0.35, now);
        masterGain.connect(ctx.destination);

        const freqs = [440, 554.37, 659.25, 880];
        freqs.forEach((freq, idx) => {
          const offset = idx * 0.06;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + offset);
          gain.gain.setValueAtTime(0.25, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.15);
          osc.connect(gain);
          gain.connect(masterGain);
          osc.start(now + offset);
          osc.stop(now + offset + 0.15);
        });
      });
    } catch (e) {
      console.warn('Audio playBulkLoaded error:', e);
    }
  }

  // 5. Sonido sutil cuando un compañero escanea en tiempo real
  public playPeerScan() {
    if (this.isMuted) return;
    try {
      this.withRunningAudioContext((ctx) => {
        const now = ctx.currentTime;
        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(this.volume * 0.2, now);
        masterGain.connect(ctx.destination);

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1046.5, now);
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now);
        osc.stop(now + 0.09);
      });
    } catch (e) {
      console.warn('Audio playPeerScan error:', e);
    }
  }

  private async speakWithBrowserFallback(
    cleanText: string,
    token: number,
    ignoreMute: boolean,
    force: boolean
  ) {
    if (token !== this.speechGeneration) return;
    if ((this.isMuted && !ignoreMute) || (!this.voiceEnabled && !force)) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (typeof SpeechSynthesisUtterance === 'undefined') return;

    const dynamicEndWatchdogMs = Math.min(12000, Math.max(5500, cleanText.length * 140 + 2500));

    const dispatchUtterance = (attempt: number) => {
      if (token !== this.speechGeneration) return;
      if ((this.isMuted && !ignoreMute) || (!this.voiceEnabled && !force)) return;

      try {
        const synth = window.speechSynthesis;
        if (synth.paused) {
          synth.resume();
        }

        const utterance = new SpeechSynthesisUtterance(cleanText);
        this.activeUtterances.add(utterance);
        this.ttsWarmedUp = true;

        const bestVoice = this.getBestSpanishVoice();
        if (bestVoice) {
          utterance.voice = bestVoice;
          utterance.lang = bestVoice.lang || 'es-MX';
        } else {
          utterance.lang = 'es-MX';
        }

        utterance.rate = 1.06;
        utterance.pitch = 1.0;
        utterance.volume = Math.max(0.85, this.volume);

        let started = false;
        let startedAt = 0;
        let settled = false;

        const clearOwnTimers = () => {
          if (token !== this.speechGeneration) return;
          if (this.startWatchdogTimer) {
            clearTimeout(this.startWatchdogTimer);
            this.startWatchdogTimer = null;
          }
          if (this.endWatchdogTimer) {
            clearTimeout(this.endWatchdogTimer);
            this.endWatchdogTimer = null;
          }
        };

        utterance.onstart = () => {
          started = true;
          startedAt = Date.now();
          this.lastBrowserSpeakAt = startedAt;
          if (token === this.speechGeneration) {
            this.lastSpokenStarted = true;
            if (this.startWatchdogTimer) {
              clearTimeout(this.startWatchdogTimer);
              this.startWatchdogTimer = null;
            }
          }
        };

        utterance.onend = () => {
          settled = true;
          this.activeUtterances.delete(utterance);
          if (token !== this.speechGeneration) return;
          clearOwnTimers();

          // Detectar corte prematuro típico de Windows SAPI5 tras inactividad (< 180ms para palabras >= 6 letras)
          const elapsed = startedAt > 0 ? Date.now() - startedAt : 0;
          if (attempt === 0 && cleanText.length >= 6 && elapsed > 0 && elapsed < 180) {
            this.speechTimer = setTimeout(() => {
              dispatchUtterance(1);
            }, 90);
          }
        };

        utterance.onerror = (ev: SpeechSynthesisErrorEvent | Event) => {
          settled = true;
          this.activeUtterances.delete(utterance);
          if (token !== this.speechGeneration) return;
          clearOwnTimers();

          const errCode = (ev as SpeechSynthesisErrorEvent)?.error || '';
          const isIntentionalCancel = errCode === 'canceled' || errCode === 'interrupted';

          if (!started && !isIntentionalCancel && attempt === 0) {
            this.refreshVoices();
            this.speechTimer = setTimeout(() => {
              dispatchUtterance(1);
            }, 110);
            return;
          }
          this.lastSpokenStarted = false;
        };

        synth.speak(utterance);

        // Watchdog de arranque (950ms): si Chrome/SAPI5 tragó silenciosamente el primer speak(), reintentar 1 vez
        this.startWatchdogTimer = setTimeout(() => {
          this.startWatchdogTimer = null;
          if (started || settled || token !== this.speechGeneration) return;

          try {
            synth.cancel();
          } catch {
            // ignore
          }
          this.activeUtterances.delete(utterance);

          if (attempt === 0) {
            this.refreshVoices();
            this.speechTimer = setTimeout(() => {
              dispatchUtterance(1);
            }, 110);
          } else {
            this.lastSpokenStarted = false;
          }
        }, 950);

        // Watchdog de finalización proporcional al largo del nombre
        this.endWatchdogTimer = setTimeout(() => {
          this.endWatchdogTimer = null;
          if (settled || token !== this.speechGeneration) return;
          try {
            if (synth.speaking) {
              synth.cancel();
            }
          } catch {
            // ignore
          }
          this.activeUtterances.delete(utterance);
        }, dynamicEndWatchdogMs);
      } catch (err) {
        console.warn('Speech synthesis speak error:', err);
      }
    };

    await this.waitForVoices(260);
    if (token !== this.speechGeneration) return;
    if ((this.isMuted && !ignoreMute) || (!this.voiceEnabled && !force)) return;

    try {
      const synth = window.speechSynthesis;
      const wasIdleLong = this.lastBrowserSpeakAt > 0 && Date.now() - this.lastBrowserSpeakAt > 8000;
      if (synth.speaking || synth.pending || wasIdleLong) {
        synth.cancel();
        this.speechTimer = setTimeout(() => {
          dispatchUtterance(0);
        }, 90);
      } else {
        dispatchUtterance(0);
      }
    } catch (e) {
      console.warn('Speech synthesis error:', e);
    }
  }

  // 6. Síntesis de voz híbrida:
  //    (1) Si está en RAM -> reproduce en 0ms directo por AudioContext (mismo canal infalible del BIP).
  //    (2) Si está en Cache Storage o /api/ai/tts responde <= 1.2s -> reproduce HD por AudioContext y cachea.
  //    (3) Si tarda > 1.2s o falla red -> cae al instante al fallback local SAPI5 blindado mientras termina de cachear HD.
  public speak(text: string, options?: SpeakOptions) {
    const ignoreMute = !!options?.ignoreMute;
    const force = !!options?.force;
    if ((this.isMuted && !ignoreMute) || (!this.voiceEnabled && !force)) return;
    if (typeof window === 'undefined') return;

    const cleanText = normalizeTextForSpeech(text);
    if (!cleanText) return;

    const nowMs = Date.now();
    if (
      !force &&
      this.lastSpokenStarted &&
      cleanText === this.lastSpokenText &&
      nowMs - this.lastSpokenAt < 250
    ) {
      return;
    }
    this.lastSpokenText = cleanText;
    this.lastSpokenAt = nowMs;
    this.lastSpokenStarted = false;

    const token = ++this.speechGeneration;
    this.clearAllSpeechTimers();
    this.stopActiveAudioBufferVoice();

    const delayMs = options?.delayMs ?? 30;
    const useNeural = !options?.preferLocalOnly && this.isNeuralAvailable();

    // Ruta ultrarrápida (0ms): AudioBuffer ya decodificado en L1 RAM -> programar directo en el reloj de AudioContext
    if (useNeural) {
      const cacheKey = this.getCacheKey(cleanText);
      const ramHit = this.ramAudioCache.get(cacheKey);
      if (ramHit) {
        this.ramAudioCache.delete(cacheKey);
        this.ramAudioCache.set(cacheKey, ramHit);
        this.playAudioBufferVoice(ramHit, token, delayMs);
        return;
      }
    }

    const runHybridPipeline = async () => {
      if (token !== this.speechGeneration) return;
      if ((this.isMuted && !ignoreMute) || (!this.voiceEnabled && !force)) return;

      if (useNeural) {
        const startedAt = Date.now();
        const loadPromise = this.loadNeuralAudioBuffer(cleanText);

        // Esperar hasta NEURAL_WAIT_BUDGET_MS (1.2s) por voz HD; si no llega, pasar al fallback local
        const buffer = await new Promise<AudioBuffer | null>((resolve) => {
          let finished = false;
          const budgetTimer = setTimeout(() => {
            if (finished) return;
            finished = true;
            resolve(null);
          }, NEURAL_WAIT_BUDGET_MS);

          void loadPromise.then((res) => {
            if (finished) return;
            finished = true;
            clearTimeout(budgetTimer);
            resolve(res);
          });
        });

        if (token !== this.speechGeneration) return;
        if ((this.isMuted && !ignoreMute) || (!this.voiceEnabled && !force)) return;

        if (buffer) {
          const elapsed = Date.now() - startedAt;
          const remainingDelay = Math.max(0, delayMs - elapsed);
          this.playAudioBufferVoice(buffer, token, remainingDelay);
          return;
        }
      }

      // Fallback local blindado (si no hubo red, /api/ai/tts tardó > 1.2s, o modo local)
      await this.speakWithBrowserFallback(cleanText, token, ignoreMute, force);
    };

    // Si usamos neural y aún no está en RAM, lanzar la carga en paralelo durante el delayMs del BIP para ganar ~165ms!
    if (useNeural) {
      void runHybridPipeline();
      return;
    }

    this.speechTimer = setTimeout(() => {
      this.speechTimer = null;
      void runHybridPipeline();
    }, delayMs);
  }

  // Feedback integral de escaneo WR: Bip limpio + Voz HD por el mismo AudioContext (sin solaparse con el bip)
  public announceScanResult(params: {
    status: 'FOUND' | 'NOT_FOUND';
    clientName?: string;
  }) {
    if (this.isMuted) return;

    this.primeAudio({ skipWarmupUtterance: true });

    if (params.status === 'FOUND') {
      this.playSuccess();
      if (this.voiceEnabled) {
        const spokenName =
          params.clientName &&
          params.clientName !== 'CLIENTE AMEX' &&
          params.clientName !== 'NO ASIGNADO' &&
          params.clientName !== '[NOMBRE]'
            ? params.clientName
            : 'Encontrado';
        this.speak(spokenName, { delayMs: 165 });
      }
      return;
    }

    this.playNotFound();
    if (this.voiceEnabled) {
      this.speak('No encontrado', { delayMs: 210 });
    }
  }

  // Botón de prueba rápida de voz para verificar parlantes y síntesis en el navegador
  public testVoice() {
    this.primeAudio({ skipWarmupUtterance: true });
    this.playSuccess({ ignoreMute: true });
    this.speak('Voz de escáner Amex activada', {
      force: true,
      ignoreMute: true,
      delayMs: 165
    });
  }

  // 7. Vibración háptica en celulares y tablets
  public triggerHaptic(pattern: number[] = [80]) {
    if (typeof window !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignorar si el navegador bloquea vibración
      }
    }
  }
}

export const soundEffects = new SoundSynthesizer();
