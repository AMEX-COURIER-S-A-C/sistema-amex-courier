import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  normalizeTextForSpeech,
  selectBestSpanishVoice,
  trimLeadingAudioSilence,
  SoundSynthesizer
} from '@/lib/audio/soundEffects';

function makeVoice(partial: Partial<SpeechSynthesisVoice>): SpeechSynthesisVoice {
  return {
    default: false,
    lang: 'es-MX',
    localService: true,
    name: 'Microsoft Sabina',
    voiceURI: 'Microsoft Sabina',
    ...partial
  };
}

describe('normalizeTextForSpeech', () => {
  it('normaliza nombres AMEX en mayúsculas con barras preservando el nombre completo', () => {
    expect(normalizeTextForSpeech('AMEX / FREDDIE RENZO RIVERA RIOS')).toBe(
      'Amex Freddie Renzo Rivera Rios'
    );
    expect(normalizeTextForSpeech('AMEX AMC ANTONY VALDERRAMA')).toBe(
      'Amex AMC Antony Valderrama'
    );
    expect(normalizeTextForSpeech('AMEX INK JOSE ANTONIO FLORES PAZ')).toBe(
      'Amex Ink Jose Antonio Flores Paz'
    );
    expect(normalizeTextForSpeech('AMEX NICOLAS AMASIFUEN DE PAZ')).toBe(
      'Amex Nicolas Amasifuen de Paz'
    );
    expect(normalizeTextForSpeech('RUTAALESKA')).toBe('Rutaaleska');
  });

  it('limpia corchetes, caracteres de control, correos y separadores sin romper frases mixtas', () => {
    expect(normalizeTextForSpeech('[JUAN_PEREZ]\r\n')).toBe('Juan Perez');
    expect(normalizeTextForSpeech('No encontrado')).toBe('No encontrado');
    expect(normalizeTextForSpeech('maria.garcia@gmail.com')).toBe('maria garcia');
    expect(normalizeTextForSpeech('   ')).toBe('');
  });
});

describe('trimLeadingAudioSilence', () => {
  it('recorta el silencio inicial del MP3 dejando solo ~8ms de ataque limpio', () => {
    const sampleRate = 1000; // 1 muestra = 1ms para aserciones exactas
    const samples = new Float32Array(600);
    // Primeros 180ms en silencio, luego voz audible (0.35) del 180 al 599
    samples.fill(0.001, 0, 180);
    samples.fill(0.35, 180, 600);

    const makeMockBuffer = (data: Float32Array): AudioBuffer =>
      ({
        sampleRate,
        length: data.length,
        numberOfChannels: 1,
        duration: data.length / sampleRate,
        getChannelData: () => data
      }) as unknown as AudioBuffer;

    const mockCtx = {
      createBuffer: (_ch: number, len: number) => makeMockBuffer(new Float32Array(len))
    } as unknown as AudioContext;

    const trimmed = trimLeadingAudioSilence(makeMockBuffer(samples), mockCtx);
    // Debe recortar 180 - 8 = 172 muestras, quedando 428 muestras
    expect(trimmed.length).toBe(428);
    expect(trimmed.getChannelData(0)[8]).toBeCloseTo(0.35, 3);
  });
});

describe('selectBestSpanishVoice', () => {
  it('prioriza siempre voces locales offline sobre voces remotas de Google en Chromium', () => {
    const remotePe = makeVoice({
      name: 'Google español (Perú)',
      lang: 'es-PE',
      localService: false
    });
    const localMx = makeVoice({
      name: 'Microsoft Sabina - Spanish (Mexico)',
      lang: 'es-MX',
      localService: true
    });
    const localEn = makeVoice({
      name: 'Microsoft David',
      lang: 'en-US',
      localService: true
    });

    const chosen = selectBestSpanishVoice([localEn, remotePe, localMx]);
    expect(chosen?.name).toBe('Microsoft Sabina - Spanish (Mexico)');
  });

  it('soporta formatos de idioma con guion bajo y minúsculas (es_pe, es-419)', () => {
    const localEs = makeVoice({ name: 'Helena', lang: 'es-ES', localService: true });
    const localPe = makeVoice({ name: 'Camila', lang: 'es_pe', localService: true });

    expect(selectBestSpanishVoice([localEs, localPe])?.name).toBe('Camila');
    expect(selectBestSpanishVoice([])).toBeNull();
    expect(selectBestSpanishVoice([makeVoice({ lang: 'en-US' })])).toBeNull();
  });
});

describe('SoundSynthesizer (Híbrido AudioContext HD + presets de velocidad + Fallback SAPI5)', () => {
  const originalWindow = globalThis.window;
  const originalUtterance = globalThis.SpeechSynthesisUtterance;
  const originalFetch = globalThis.fetch;

  let mockVoices: SpeechSynthesisVoice[];
  let voicesChangedListeners: Array<() => void>;
  let spokenUtterances: Array<any>;
  let playedBufferSources: Array<{ buffer: any; startedAt: number; stopped: boolean }>;
  let windowListeners: Array<{ type: string; capture: boolean; fn: () => void }>;
  let synthMock: any;
  let audioCtxResumeSpy: ReturnType<typeof vi.fn<() => Promise<void>>>;
  let decodeAudioDataSpy: ReturnType<typeof vi.fn<(buf: ArrayBuffer) => Promise<AudioBuffer>>>;
  let persistentCacheStore: Map<string, Response>;
  let storageMap: Map<string, string>;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    mockVoices = [];
    voicesChangedListeners = [];
    spokenUtterances = [];
    playedBufferSources = [];
    windowListeners = [];
    persistentCacheStore = new Map();
    storageMap = new Map();
    audioCtxResumeSpy = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    decodeAudioDataSpy = vi.fn<(buf: ArrayBuffer) => Promise<AudioBuffer>>(async (buf) => {
      return { duration: 0.75, length: buf.byteLength } as unknown as AudioBuffer;
    });

    class MockUtterance {
      text: string;
      lang = '';
      voice: SpeechSynthesisVoice | null = null;
      volume = 1;
      rate = 1;
      pitch = 1;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((ev: any) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    synthMock = {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: vi.fn(() => mockVoices),
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'voiceschanged') voicesChangedListeners.push(cb);
      }),
      resume: vi.fn(() => {
        synthMock.paused = false;
      }),
      cancel: vi.fn(() => {
        synthMock.speaking = false;
        synthMock.pending = false;
      }),
      speak: vi.fn((utt: any) => {
        spokenUtterances.push(utt);
        synthMock.speaking = true;
      })
    };

    class MockAudioContext {
      state: AudioContextState = 'running';
      currentTime = 1.0;
      destination = {};
      resume = vi.fn(() => {
        this.state = 'running';
        return audioCtxResumeSpy();
      });
      decodeAudioData = decodeAudioDataSpy;
      createGain = () => ({
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn()
        },
        connect: vi.fn(),
        disconnect: vi.fn()
      });
      createOscillator = () => ({
        type: 'sine',
        frequency: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn()
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      });
      createBufferSource = () => {
        const record = { buffer: null as any, startedAt: -1, stopped: false };
        return {
          get buffer() {
            return record.buffer;
          },
          set buffer(val: any) {
            record.buffer = val;
          },
          onended: null as (() => void) | null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn((when?: number) => {
            record.startedAt = when ?? 0;
            playedBufferSources.push(record);
          }),
          stop: vi.fn(() => {
            record.stopped = true;
          })
        };
      };
    }

    const mockCaches = {
      open: vi.fn(async () => ({
        match: vi.fn(async (url: string) => persistentCacheStore.get(url)),
        put: vi.fn(async (url: string, res: Response) => {
          persistentCacheStore.set(url, res);
        }),
        keys: vi.fn(async () => Array.from(persistentCacheStore.keys())),
        delete: vi.fn(async (key: string) => persistentCacheStore.delete(key))
      })),
      delete: vi.fn(async () => true)
    };

    fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer
    });

    (globalThis as any).fetch = fetchSpy;
    (globalThis as any).SpeechSynthesisUtterance = MockUtterance;
    (globalThis as any).window = {
      speechSynthesis: synthMock,
      AudioContext: MockAudioContext,
      caches: mockCaches,
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => storageMap.set(k, v)
      },
      addEventListener: vi.fn((type: string, fn: () => void, opts?: any) => {
        const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        windowListeners.push({ type, capture, fn });
      }),
      removeEventListener: vi.fn()
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    (globalThis as any).window = originalWindow;
    (globalThis as any).SpeechSynthesisUtterance = originalUtterance;
    (globalThis as any).fetch = originalFetch;
  });

  it('registra auto-unlock en fase capture para que stopImmediatePropagation no bloquee el desbloqueo', () => {
    new SoundSynthesizer();
    const keydownListener = windowListeners.find((l) => l.type === 'keydown');
    const pointerListener = windowListeners.find((l) => l.type === 'pointerdown');
    expect(keydownListener?.capture).toBe(true);
    expect(pointerListener?.capture).toBe(true);
  });

  it('usa voz local SAPI5 por defecto (0 llamadas a /api/ai/tts) con separación clara tras el bip y cancelación paralela en t=0', async () => {
    mockVoices = [makeVoice({ name: 'Microsoft Sabina', lang: 'es-MX', localService: true })];
    const synth = new SoundSynthesizer();
    expect(synth.getVoiceSpeedPreset()).toBe('rapido');

    // Escaneo 1 (ENCONTRADO en modo Rápido -> 170ms tras inicio del bip)
    synth.announceScanResult({ status: 'FOUND', clientName: 'REINA SOFIA' });
    expect(fetchSpy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(150);
    expect(spokenUtterances.length).toBe(0);
    await vi.advanceTimersByTimeAsync(30);
    expect(spokenUtterances.length).toBe(1);
    expect(spokenUtterances[0].text).toBe('Reina Sofia');
    expect(spokenUtterances[0].rate).toBe(1.24);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Escaneo 2 mientras la voz anterior sigue hablando (modo Turbo -> 215ms para NO ENCONTRADO):
    // cancel() debe ejecutarse en t=0 (junto al bip) sin sumar +90ms extras después de 215ms
    synth.setVoiceSpeedPreset('turbo');
    expect(storageMap.get('amex_tts_speed_preset')).toBe('turbo');
    synthMock.speaking = true;

    synth.announceScanResult({ status: 'NOT_FOUND' });
    expect(synthMock.cancel).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(200);
    expect(spokenUtterances.length).toBe(1);
    await vi.advanceTimersByTimeAsync(20);
    expect(spokenUtterances.length).toBe(2);
    expect(spokenUtterances[1].text).toBe('No encontrado');
    expect(spokenUtterances[1].rate).toBe(1.42);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('si se habilita explícitamente modo neural, respeta caché por velocidad y activa cooldown ante 429/500', async () => {
    mockVoices = [makeVoice({ name: 'Microsoft Sabina', lang: 'es-MX', localService: true })];
    const synth = new SoundSynthesizer();
    synth.setNeuralTtsEnabled(true);
    expect(synth.getVoiceSpeedPreset()).toBe('rapido');

    synth.prefetchTexts(['RUTAALESKA', 'RUTAALESKA', 'No encontrado']);
    await vi.advanceTimersByTimeAsync(20);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(firstBody.speedPreset).toBe('rapido');

    synth.announceScanResult({ status: 'FOUND', clientName: 'RUTAALESKA' });
    expect(playedBufferSources.length).toBe(1);
    expect(playedBufferSources[0].startedAt).toBeCloseTo(1.17, 3);
    expect(spokenUtterances.length).toBe(0);

    // Cambiar a turbo actualiza localStorage, ajusta el delay a 155ms y pide audio con speedPreset=turbo
    synth.setVoiceSpeedPreset('turbo');
    expect(storageMap.get('amex_tts_speed_preset')).toBe('turbo');
    synth.prefetchTexts(['RUTAALESKA']);
    await vi.advanceTimersByTimeAsync(20);
    expect(JSON.parse(fetchSpy.mock.calls[2][1].body).speedPreset).toBe('turbo');

    synth.announceScanResult({ status: 'FOUND', clientName: 'RUTAALESKA' });
    expect(playedBufferSources[1].startedAt).toBeCloseTo(1.155, 3);

    // Si /api/ai/tts devuelve 429 o 500, activa cooldown y el siguiente escaneo NO vuelve a llamar a la red
    fetchSpy.mockResolvedValueOnce({ ok: false, status: 429 });
    synth.announceScanResult({ status: 'FOUND', clientName: 'CLIENTE SIN CREDITO' });
    await vi.advanceTimersByTimeAsync(30);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(spokenUtterances.length).toBe(1);

    synth.announceScanResult({ status: 'FOUND', clientName: 'OTRO CLIENTE' });
    await vi.advanceTimersByTimeAsync(200);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(spokenUtterances.length).toBe(2);
  });

  it('recupera audio desde caché persistente (L2) entre recargas con 0 llamadas de red cuando neural está habilitado', async () => {
    const firstSession = new SoundSynthesizer();
    firstSession.setNeuralTtsEnabled(true);
    firstSession.prefetchTexts(['RUTAALESKA']);
    await vi.advanceTimersByTimeAsync(20);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const secondSession = new SoundSynthesizer();
    secondSession.setNeuralTtsEnabled(true);
    secondSession.announceScanResult({ status: 'FOUND', clientName: 'RUTAALESKA' });
    await vi.advanceTimersByTimeAsync(20);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(playedBufferSources.length).toBe(1);
  });

  it('si /api/ai/tts supera el presupuesto de 1.2s en modo neural, cae automáticamente al fallback local SAPI5', async () => {
    mockVoices = [makeVoice({ name: 'Microsoft Sabina', lang: 'es-MX', localService: true })];

    let resolveSlowFetch!: (val: any) => void;
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSlowFetch = resolve;
        })
    );

    const synth = new SoundSynthesizer();
    synth.setNeuralTtsEnabled(true);
    synth.announceScanResult({ status: 'FOUND', clientName: 'CLIENTE NUEVO LENTO' });

    await vi.advanceTimersByTimeAsync(600);
    expect(spokenUtterances.length).toBe(0);

    await vi.advanceTimersByTimeAsync(650);
    expect(spokenUtterances.length).toBe(1);
    expect(spokenUtterances[0].text).toBe('Cliente Nuevo Lento');
    expect(spokenUtterances[0].voice?.name).toBe('Microsoft Sabina');
    expect(spokenUtterances[0].rate).toBe(1.24);

    resolveSlowFetch({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([9, 8, 7]).buffer
    });
    await vi.advanceTimersByTimeAsync(20);
    expect(persistentCacheStore.size).toBe(1);
  });

  it('en fallback local detecta corte prematuro de SAPI5 (< 180ms) y reintenta automáticamente', async () => {
    mockVoices = [makeVoice({ name: 'Microsoft Helena', lang: 'es-ES', localService: true })];
    const synth = new SoundSynthesizer();
    synth.setNeuralTtsEnabled(false);

    synth.speak('RUTAALESKA', { delayMs: 20 });
    await vi.advanceTimersByTimeAsync(25);
    expect(spokenUtterances.length).toBe(1);

    spokenUtterances[0].onstart?.();
    await vi.advanceTimersByTimeAsync(40);
    spokenUtterances[0].onend?.();

    await vi.advanceTimersByTimeAsync(100);
    expect(spokenUtterances.length).toBe(2);
    expect(spokenUtterances[1].text).toBe('Rutaaleska');
  });

  it('en fallback local espera carga asíncrona de voces y reintenta si no dispara onstart', async () => {
    const synth = new SoundSynthesizer();
    synth.setNeuralTtsEnabled(false);

    synth.announceScanResult({
      status: 'FOUND',
      clientName: 'AMEX / FREDDIE RENZO RIVERA RIOS'
    });

    await vi.advanceTimersByTimeAsync(180);
    expect(spokenUtterances.length).toBe(0);

    mockVoices = [
      makeVoice({ name: 'Google español', lang: 'es-ES', localService: false }),
      makeVoice({ name: 'Microsoft Sabina', lang: 'es-MX', localService: true })
    ];
    voicesChangedListeners.forEach((cb) => cb());
    await vi.advanceTimersByTimeAsync(5);

    expect(spokenUtterances.length).toBe(1);
    expect(spokenUtterances[0].text).toBe('Amex Freddie Renzo Rivera Rios');
    expect(spokenUtterances[0].voice?.name).toBe('Microsoft Sabina');

    await vi.advanceTimersByTimeAsync(960);
    expect(synthMock.cancel).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120);
    expect(spokenUtterances.length).toBe(2);
  });

  it('corta limpiamente un AudioBuffer anterior cuando entra un nuevo escaneo en ráfaga (modo neural)', async () => {
    const synth = new SoundSynthesizer();
    synth.setNeuralTtsEnabled(true);
    synth.prefetchTexts(['PRIMER CLIENTE', 'SEGUNDO CLIENTE']);
    await vi.advanceTimersByTimeAsync(20);

    synth.announceScanResult({ status: 'FOUND', clientName: 'PRIMER CLIENTE' });
    expect(playedBufferSources.length).toBe(1);
    expect(playedBufferSources[0].stopped).toBe(false);

    synth.announceScanResult({ status: 'FOUND', clientName: 'SEGUNDO CLIENTE' });
    expect(playedBufferSources[0].stopped).toBe(true);
    expect(playedBufferSources.length).toBe(2);
  });

  it('testVoice reproduce voz local incluso si el audio estaba silenciado', async () => {
    mockVoices = [makeVoice({ name: 'Microsoft Sabina', lang: 'es-MX', localService: true })];
    const synth = new SoundSynthesizer();
    synth.setMuted(true);

    synth.testVoice();
    await vi.advanceTimersByTimeAsync(200);

    expect(spokenUtterances.length).toBe(1);
    expect(spokenUtterances[0].text).toBe('Voz de escáner Amex activada');
    expect(synth.getIsMuted()).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
