import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  normalizeTextForSpeech,
  selectBestSpanishVoice,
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
  it('normaliza nombres AMEX en mayúsculas con barras a formato natural para SAPI5', () => {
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
  });

  it('limpia corchetes, caracteres de control, correos y separadores sin romper frases mixtas', () => {
    expect(normalizeTextForSpeech('[JUAN_PEREZ]\r\n')).toBe('Juan Perez');
    expect(normalizeTextForSpeech('No encontrado')).toBe('No encontrado');
    expect(normalizeTextForSpeech('maria.garcia@gmail.com')).toBe('maria garcia');
    expect(normalizeTextForSpeech('   ')).toBe('');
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

describe('SoundSynthesizer (cold start, retries y protección de cola)', () => {
  const originalWindow = globalThis.window;
  const originalUtterance = globalThis.SpeechSynthesisUtterance;

  let mockVoices: SpeechSynthesisVoice[];
  let voicesChangedListeners: Array<() => void>;
  let spokenUtterances: Array<any>;
  let windowListeners: Array<{ type: string; capture: boolean; fn: () => void }>;
  let synthMock: any;
  let audioCtxResumeSpy: ReturnType<typeof vi.fn<() => Promise<void>>>;

  beforeEach(() => {
    vi.useFakeTimers();
    mockVoices = [];
    voicesChangedListeners = [];
    spokenUtterances = [];
    windowListeners = [];
    audioCtxResumeSpy = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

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
      state: AudioContextState = 'suspended';
      currentTime = 0;
      destination = {};
      resume = vi.fn(() => {
        this.state = 'running';
        return audioCtxResumeSpy();
      });
      createGain = () => ({
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn()
        },
        connect: vi.fn()
      });
      createOscillator = () => ({
        type: 'sine',
        frequency: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn()
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      });
    }

    (globalThis as any).SpeechSynthesisUtterance = MockUtterance;
    (globalThis as any).window = {
      speechSynthesis: synthMock,
      AudioContext: MockAudioContext,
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
  });

  it('registra auto-unlock en fase capture para que stopImmediatePropagation no bloquee el desbloqueo', () => {
    new SoundSynthesizer();
    const keydownListener = windowListeners.find((l) => l.type === 'keydown');
    const pointerListener = windowListeners.find((l) => l.type === 'pointerdown');
    expect(keydownListener?.capture).toBe(true);
    expect(pointerListener?.capture).toBe(true);
  });

  it('espera la carga asíncrona de voces en el 1er pistoleo y habla con voz local en español tras el bip', async () => {
    const synth = new SoundSynthesizer();

    // 1er pistoleo con lista de voces inicialmente vacía (arranque en frío)
    synth.announceScanResult({
      status: 'FOUND',
      clientName: 'AMEX / FREDDIE RENZO RIVERA RIOS'
    });

    // A los 100ms todavía no debe pisar el bip (delayMs = 165ms)
    await vi.advanceTimersByTimeAsync(100);
    expect(spokenUtterances.length).toBe(0);

    // Al pasar 165ms empieza a esperar voces; simulamos que Chrome dispara voiceschanged 50ms después
    await vi.advanceTimersByTimeAsync(70);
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
  });

  it('reintenta automáticamente una vez si SAPI5/Chrome ignora silenciosamente el 1er speak (sin onstart)', async () => {
    mockVoices = [makeVoice({ name: 'Microsoft Helena', lang: 'es-ES', localService: true })];
    const synth = new SoundSynthesizer();

    synth.speak('ANTONY VALDERRAMA', { delayMs: 30 });
    await vi.advanceTimersByTimeAsync(35);
    expect(spokenUtterances.length).toBe(1);
    expect(spokenUtterances[0].text).toBe('Antony Valderrama');

    // Simulamos fallo silencioso: nunca se dispara onstart
    await vi.advanceTimersByTimeAsync(960);
    expect(synthMock.cancel).toHaveBeenCalledTimes(1);

    // Tras 110ms del retry debe disparar el 2do intento automáticamente
    await vi.advanceTimersByTimeAsync(120);
    expect(spokenUtterances.length).toBe(2);
    expect(spokenUtterances[1].text).toBe('Antony Valderrama');
  });

  it('protege el utterance nuevo frente a eventos onerror tardíos de una locución anterior cancelada', async () => {
    mockVoices = [makeVoice({ name: 'Microsoft Sabina', lang: 'es-MX', localService: true })];
    const synth = new SoundSynthesizer();

    synth.speak('PRIMER CLIENTE', { delayMs: 10 });
    await vi.advanceTimersByTimeAsync(15);
    const firstUtt = spokenUtterances[0];
    firstUtt.onstart?.();

    // Segundo escaneo en ráfaga interrumpe al primero
    synth.speak('SEGUNDO CLIENTE', { delayMs: 10 });
    await vi.advanceTimersByTimeAsync(15);
    expect(synthMock.cancel).toHaveBeenCalledTimes(1);

    // Esperar los 90ms de settle tras cancel()
    await vi.advanceTimersByTimeAsync(95);
    expect(spokenUtterances.length).toBe(2);
    const secondUtt = spokenUtterances[1];

    // Evento tardío de cancelación del 1er utterance NO debe interferir ni cancelar el 2do
    firstUtt.onerror?.({ error: 'canceled' });
    secondUtt.onstart?.();
    await vi.advanceTimersByTimeAsync(500);
    expect(synthMock.cancel).toHaveBeenCalledTimes(1);
    expect(secondUtt.text).toBe('Segundo Cliente');
  });

  it('primeAudio desbloquea AudioContext y ejecuta warm-up silencioso una sola vez', () => {
    mockVoices = [makeVoice({ name: 'Microsoft Sabina', lang: 'es-MX', localService: true })];
    const synth = new SoundSynthesizer();

    synth.primeAudio();
    expect(audioCtxResumeSpy).toHaveBeenCalledTimes(1);
    expect(spokenUtterances.length).toBe(1);
    expect(spokenUtterances[0].volume).toBe(0);

    // Segunda llamada no debe emitir otro warm-up
    spokenUtterances[0].onend?.();
    synthMock.speaking = false;
    synth.primeAudio();
    expect(spokenUtterances.length).toBe(1);
  });

  it('testVoice funciona incluso si el sintetizador estaba silenciado', async () => {
    mockVoices = [makeVoice({ name: 'Microsoft Sabina', lang: 'es-MX', localService: true })];
    const synth = new SoundSynthesizer();
    synth.setMuted(true);

    synth.testVoice();
    await vi.advanceTimersByTimeAsync(170);

    expect(spokenUtterances.length).toBe(1);
    expect(spokenUtterances[0].text).toBe('Voz de escáner Amex activada');
    expect(synth.getIsMuted()).toBe(true);
  });
});
