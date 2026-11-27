// Utilidad de sintetizador de audio y voz hablada (TTS) para escaneo con pistola láser y feedback háptico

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

/**
 * Normaliza un nombre o frase para pronunciación natural en voces TTS en español (Windows SAPI5 / Chrome / macOS).
 * - Elimina barras `/`, `|`, corchetes, guiones bajos y caracteres de control invisibles.
 * - Convierte cadenas en MAYÚSCULAS a Title Case natural para evitar que SAPI5 deletree palabras cortas
 *   (ej. "PAZ", "SOL", "LUZ", "RIOS", "AMEX"), preservando siglas legítimas como "AMC".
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
 * Selecciona la mejor voz en español disponible, priorizando siempre voces locales (offline)
 * para evitar cuelgues de red y cortes a mitad de frase de las voces remotas en Chromium.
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

    // Voces locales (SAPI5 / sistema operativo) son mucho más estables y no se cortan por red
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
}

export class SoundSynthesizer {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  private volume: number = 0.95;
  private voiceEnabled: boolean = true;
  private cachedVoices: SpeechSynthesisVoice[] = [];
  private voicesListenerAttached: boolean = false;
  private voiceWaiters: Array<() => void> = [];
  // Referencias fuertes en Set para evitar que el Garbage Collector de V8/Chrome destruya utterances en transición
  private activeUtterances: Set<SpeechSynthesisUtterance> = new Set();
  private speechGeneration: number = 0;
  private speechTimer: ReturnType<typeof setTimeout> | null = null;
  private startWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private endWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSpokenText: string = '';
  private lastSpokenAt: number = 0;
  private lastSpokenStarted: boolean = false;
  private unlocked: boolean = false;
  private ttsWarmedUp: boolean = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.initVoices();
      this.setupAutoUnlock();
    }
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

  /**
   * Desbloquea AudioContext y precalienta SpeechSynthesis (Windows SAPI5 / Chrome) en silencio
   * antes del primer escaneo real para evitar silencios, cortes o voz incorrecta en el 1er pistoleo.
   */
  public primeAudio(options?: { skipWarmupUtterance?: boolean }) {
    if (typeof window === 'undefined') return;
    this.unlocked = true;

    try {
      const ctx = this.getAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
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
          fn(ctx);
        })
        .catch(() => {
          // Intentar fallback síncrono si el navegador lo permite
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
      this.lastSpokenStarted = false;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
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
      this.lastSpokenStarted = false;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    }
  }

  public getVoiceEnabled(): boolean {
    return this.voiceEnabled;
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

        // Primer tono (880 Hz - La 5)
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

        // Segundo tono más agudo (1320 Hz - Mi 6)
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

        // Tono de advertencia doble
        [0, 0.13].forEach((offset) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(587.33, now + offset); // D5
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

        const freqs = [440, 554.37, 659.25, 880]; // Acorde mayor alegre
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
        osc.frequency.setValueAtTime(1046.5, now); // C6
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

  // 6. Síntesis de voz hablada en español blindada contra arranque en frío, bloqueos de Chrome, cancel races y GC
  public speak(text: string, options?: SpeakOptions) {
    const ignoreMute = !!options?.ignoreMute;
    const force = !!options?.force;
    if ((this.isMuted && !ignoreMute) || (!this.voiceEnabled && !force)) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (typeof SpeechSynthesisUtterance === 'undefined') return;

    const cleanText = normalizeTextForSpeech(text);
    if (!cleanText) return;

    const nowMs = Date.now();
    // Evitar doble disparo idéntico (< 250ms) solo si el anterior sí logró iniciar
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

    const delayMs = options?.delayMs ?? 30;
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

        utterance.rate = 1.04;
        utterance.pitch = 1.0;
        utterance.volume = Math.max(0.85, this.volume);

        let started = false;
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
          clearOwnTimers();
        };

        utterance.onerror = (ev: SpeechSynthesisErrorEvent | Event) => {
          settled = true;
          this.activeUtterances.delete(utterance);
          if (token !== this.speechGeneration) return;
          clearOwnTimers();

          const errCode = (ev as SpeechSynthesisErrorEvent)?.error || '';
          const isIntentionalCancel = errCode === 'canceled' || errCode === 'interrupted';

          if (!started && !isIntentionalCancel && attempt === 0) {
            // Recuperación automática si SAPI5/Chrome falló en frío en el primer intento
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

        // Watchdog de finalización proporcional al largo del nombre para destrabar colas remotas colgadas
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

    const runPipeline = async () => {
      if (token !== this.speechGeneration) return;
      if ((this.isMuted && !ignoreMute) || (!this.voiceEnabled && !force)) return;

      // Si las voces aún no terminaron de cargar en Chrome/Windows, esperar brevemente (máx. 260ms)
      // para evitar caer en voz en inglés o remota en el 1er pistoleo
      await this.waitForVoices(260);
      if (token !== this.speechGeneration) return;
      if ((this.isMuted && !ignoreMute) || (!this.voiceEnabled && !force)) return;

      try {
        const synth = window.speechSynthesis;
        if (synth.speaking || synth.pending) {
          synth.cancel();
          // En Chromium/Windows SAPI5 se requieren ~90ms tras cancel() para no cancelar el nuevo utterance
          this.speechTimer = setTimeout(() => {
            dispatchUtterance(0);
          }, 90);
        } else {
          dispatchUtterance(0);
        }
      } catch (e) {
        console.warn('Speech synthesis error:', e);
      }
    };

    // Diferir ligeramente fuera del ciclo síncrono de teclado/pistola (y dar aire al bip para no tapar el nombre)
    this.speechTimer = setTimeout(() => {
      this.speechTimer = null;
      void runPipeline();
    }, delayMs);
  }

  // Feedback integral de escaneo WR: Bip limpio + Voz hablada separada (sin solaparse con el bip)
  public announceScanResult(params: {
    status: 'FOUND' | 'NOT_FOUND';
    clientName?: string;
  }) {
    if (this.isMuted) return;

    // Asegurar AudioContext + voces sin encolar un warm-up que compita con esta locución real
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
        // El bip de éxito dura 200ms: iniciar voz a 165ms permite entrada nítida sin comerse la 1ra sílaba
        this.speak(spokenName, { delayMs: 165 });
      }
      return;
    }

    // NOT_FOUND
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
