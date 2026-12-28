import OpenAI from 'openai';

function getOpenAiKey(): string {
  return process.env.OPENAI_API_KEY || '';
}

/**
 * Configuración central de modelos OpenAI del sistema:
 * - Todo el sistema (DNI Matrix, Facturas, Boletas Shalom, Manifiestos TIB): `gpt-6.1-terra`
 * - Exclusivo para el Módulo de Rótulos: `gpt-6-luna`
 * Ambos operan en OpenAI Responses API con `service_tier: "auto"` y `reasoning: { effort: "low" }`.
 */
export const OPENAI_TERRA_DEFAULT_MODEL = 'gpt-6.1-terra' as const;
export const OPENAI_ROTULO_LUNA_MODEL = 'gpt-6-luna' as const;
export const OPENAI_DEFAULT_SERVICE_TIER = 'auto' as const;

// Alias de retrocompatibilidad para consumidores y pruebas existentes
export const OPENAI_SOL_ULTIMATE_MODEL = OPENAI_TERRA_DEFAULT_MODEL;
export const OPENAI_ULTIMATE_SERVICE_TIER = OPENAI_DEFAULT_SERVICE_TIER;

export const DEFAULT_OPENAI_MODEL = OPENAI_TERRA_DEFAULT_MODEL;
export const FAST_TEXT_MODEL = OPENAI_TERRA_DEFAULT_MODEL;
export const MANIFEST_AI_MODEL = OPENAI_TERRA_DEFAULT_MODEL;
export const SHALOM_AI_MODEL = OPENAI_TERRA_DEFAULT_MODEL;
export const ROTULO_AI_MODEL = OPENAI_ROTULO_LUNA_MODEL;
export const RUTA_AI_MODEL = OPENAI_TERRA_DEFAULT_MODEL;
export const DNI_AI_MODEL = OPENAI_TERRA_DEFAULT_MODEL;

/**
 * Esquemas JSON estrictos (Structured Outputs)
 * Compilados con gramática libre de contexto por OpenAI para máxima velocidad y 0 errores
 */
export const DNI_JSON_SCHEMA = {
  name: 'dni_extraction',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      dni: { type: 'string', description: 'Número del documento de 8 dígitos para DNI o 9 dígitos para CE' },
      mrz_line1: { type: 'string', description: 'Copia literal de la línea MRZ I<PER... si es visible, o cadena vacía' },
      nombres: { type: 'string', description: 'Pre nombres de la persona en mayúsculas' },
      apellidos: { type: 'string', description: 'Primer y segundo apellido de la persona en mayúsculas' },
      nombre_completo: { type: 'string', description: 'Nombres y apellidos completos en mayúsculas' }
    },
    required: ['dni', 'mrz_line1', 'nombres', 'apellidos', 'nombre_completo'],
    additionalProperties: false
  }
} as const;

export const DNI_BATCH_JSON_SCHEMA = {
  name: 'dni_batch_extraction',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            slot_id: { type: 'number', description: 'Número exacto del slot_id indicado antes de cada imagen' },
            dni: { type: 'string', description: 'Número del documento de 8 dígitos para DNI o 9 dígitos para CE' },
            mrz_line1: { type: 'string', description: 'Copia literal de la línea MRZ I<PER... si es visible, o cadena vacía' },
            nombres: { type: 'string', description: 'Pre nombres de la persona en mayúsculas' },
            apellidos: { type: 'string', description: 'Primer y segundo apellido de la persona en mayúsculas' },
            nombre_completo: { type: 'string', description: 'Nombres y apellidos completos en mayúsculas' }
          },
          required: ['slot_id', 'dni', 'mrz_line1', 'nombres', 'apellidos', 'nombre_completo'],
          additionalProperties: false
        }
      }
    },
    required: ['items'],
    additionalProperties: false
  }
} as const;

export const INVOICE_JSON_SCHEMA = {
  name: 'invoice_extraction',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      tracking: { type: 'string', description: 'Número de rastreo de la compra' },
      invoice_number: { type: 'string', description: 'Número de factura' },
      descripcion_mercancia: { type: 'string', description: 'Descripción breve de la mercancía' },
      peso_kg: { type: 'number', description: 'Peso en kilogramos' },
      valor_usd: { type: 'number', description: 'Valor total en dólares USD' }
    },
    required: ['tracking', 'invoice_number', 'descripcion_mercancia', 'peso_kg', 'valor_usd'],
    additionalProperties: false
  }
} as const;

export const ROTULO_JSON_SCHEMA = {
  name: 'rotulo_extraction',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      pedidos: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            siglas: { type: 'string' },
            totalCajas: { type: 'string' },
            agencia: { type: 'string', enum: ['SHALOM', 'CRUZ DEL SUR', 'OLVA', 'OTRA'] },
            agenciaOtra: { type: 'string' },
            nombre: { type: 'string' },
            dni: { type: 'string' },
            celular: { type: 'string' },
            destino: { type: 'string' },
            remitente: { type: 'string' }
          },
          required: ['siglas', 'totalCajas', 'agencia', 'agenciaOtra', 'nombre', 'dni', 'celular', 'destino', 'remitente'],
          additionalProperties: false
        }
      }
    },
    required: ['pedidos'],
    additionalProperties: false
  }
} as const;

export const SHALOM_BOLETA_JSON_SCHEMA = {
  name: 'shalom_boleta_extraction',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      nro_orden: { type: 'string', description: 'Número de orden o guía de Shalom impreso en negrita (7 a 9 dígitos, ej: 95294190)' },
      codigo: { type: 'string', description: 'Código alfanumérico corto de retiro o seguimiento en agencia (ej: 7HH7)' },
      fecha_emision: { type: 'string', description: 'Fecha de emisión en formato YYYY-MM-DD' },
      destinatario_nombre: { type: 'string', description: 'Nombres y apellidos completos de quien recibe en mayúsculas' },
      destinatario_dni: { type: 'string', description: 'DNI (8 dígitos) o RUC (11 dígitos) del destinatario' },
      destinatario_telefono: { type: 'string', description: 'Número de celular o teléfono del destinatario (9 dígitos)' },
      destino: { type: 'string', description: 'Ciudad y agencia Shalom de destino en mayúsculas' },
      tipo_entrega: { type: 'string', description: 'ENTREGAR EN AGENCIA o ENTREGA A DOMICILIO' },
      forma_pago: { type: 'string', description: 'PAGO_DESTINO (Pendiente de Pago) o PAGADO (Contado)' },
      descripcion: { type: 'string', description: 'Descripción de la encomienda (ej: BULTO, PAQUETE, CAJA)' },
      cantidad: { type: 'number', description: 'Cantidad de bultos o piezas (entero, default 1)' },
      peso: { type: 'number', description: 'Peso o volumen numérico decimal en Kg' },
      monto_total: { type: 'number', description: 'Importe total en Soles (PEN)' }
    },
    required: [
      'nro_orden',
      'codigo',
      'fecha_emision',
      'destinatario_nombre',
      'destinatario_dni',
      'destinatario_telefono',
      'destino',
      'tipo_entrega',
      'forma_pago',
      'descripcion',
      'cantidad',
      'peso',
      'monto_total'
    ],
    additionalProperties: false
  }
} as const;

/**
 * Singleton del Cliente OpenAI:
 * Mantiene conexiones TLS/HTTP persistentes y reutiliza el cliente.
 */
let openAiClientInstance: OpenAI | null = null;

export function getOpenAiClient(): OpenAI {
  if (!openAiClientInstance) {
    const apiKey = getOpenAiKey();
    if (!apiKey) {
      throw new Error('OPENAI_API_KEY no está configurada en las variables de entorno.');
    }
    openAiClientInstance = new OpenAI({ apiKey });
  }
  return openAiClientInstance;
}

/**
 * Opciones dinámicas para el modelo OpenAI configurado (GPT-6.1 Terra / GPT-6 Luna).
 */
export function getOpenAiModelOptions(maxTokens = 500, _modelOverride?: string) {
  return {
    max_completion_tokens: maxTokens,
    reasoning_effort: 'low' as const
  };
}

/**
 * Separa el MIME type y el string Base64 puro de un Data URL
 */
export function parseBase64Data(dataUrl: string): { mimeType: string; base64: string } {
  if (dataUrl.startsWith('data:')) {
    const commaIndex = dataUrl.indexOf(',');
    const mimeMatch = dataUrl.substring(0, commaIndex).match(/data:([^;]+)/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const base64 = dataUrl.substring(commaIndex + 1);
    return { mimeType, base64 };
  }
  return { mimeType: 'image/jpeg', base64: dataUrl };
}

/**
 * Parseo directo y optimizado de JSON devuelto por los modelos de IA
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseAiJsonResponse<T = any>(rawText?: string | null): T {
  if (!rawText) return {} as T;
  const trimmed = rawText.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      // Seguir al fallback de limpieza
    }
  }
  const cleanJson = trimmed.replace(/```json/gi, '').replace(/```/g, '').trim();
  return JSON.parse(cleanJson || '{}');
}

export interface UltrafastResponseResult {
  text: string;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cached_tokens?: number;
    attempt_count?: number;
    hedged?: boolean;
    model: string;
    service_tier: string;
  };
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

/**
 * Ejecuta una llamada usando la Responses API (/v1/responses) de OpenAI
 * con modelo `gpt-6.1-terra` por defecto (o `gpt-6-luna` cuando el módulo de Rótulos lo indique),
 * `service_tier: "auto"`, `reasoning: { effort: "low" }` y Structured Outputs (JSON Schema estricto).
 */
export async function callOpenAiResponsesUltrafast(params: {
  model?: string;
  serviceTier?: 'auto' | 'default' | 'flex' | 'priority' | 'ultrafast';
  prompt?: string;
  instructions?: string;
  text?: string;
  imageBase64?: string;
  imageMimeType?: string;
  imageDetail?: 'auto' | 'high' | 'low';
  images?: Array<{
    label?: string;
    imageBase64: string;
    imageMimeType?: string;
    detail?: 'auto' | 'high' | 'low';
  }>;
  pdfBase64?: string;
  pdfFilename?: string;
  maxOutputTokens?: number;
  timeoutMs?: number;
  attemptTimeoutsMs?: number[];
  /** Si el intento 1 supera este umbral sin responder, dispara un intento espejo en paralelo y aborta al perdedor */
  hedgeAfterMs?: number;
  store?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  jsonSchema?: { name: string; strict?: boolean; schema: Record<string, any> };
}): Promise<UltrafastResponseResult> {
  const apiKey = getOpenAiKey();
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY no está configurada en las variables de entorno.');
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const contentList: any[] = [];

  // Colocar texto estático antes de imágenes dinámicas mejora el prompt prefix caching
  if (params.prompt && params.prompt.trim()) {
    contentList.push({
      type: 'input_text',
      text: params.prompt
    });
  }

  if (params.text && params.text.trim()) {
    contentList.push({
      type: 'input_text',
      text: `Texto del pedido a interpretar:\n${params.text.trim()}`
    });
  }

  if (params.imageBase64) {
    const parsed = parseBase64Data(params.imageBase64);
    const mimeType = params.imageMimeType || parsed.mimeType || 'image/jpeg';
    contentList.push({
      type: 'input_image',
      image_url: `data:${mimeType};base64,${parsed.base64}`,
      detail: params.imageDetail || 'high'
    });
  }

  if (params.images && params.images.length > 0) {
    for (const imgItem of params.images) {
      if (imgItem.label) {
        contentList.push({
          type: 'input_text',
          text: imgItem.label
        });
      }
      const parsed = parseBase64Data(imgItem.imageBase64);
      const mimeType = imgItem.imageMimeType || parsed.mimeType || 'image/jpeg';
      contentList.push({
        type: 'input_image',
        image_url: `data:${mimeType};base64,${parsed.base64}`,
        detail: imgItem.detail || params.imageDetail || 'high'
      });
    }
  }

  if (params.pdfBase64) {
    const parsed = parseBase64Data(params.pdfBase64);
    contentList.push({
      type: 'input_file',
      filename: params.pdfFilename || 'document.pdf',
      file_data: `data:application/pdf;base64,${parsed.base64}`
    });
  }

  const resolvedModel = params.model || OPENAI_TERRA_DEFAULT_MODEL;
  const resolvedServiceTier = params.serviceTier || OPENAI_DEFAULT_SERVICE_TIER;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const payload: Record<string, any> = {
    model: resolvedModel,
    service_tier: resolvedServiceTier,
    reasoning: { effort: 'low' },
    store: params.store ?? false,
    input: [
      {
        role: 'user',
        content: contentList
      }
    ]
  };

  if (params.instructions && params.instructions.trim()) {
    payload.instructions = params.instructions.trim();
  }

  if (params.maxOutputTokens) {
    payload.max_output_tokens = params.maxOutputTokens;
  }

  if (params.jsonSchema) {
    payload.text = {
      format: {
        type: 'json_schema',
        name: params.jsonSchema.name,
        strict: params.jsonSchema.strict ?? true,
        schema: params.jsonSchema.schema
      }
    };
  }

  const serializedBody = JSON.stringify(payload);
  const fallbackTimeout = params.timeoutMs ?? 24_000;
  const attemptTimeouts =
    params.attemptTimeoutsMs && params.attemptTimeoutsMs.length > 0
      ? params.attemptTimeoutsMs
      : [fallbackTimeout, fallbackTimeout];

  type RetryableError = Error & { retryable?: boolean };

  const executeSingleAttempt = async (
    currentTimeoutMs: number,
    externalController?: AbortController
  ): Promise<UltrafastResponseResult> => {
    const controller = externalController ?? new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, currentTimeoutMs);

    try {
      const res = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: serializedBody,
        signal: controller.signal
      });

      if (!res.ok) {
        const errText = await res.text();
        const httpErr: RetryableError = new Error(
          `[OpenAI ${resolvedModel} HTTP ${res.status}]: ${errText.substring(0, 300)}`
        );
        httpErr.retryable = isRetryableHttpStatus(res.status);
        throw httpErr;
      }

      const json = await res.json();
      if (json.status === 'incomplete' && json.incomplete_details?.reason === 'max_output_tokens') {
        const truncErr: RetryableError = new Error(
          'La respuesta de IA fue truncada por límite de tokens de salida.'
        );
        truncErr.retryable = false;
        throw truncErr;
      }

      let outputText = '';
      for (const item of json.output || []) {
        if (item.type === 'message') {
          for (const c of item.content || []) {
            if (c.type === 'output_text' && c.text) {
              outputText = c.text;
              break;
            }
          }
        }
        if (outputText) break;
      }

      const usage = json.usage || {};
      const inputDetails = (usage.input_tokens_details || {}) as { cached_tokens?: number };
      return {
        text: outputText || '{}',
        usage: {
          prompt_tokens: Number(usage.input_tokens || 0),
          completion_tokens: Number(usage.output_tokens || 0),
          total_tokens: Number(usage.total_tokens || 0),
          cached_tokens: Number(inputDetails.cached_tokens || 0),
          attempt_count: 1,
          hedged: false,
          model: resolvedModel,
          service_tier: json.service_tier || resolvedServiceTier
        }
      };
    } catch (err) {
      if (timedOut) {
        const timeoutErr: RetryableError = new DOMException(
          'The operation was aborted due to timeout',
          'TimeoutError'
        );
        timeoutErr.retryable = true;
        throw timeoutErr;
      }
      const normalized: RetryableError = err instanceof Error ? err : new Error(String(err));
      if (normalized.retryable === undefined) {
        const isCancelledByPeer =
          Boolean(externalController?.signal.aborted) && normalized.name === 'AbortError';
        normalized.retryable =
          !isCancelledByPeer &&
          (normalized.name === 'TimeoutError' ||
            normalized.name === 'AbortError' ||
            normalized.name === 'TypeError' ||
            !normalized.message.includes('HTTP '));
      }
      throw normalized;
    } finally {
      clearTimeout(timer);
    }
  };

  // Modo especulativo (Hedged Request): evita esperar 10-35s si el primer worker de OpenAI se atasca.
  // Si el intento 1 responde rápido (< hedgeAfterMs), jamás dispara una segunda petición.
  if (params.hedgeAfterMs && params.hedgeAfterMs > 0) {
    const primaryTimeout = attemptTimeouts[0] ?? 15_000;
    const secondaryTimeout = attemptTimeouts[1] ?? primaryTimeout;
    const finalFallbackTimeout = attemptTimeouts[2] ?? 20_000;

    const runHedgedWave = (): Promise<UltrafastResponseResult> =>
      new Promise((resolve, reject) => {
        const c1 = new AbortController();
        const c2 = new AbortController();
        let settled = false;
        let hedgeLaunched = false;
        let active = 1;
        let lastErr: RetryableError | null = null;
        let hedgeTimer: ReturnType<typeof setTimeout> | null = null;

        const clearHedgeTimer = () => {
          if (hedgeTimer) {
            clearTimeout(hedgeTimer);
            hedgeTimer = null;
          }
        };

        const finishSuccess = (result: UltrafastResponseResult, loser: AbortController) => {
          if (settled) return;
          settled = true;
          clearHedgeTimer();
          loser.abort();
          resolve({
            ...result,
            usage: {
              ...result.usage,
              attempt_count: hedgeLaunched ? 2 : 1,
              hedged: hedgeLaunched
            }
          });
        };

        const launchSecond = () => {
          if (settled || hedgeLaunched) return;
          hedgeLaunched = true;
          active++;
          executeSingleAttempt(secondaryTimeout, c2).then(
            (res) => finishSuccess(res, c1),
            (err: RetryableError) => handleAttemptError(err, false)
          );
        };

        const handleAttemptError = (err: RetryableError, fromFirst: boolean) => {
          if (settled) return;
          active--;
          lastErr = err;
          console.warn(
            `[OpenAI ${resolvedModel} ${fromFirst ? 'Intento 1' : 'Intento 2 (Hedge)'}]:`,
            err.message
          );

          if (!err.retryable) {
            settled = true;
            clearHedgeTimer();
            c1.abort();
            c2.abort();
            reject(err);
            return;
          }

          if (fromFirst && !hedgeLaunched) {
            clearHedgeTimer();
            launchSecond();
            return;
          }

          if (active <= 0) {
            settled = true;
            clearHedgeTimer();
            reject(lastErr);
          }
        };

        hedgeTimer = setTimeout(() => {
          if (!settled && !hedgeLaunched) {
            console.info(
              `[OpenAI ${resolvedModel} Hedge]: Intento 1 superó ${params.hedgeAfterMs}ms, lanzando petición espejo...`
            );
            launchSecond();
          }
        }, params.hedgeAfterMs);

        executeSingleAttempt(primaryTimeout, c1).then(
          (res) => finishSuccess(res, c2),
          (err: RetryableError) => handleAttemptError(err, true)
        );
      });

    try {
      return await runHedgedWave();
    } catch (waveErr) {
      const normalized = waveErr as RetryableError;
      if (normalized?.retryable && attemptTimeouts.length >= 3) {
        console.warn(`[OpenAI ${resolvedModel} Intento 3/3]: Reintento final de recuperación...`);
        return await executeSingleAttempt(finalFallbackTimeout);
      }
      throw waveErr;
    }
  }

  const totalAttempts = attemptTimeouts.length;
  let lastError: RetryableError | null = null;

  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    const currentTimeoutMs = attemptTimeouts[attempt - 1];
    try {
      return await executeSingleAttempt(currentTimeoutMs).then((res) => ({
        ...res,
        usage: {
          ...res.usage,
          attempt_count: attempt,
          hedged: false
        }
      }));
    } catch (err) {
      lastError = (err instanceof Error ? err : new Error(String(err))) as RetryableError;
      const isTimeout = lastError.name === 'TimeoutError' || lastError.name === 'AbortError';

      console.warn(`[OpenAI ${resolvedModel} Intento ${attempt}/${totalAttempts}]:`, lastError.message);

      if (attempt < totalAttempts && lastError.retryable) {
        await new Promise((r) => setTimeout(r, isTimeout ? 200 : 450));
        continue;
      }
      break;
    }
  }

  throw lastError || new Error(`Error al invocar ${resolvedModel} en OpenAI Responses API.`);
}

/**
 * Analiza facturas de compra/invoices para el módulo de inventario usando exclusivamente GPT-6.1 Terra
 */
export async function analyzeInvoiceDocument(fileBase64: string, mimeType: string) {
  const prompt = `Analiza esta factura de compra/invoice de paquete importado. 
Extrae la siguiente información en formato JSON estricto:
{
  "tracking": "número de rastreo de la tienda o courier si aparece",
  "invoice_number": "número de factura/invoice de la compra",
  "descripcion_mercancia": "breve descripción del producto comprado",
  "peso_kg": 0.0,
  "valor_usd": 0.00
}
Si algún valor no es visible, retorna cadena vacía o 0.
Devuelve exclusivamente un objeto JSON válido con los campos solicitados.`;

  const isPdf = (mimeType || '').toLowerCase().includes('pdf');

  const response = await callOpenAiResponsesUltrafast({
    prompt,
    ...(isPdf
      ? { pdfBase64: fileBase64, pdfFilename: 'invoice.pdf' }
      : { imageBase64: fileBase64, imageMimeType: mimeType || 'image/jpeg' }),
    maxOutputTokens: 350,
    jsonSchema: INVOICE_JSON_SCHEMA
  });

  return parseAiJsonResponse(response.text);
}

/**
 * Analiza la imagen del anverso del DNI para extraer nombres, apellidos y número de DNI automáticamente
 */
export interface ExtractedDniResult {
  nombre_completo: string;
  dni?: string;
  nombres?: string;
  apellidos?: string;
  mrz_verified?: boolean;
  needs_review?: boolean;
  review_reason?: string;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens?: number;
    model: string;
  };
}

export interface ExtractedDniBatchItem extends ExtractedDniResult {
  slotId: number;
}

export interface ExtractedDniBatchResult {
  items: ExtractedDniBatchItem[];
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens?: number;
    model: string;
  };
}

/**
 * Normaliza el número de documento extraído por IA:
 * - Si viene un DNI de 8 dígitos con dígito verificador separado por guion/espacio (ej. "CUI 76219579-3"),
 *   conserva únicamente los 8 dígitos principales.
 * - Conserva intactos los Carnets de Extranjería (CE) de 9 dígitos sin truncarlos.
 * - Descarta códigos internos de 6 dígitos (ubigeo/lote de emisión en DNIe).
 */
export function normalizeExtractedDocumentNumber(rawValue: unknown): string {
  const original = String(rawValue ?? '').trim();
  if (!original) return '';

  const strippedPrefix = original
    .replace(/^(?:CUI|DNI|C\.?E\.?|N°|NO\.?)\s*:?\s*/i, '')
    .trim();

  const hyphenDniMatch = strippedPrefix.match(/^(\d{8})\s*[-–—\s]\s*[0-9A-Za-z]$/);
  if (hyphenDniMatch) {
    return hyphenDniMatch[1];
  }

  const cleaned = strippedPrefix.replace(/[^0-9A-Za-z]/g, '').trim().toUpperCase();

  if (/^\d{6}$/.test(cleaned)) {
    return '';
  }

  return cleaned;
}

/**
 * Calcula el dígito verificador estándar ICAO 9303 (módulo 10 con pesos cíclicos 7, 3, 1).
 * Usado en la zona MRZ (I<PER<8_DÍGITOS><CHECK>) de los DNI peruanos.
 */
export function computeIcaoCheckDigit(rawField: string): number {
  const weights = [7, 3, 1];
  const upper = rawField.toUpperCase();
  let sum = 0;

  for (let i = 0; i < upper.length; i++) {
    const ch = upper[i];
    let val = 0;
    if (ch >= '0' && ch <= '9') {
      val = ch.charCodeAt(0) - 48;
    } else if (ch >= 'A' && ch <= 'Z') {
      val = ch.charCodeAt(0) - 55; // A=10 .. Z=35
    } else if (ch === '<') {
      val = 0;
    }
    sum += val * weights[i % 3];
  }

  return sum % 10;
}

export interface MrzReconciliationResult {
  dni: string;
  mrzVerified: boolean;
  needsReview: boolean;
  reviewReason?: string;
}

/**
 * Concilia el DNI leído en campos visuales con la línea MRZ (`I<PER08797206<5...`).
 * - Si el MRZ contiene 8 dígitos y su dígito verificador ICAO 9303 es matemáticamente válido,
 *   prioriza y auto-corrige el DNI (rescatando errores por reflejo en la esquina superior).
 * - Si el MRZ está presente pero su dígito verificador no coincide, marca `needsReview = true`
 *   para disparar el reintento automático en alta nitidez o revisión visual.
 */
export function verifyAndReconcileDniWithMrz(
  rawDni: unknown,
  rawMrzLine1: unknown
): MrzReconciliationResult {
  const visualDni = normalizeExtractedDocumentNumber(rawDni);
  const compactMrz = String(rawMrzLine1 ?? '')
    .toUpperCase()
    .replace(/\s+/g, '');

  const mrzMatch = compactMrz.match(/I<?PER(\d{8})<?(\d)/);
  if (mrzMatch) {
    const mrzDni = mrzMatch[1];
    const expectedCheck = Number(mrzMatch[2]);
    const computedCheck = computeIcaoCheckDigit(mrzDni);

    if (computedCheck === expectedCheck) {
      return {
        dni: mrzDni,
        mrzVerified: true,
        needsReview: false,
      };
    }

    return {
      dni: visualDni || mrzDni,
      mrzVerified: false,
      needsReview: true,
      reviewReason: 'El dígito verificador MRZ no coincide; verifica el número de DNI.',
    };
  }

  // Sin MRZ visible (ej. Carnet de Extranjería o foto recortada)
  if (/^\d{8}$/.test(visualDni) || /^\d{9}$/.test(visualDni)) {
    return {
      dni: visualDni,
      mrzVerified: false,
      needsReview: false,
    };
  }

  return {
    dni: visualDni,
    mrzVerified: false,
    needsReview: true,
    reviewReason: visualDni
      ? `Documento con longitud inusual (${visualDni.length} caracteres).`
      : 'No se pudo leer un número de DNI (8 dígitos) o CE (9 dígitos) válido.',
  };
}

function buildNormalizedPersonFields(raw: {
  dni?: unknown;
  mrz_line1?: unknown;
  nombres?: unknown;
  apellidos?: unknown;
  nombre_completo?: unknown;
}): Pick<
  ExtractedDniResult,
  'dni' | 'nombres' | 'apellidos' | 'nombre_completo' | 'mrz_verified' | 'needs_review' | 'review_reason'
> {
  const nombres = String(raw.nombres || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const apellidos = String(raw.apellidos || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const rawFull = String(raw.nombre_completo || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const nombreCompleto = rawFull || [nombres, apellidos].filter(Boolean).join(' ').trim();

  const reconciled = verifyAndReconcileDniWithMrz(raw.dni, raw.mrz_line1);
  const isPeruvianDni8 = /^\d{8}$/.test(reconciled.dni);
  const fullNameTokens = nombreCompleto ? nombreCompleto.split(/\s+/).filter(Boolean) : [];
  const surnameTokens = apellidos ? apellidos.split(/\s+/).filter(Boolean) : [];
  const possibleMissingSecondSurname =
    isPeruvianDni8 &&
    Boolean(nombreCompleto) &&
    (fullNameTokens.length < 3 || (surnameTokens.length > 0 && surnameTokens.length < 2));

  const needsReview = reconciled.needsReview || !nombreCompleto || possibleMissingSecondSurname;
  const reviewReason =
    reconciled.reviewReason ||
    (!nombreCompleto
      ? 'No se pudieron leer los nombres completos.'
      : possibleMissingSecondSurname
      ? 'Posible segundo apellido faltante; verifica o reintenta en alta nitidez.'
      : undefined);

  return {
    dni: reconciled.dni,
    nombres,
    apellidos,
    nombre_completo: nombreCompleto,
    mrz_verified: reconciled.mrzVerified,
    needs_review: needsReview,
    review_reason: reviewReason,
  };
}

const DNI_SINGLE_INSTRUCTIONS = `Extrae datos del anverso de un documento de identidad del Perú (DNI azul/amarillo 1.0, DNIe 2.0/3.0 o Carnet de Extranjería CE), sin importar inclinación o reflejos.
Reglas estrictas:
- dni: 8 dígitos (esquina superior derecha antes del guion verificador en "DNI/CUI", o tras "I<PER" en MRZ) o 9 dígitos si es CE. NUNCA uses el código ubigeo de 6 dígitos (junto a Sexo/Nacimiento) ni el N° de tarjeta de 10 dígitos.
- mrz_line1: copia literal de la línea inferior que empieza con "I<PER..." si es visible (incluyendo el dígito verificador), o "" si no existe.
- nombres: Pre Nombres en MAYÚSCULAS.
- apellidos: Primer Apellido + Segundo Apellido en MAYÚSCULAS leídos de los campos superiores (NO solo del MRZ, ya que el MRZ suele omitir el segundo apellido). Si un apellido es borroso/ilegible, NO lo inventes; devuelve solo lo legible.
- nombre_completo: "[NOMBRES] [APELLIDOS]" en MAYÚSCULAS sin símbolos extraños.
Si la imagen no es un documento o es totalmente ilegible, devuelve cadenas vacías.`;

const DNI_BATCH_INSTRUCTIONS = `Extrae datos de CADA anverso de documento peruano (DNI 1.0, DNIe 2.0/3.0 o CE) enviado en orden, devolviendo exactamente un objeto por cada slot_id indicado.
Reglas estrictas por imagen:
- slot_id: número exacto del encabezado previo a cada imagen.
- dni: 8 dígitos (esquina superior derecha antes del guion en "DNI/CUI", o tras "I<PER" en MRZ) o 9 dígitos si es CE. NUNCA uses el código ubigeo de 6 dígitos ni el N° de tarjeta de 10 dígitos.
- mrz_line1: copia literal de la línea "I<PER..." si es visible (con dígito verificador), o "".
- nombres: Pre Nombres en MAYÚSCULAS.
- apellidos: Primer Apellido + Segundo Apellido en MAYÚSCULAS desde los campos superiores. Si algo está borroso/ilegible, NO lo inventes.
- nombre_completo: "[NOMBRES] [APELLIDOS]" en MAYÚSCULAS sin símbolos extraños.`;

export async function extractDniNameFromImage(
  imageInput: string,
  options?: { detail?: 'auto' | 'high' }
): Promise<ExtractedDniResult> {
  const ultrafastResult = await callOpenAiResponsesUltrafast({
    instructions: DNI_SINGLE_INSTRUCTIONS,
    imageBase64: imageInput,
    imageDetail: options?.detail || 'high',
    maxOutputTokens: 450,
    hedgeAfterMs: 4_500,
    attemptTimeoutsMs: [15_000, 15_000],
    store: false,
    jsonSchema: DNI_JSON_SCHEMA
  });

  try {
    const parsed = parseAiJsonResponse(ultrafastResult.text);
    const normalized = buildNormalizedPersonFields(parsed);

    return {
      ...normalized,
      usage: {
        prompt_tokens: ultrafastResult.usage.prompt_tokens || 300,
        completion_tokens: ultrafastResult.usage.completion_tokens || 80,
        total_tokens: ultrafastResult.usage.total_tokens || 380,
        model: DNI_AI_MODEL
      }
    };
  } catch (err) {
    console.error('Error al parsear respuesta JSON de IA para DNI:', ultrafastResult.text, err);
    throw new Error('No se pudo procesar la respuesta de la Inteligencia Artificial.');
  }
}

/**
 * Extrae múltiples DNIs (1 a 6 imágenes) en una sola llamada multi-imagen a GPT-6.1 Terra,
 * reduciendo ~82 % los tokens de entrada y evitando throttling de concurrencia.
 */
export async function extractDniBatchFromImages(
  items: Array<{ slotId: number; imageBase64: string }>,
  options?: { detail?: 'auto' | 'high' }
): Promise<ExtractedDniBatchResult> {
  if (items.length === 0) {
    return { items: [] };
  }

  const detail = options?.detail || 'high';
  const ultrafastResult = await callOpenAiResponsesUltrafast({
    instructions: DNI_BATCH_INSTRUCTIONS,
    images: items.map((it) => ({
      label: `EXPEDIENTE slot_id=${it.slotId}:`,
      imageBase64: it.imageBase64,
      detail,
    })),
    maxOutputTokens: Math.min(2400, Math.max(450, 360 * items.length)),
    hedgeAfterMs: 6_500,
    attemptTimeoutsMs: [16_000, 16_000, 22_000],
    store: false,
    jsonSchema: DNI_BATCH_JSON_SCHEMA,
  });

  try {
    const parsed = parseAiJsonResponse(ultrafastResult.text);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawItems: any[] = Array.isArray(parsed?.items) ? parsed.items : [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bySlotId = new Map<number, any>();
    for (const raw of rawItems) {
      const id = Number(raw?.slot_id);
      if (Number.isInteger(id)) {
        bySlotId.set(id, raw);
      }
    }

    const mapped: ExtractedDniBatchItem[] = items.map((reqItem, index) => {
      const matched =
        bySlotId.get(reqItem.slotId) ??
        (rawItems.length === items.length ? rawItems[index] : null);

      if (!matched) {
        return {
          slotId: reqItem.slotId,
          dni: '',
          nombres: '',
          apellidos: '',
          nombre_completo: '',
          mrz_verified: false,
          needs_review: true,
          review_reason: 'La IA no devolvió resultado para este cupo.',
        };
      }

      return {
        slotId: reqItem.slotId,
        ...buildNormalizedPersonFields(matched),
      };
    });

    return {
      items: mapped,
      usage: {
        prompt_tokens: ultrafastResult.usage.prompt_tokens || 0,
        completion_tokens: ultrafastResult.usage.completion_tokens || 0,
        total_tokens: ultrafastResult.usage.total_tokens || 0,
        model: DNI_AI_MODEL,
      },
    };
  } catch (err) {
    console.error('Error al parsear respuesta JSON de IA para lote DNI:', ultrafastResult.text, err);
    throw new Error('No se pudo procesar la respuesta por lote de la Inteligencia Artificial.');
  }
}

export interface ExtractedRotuloData {
  siglas?: string;
  totalCajas?: string;
  agencia?: 'SHALOM' | 'CRUZ DEL SUR' | 'OLVA' | 'OTRA';
  agenciaOtra?: string;
  nombre?: string;
  dni?: string;
  celular?: string;
  destino?: string;
  remitente?: string;
  items?: ExtractedRotuloData[];
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    model: string;
  };
}

/**
 * AMEXito IA (GPT-6 Luna exclusivo para Rótulos): Interpreta capturas de pantalla de WhatsApp o textos no estructurados
 * y extrae todos los campos requeridos para el rótulo de agencias (individual o lista múltiple)
 */
export async function parseRotuloWithAi(input: {
  text?: string;
  imageBase64?: string;
}): Promise<ExtractedRotuloData> {
  const prompt = `Eres AMEXito IA, el asistente inteligente de AMEX Courier Perú especializado en logística y rotulación de agencias.
Tu objetivo es analizar el texto y/o la imagen de un mensaje de WhatsApp u orden de envío, y extraer de forma estructurada los datos del o los destinatarios para generar rótulos de agencia de transporte (Shalom, Olva, Cruz del Sur u otra).

IMPORTANTE: Si el contenido contiene MÁS DE UN PEDIDO O DESTINATARIO (ej: 2, 3, 4 o 5 personas distintas en un mismo mensaje de WhatsApp), extrae CADA UNO en una lista de pedidos.

Estructura de salida requerida en JSON:
{
  "pedidos": [
    {
      "siglas": "Código o clave del paquete alfanumérico (ej: 'CE79', 'CE39', 'CP89', 'CP58', 'CE150', 'CP 68'). Si no hay, dejar en blanco ''",
      "totalCajas": "Cantidad total de cajas o bultos solo el número (ej: '2 cajas' -> '2', '3 cajas' -> '3'. Si el mensaje NO menciona explícitamente cantidad de cajas o bultos, poner '0')",
      "agencia": "Debe ser exactamente una de estas 4 opciones en mayúsculas: 'SHALOM', 'CRUZ DEL SUR', 'OLVA', o 'OTRA'",
      "agenciaOtra": "Si la agencia fue 'OTRA', el nombre de dicha agencia (ej: 'MARVISUR', 'MÓVIL BUS'). Si es Shalom, Cruz del Sur u Olva, dejar en blanco ''",
      "nombre": "Nombres y apellidos completos del destinatario (en MAYÚSCULAS)",
      "dni": "Número de identificación del destinatario: DNI (8 dígitos), Carnet de Extranjería / CE (ej: '008619120'), o RUC (11 dígitos). Solo dígitos alfanuméricos limpios sin guiones",
      "celular": "Número telefónico o de celular del destinatario (ej: '934548741', '981081414'. Solo los 9 dígitos sin espacios ni guiones)",
      "destino": "Destino completo, departamento/ciudad, agencia de entrega y/o dirección de destino (ej: 'ANCASH - CASMA - CASMA SHALOM AV. MIGUEL GRAU', 'TACNA - AV. VIGIL - SHALOM', 'CHANCAY', 'CHIMBOTE (AV. JOSÉ GÁLVEZ 767)'). En MAYÚSCULAS",
      "remitente": "Siempre 'AMEX COURIER PERÚ' (fijo e inalterable)"
    }
  ]
}

Reglas estrictas:
1. Devuelve un objeto JSON con la propiedad "pedidos" conteniendo de 1 a N pedidos detectados.
2. Limpia los números de teléfono y documentos de espacios o guiones.
3. Si algún campo no se encuentra en el texto o imagen, devuelve cadena vacía "".
4. No inventes información; solo extrae lo que esté presente o se deduzca claramente del contexto.`;

  const isTextOnly = !input.imageBase64 && Boolean(input.text && input.text.trim());
  const maxTokens = isTextOnly ? 400 : 600;

  const ultrafastResult = await callOpenAiResponsesUltrafast({
    model: ROTULO_AI_MODEL,
    prompt,
    text: input.text,
    imageBase64: input.imageBase64,
    maxOutputTokens: maxTokens,
    jsonSchema: ROTULO_JSON_SCHEMA
  });

  try {
    const parsed = parseAiJsonResponse(ultrafastResult.text);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawList: any[] = Array.isArray(parsed.pedidos)
      ? parsed.pedidos
      : (Array.isArray(parsed) ? parsed : [parsed]);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const normalizeOrder = (p: any): ExtractedRotuloData => {
      let agencia: 'SHALOM' | 'CRUZ DEL SUR' | 'OLVA' | 'OTRA' = 'SHALOM';
      const rawAgencia = String(p.agencia || '').toUpperCase();
      if (rawAgencia.includes('CRUZ')) {
        agencia = 'CRUZ DEL SUR';
      } else if (rawAgencia.includes('OLVA')) {
        agencia = 'OLVA';
      } else if (rawAgencia.includes('SHALOM')) {
        agencia = 'SHALOM';
      } else if (rawAgencia && rawAgencia !== 'SHALOM') {
        agencia = 'OTRA';
      }

      return {
        siglas: (p.siglas || '').trim().toUpperCase(),
        totalCajas: (p.totalCajas || '').trim(),
        agencia,
        agenciaOtra: (p.agenciaOtra || '').trim().toUpperCase(),
        nombre: (p.nombre || '').trim().toUpperCase(),
        dni: (p.dni || '').trim().toUpperCase(),
        celular: (p.celular || '').trim(),
        destino: (p.destino || '').trim().toUpperCase(),
        remitente: 'AMEX COURIER PERÚ'
      };
    };

    const items = rawList.map(normalizeOrder).filter((it) => it.nombre || it.destino || it.dni);
    const firstItem = items[0] || normalizeOrder(parsed);

    return {
      ...firstItem,
      items: items.length > 0 ? items : [firstItem],
      usage: {
        prompt_tokens: ultrafastResult.usage.prompt_tokens || 0,
        completion_tokens: ultrafastResult.usage.completion_tokens || 0,
        total_tokens: ultrafastResult.usage.total_tokens || 0,
        model: ROTULO_AI_MODEL
      }
    };
  } catch (err) {
    console.error('Error al parsear respuesta JSON de IA para rótulo:', ultrafastResult.text, err);
    throw new Error('No se pudo procesar la respuesta de la Inteligencia Artificial.');
  }
}

export interface ShalomBoletaExtractedData {
  nro_orden: string;
  codigo: string;
  fecha_emision: string; // YYYY-MM-DD
  destinatario_nombre: string;
  destinatario_dni: string;
  destinatario_telefono: string;
  destino: string;
  tipo_entrega: string;
  forma_pago: string;
  monto_total: number;
  descripcion: string;
  cantidad: number;
  peso: number;
  // Campos opcionales para retrocompatibilidad
  numero_guia?: string;
  codigo_seguimiento?: string;
  destinatario_documento?: string;
  agencia_destino?: string;
  modalidad_pago?: string;
  contenido_bultos?: string;
  peso_total?: number;
  origen?: string;
  moneda?: string;
  hora_emision?: string;
  fecha_traslado?: string;
  remitente_nombre?: string;
  remitente_dni?: string;
  remitente_telefono?: string;
  unidad_medida?: string;
  observaciones?: string;
}

/**
 * Analiza un documento PDF o imagen de ticket / boleta de SHALOM
 * Utiliza exclusivamente AMEXito IA con GPT-6.1 Terra y Structured Outputs (JSON Schema estricto)
 */
export async function analyzeShalomBoletaPdf(pdfBase64: string): Promise<ShalomBoletaExtractedData> {
  const { mimeType, base64 } = parseBase64Data(pdfBase64);

  const prompt = `Eres AMEXito IA con GPT-6.1 Terra, el sistema de visión e inteligencia artificial de AMEX Courier SAC especializado en comprobantes de Shalom en Perú.
Analiza con máxima precisión este TICKET O BOLETA DE SHALOM y extrae ÚNICAMENTE los datos operativos esenciales:

CAMPOS A EXTRAER:
1. "nro_orden": Número de orden o guía impreso en negrita (ej: "95294190").
2. "codigo": Código alfanumérico corto de retiro en agencia (ej: "7HH7", "W3W").
3. "fecha_emision": Fecha de emisión en formato YYYY-MM-DD (ej: "2026-09-28").
4. "destinatario_nombre": Nombres y apellidos completos de quien recibe en mayúsculas (ej: "ORTEGA USCA LEANDRA ELIZABETH").
5. "destinatario_dni": DNI (8 dígitos) o documento de quien recibe.
6. "destinatario_telefono": Celular o teléfono del receptor (9 dígitos).
7. "destino": Ciudad y agencia Shalom de destino (ej: "AREQUIPA - MALL LAMBRAMANI").
8. "tipo_entrega": "ENTREGAR EN AGENCIA" o "ENTREGA A DOMICILIO".
9. "forma_pago": "Pendiente de Pago" (o PAGO DESTINO) o "Pagado" (Contado).
10. "descripcion": Tipo de paquete (ej: "BULTO", "PAQUETE", "CAJA").
11. "cantidad": Número entero de bultos (default 1).
12. "peso": Peso numérico decimal en Kg (ej: 0.50).
13. "monto_total": Importe total en Soles (número decimal, ej: 22.00).

REGLAS ESTRICTAS:
- Nombres y destino siempre en MAYÚSCULAS.
- Fechas siempre en formato ISO YYYY-MM-DD.
- Omite texto legal de observaciones o datos repetitivos del remitente.`;

  const isPdf = (mimeType || '').toLowerCase().includes('pdf');

  const ultrafastResult = await callOpenAiResponsesUltrafast({
    prompt,
    ...(isPdf
      ? { pdfBase64: base64, pdfFilename: 'ticket.pdf' }
      : { imageBase64: base64, imageMimeType: mimeType || 'image/jpeg' }),
    maxOutputTokens: 1200,
    jsonSchema: SHALOM_BOLETA_JSON_SCHEMA
  });

  try {
    const parsed = parseAiJsonResponse(ultrafastResult.text);
    const nroOrden = (parsed.nro_orden || parsed.numero_guia || '').trim().toUpperCase();
    const codigo = (parsed.codigo || parsed.codigo_seguimiento || '').trim().toUpperCase();
    const fechaEmision = (parsed.fecha_emision || new Date().toISOString().split('T')[0]).trim();
    const destNombre = (parsed.destinatario_nombre || '').trim().toUpperCase();
    const destDni = (parsed.destinatario_dni || parsed.destinatario_documento || '').trim();
    const destTel = (parsed.destinatario_telefono || '').trim();
    const destino = (parsed.destino || '').trim().toUpperCase();
    const tipoEntrega = (parsed.tipo_entrega || 'ENTREGAR EN AGENCIA').trim().toUpperCase();
    const formaPago = (parsed.forma_pago || 'Pendiente de Pago').trim();
    const desc = (parsed.descripcion || parsed.contenido_bultos || 'BULTO').trim().toUpperCase();
    const cantidad = parseInt(parsed.cantidad, 10) || 1;
    const peso = parseFloat(parsed.peso || parsed.peso_total) || 0;
    const montoTotal = parseFloat(parsed.monto_total) || 0;

    return {
      nro_orden: nroOrden,
      codigo,
      fecha_emision: fechaEmision,
      destinatario_nombre: destNombre,
      destinatario_dni: destDni,
      destinatario_telefono: destTel,
      destino,
      tipo_entrega: tipoEntrega,
      forma_pago: formaPago,
      monto_total: montoTotal,
      descripcion: desc,
      cantidad,
      peso,
      // Retrocompatibilidad
      numero_guia: nroOrden || codigo,
      codigo_seguimiento: codigo,
      destinatario_documento: destDni,
      modalidad_pago: formaPago.toUpperCase().includes('PENDIENTE') ? 'PAGO_DESTINO' : formaPago.toUpperCase(),
      contenido_bultos: desc,
      peso_total: peso,
      agencia_destino: tipoEntrega,
      moneda: 'PEN',
      origen: 'LINCE - LIMA'
    };
  } catch (err) {
    console.error('Error al parsear respuesta JSON de IA para ticket Shalom:', ultrafastResult.text, err);
    throw new Error('No se pudo estructurar la información del comprobante de Shalom.');
  }
}

export const RUTA_PARADAS_JSON_SCHEMA = {
  name: 'amex_ruta_paradas',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      paradas: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            destinatario: { type: 'string' },
            wrCodesRaw: { type: 'string' },
            bultos: { type: 'string' },
            direccion: { type: 'string' },
            distrito: { type: 'string' },
            telefono: { type: 'string' },
            montoCobro: { type: 'number' },
            monedaCobro: { type: 'string', enum: ['PEN', 'USD'] }
          },
          required: [
            'destinatario',
            'wrCodesRaw',
            'bultos',
            'direccion',
            'distrito',
            'telefono',
            'montoCobro',
            'monedaCobro'
          ],
          additionalProperties: false
        }
      }
    },
    required: ['paradas'],
    additionalProperties: false
  }
};

const RUTA_PARSING_STATIC_INSTRUCTIONS = `Eres AMEXito IA, asistente logístico de AMEX Courier Perú para armar Hojas de Ruta y Despacho Diario de choferes en Lima/Callao.
Analiza TODAS las imágenes (tablas de Excel, listas de WRs, fotos de etiquetas, capturas de WhatsApp) y/o texto proporcionado, y extrae cada parada de entrega en JSON.

Reglas estrictas:
1. "destinatario": Nombre completo del cliente/ruta en MAYÚSCULAS (ej: "MAURICIO PACHECO ZEA", "RUTA ALESKA").
2. "wrCodesRaw": TODOS los códigos WR asociados al cliente en una sola cadena separados por " - " (incluyendo saltos de línea dentro de una misma celda de Excel; conserva los dígitos exactos sin inventar ni omitir ninguno, ej: "518032 - 517958 - 517959 - 517669 - 517041 - 517330 - 517279"). No trunques ni omitas códigos.
3. "bultos": Si se indica explícitamente cantidad/tipo de bultos (ej: "2 CAJAS", "1 SOBRE"), colócalo en MAYÚSCULAS; si no aparece, devuelve "".
4. "direccion": Dirección limpia de entrega (calle/av., número, dpto/int, piso, mz/lote, referencia). Quita frases de relleno como "Direccion de envio es" o "Enviar a:". No dupliques el distrito si ya viene en su propia columna.
5. "distrito": Distrito de Lima/Callao en MAYÚSCULAS (ej: "SURQUILLO", "SAN ISIDRO", "SAN BORJA", "MIRAFLORES"). Si no figura, deduce solo si está escrito explícitamente en la dirección; si no, "".
6. "telefono": Número celular limpio (solo dígitos o con espacios estándar de 9 dígitos Perú, ej: "985 025 240"). Si no figura, "".
7. "montoCobro" y "monedaCobro": Si hay un monto a cobrar (ej: en una columna extra sin título como "S/ 20.00" o en un mensaje "cobrar $15"), extrae el número exacto y moneda ("PEN" para S/, soles; "USD" para $, dólares). Si no hay cobro, usa 0 y "PEN".
8. Si recibes varias imágenes, extrae todas las paradas visibles. Nunca inventes filas ni datos faltantes.
9. Ignora filas de encabezado ("NOMBRE", "wr", "DIRECCIÓN Y TELEFONO", "DISTRITO", "CELULAR").`;

export interface ParsedRutaAiResult {
  paradas: Array<{
    destinatario: string;
    wrCodesRaw: string;
    bultos: string;
    direccion: string;
    distrito: string;
    telefono: string;
    montoCobro: number;
    monedaCobro: 'PEN' | 'USD';
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cached_tokens?: number;
    model: string;
    attempt_count?: number;
    hedged?: boolean;
  };
}

/**
 * AMEXito IA (gpt-6.1-terra): Extrae múltiples paradas de entrega desde una o varias imágenes
 * (tablas de Excel, listas de WRs, capturas de WhatsApp) y/o texto no estructurado.
 */
export async function parseRutaWithAi(input: {
  text?: string;
  images?: Array<{ imageBase64: string; imageMimeType?: string }>;
}): Promise<ParsedRutaAiResult> {
  const imageList = (input.images || []).filter((img) => img && img.imageBase64);
  const isTextOnly = imageList.length === 0 && Boolean(input.text && input.text.trim());
  const maxOutputTokens = isTextOnly ? 1600 : 2800;

  const ultrafastResult = await callOpenAiResponsesUltrafast({
    model: RUTA_AI_MODEL,
    instructions: RUTA_PARSING_STATIC_INSTRUCTIONS,
    prompt: imageList.length > 0
      ? `Extrae todas las paradas de entrega de ${imageList.length === 1 ? 'esta imagen' : `estas ${imageList.length} imágenes`}${input.text?.trim() ? ' y del texto adjunto' : ''}.`
      : 'Extrae todas las paradas de entrega del siguiente texto.',
    text: input.text,
    images: imageList.map((img, idx) => ({
      label: imageList.length > 1 ? `Imagen ${idx + 1}:` : undefined,
      imageBase64: img.imageBase64,
      imageMimeType: img.imageMimeType,
      detail: 'high',
    })),
    maxOutputTokens,
    attemptTimeoutsMs: [35_000, 50_000],
    store: false,
    jsonSchema: RUTA_PARADAS_JSON_SCHEMA,
  });

  try {
    const parsed = parseAiJsonResponse(ultrafastResult.text);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawList: any[] = Array.isArray(parsed.paradas)
      ? parsed.paradas
      : (Array.isArray(parsed) ? parsed : []);

    const paradas = rawList.map((p) => {
      const rawCurrency = String(p?.monedaCobro || '').toUpperCase().trim();
      const monedaCobro: 'PEN' | 'USD' = rawCurrency === 'USD' ? 'USD' : 'PEN';
      const monto = typeof p?.montoCobro === 'number' && Number.isFinite(p.montoCobro)
        ? Math.max(0, p.montoCobro)
        : Number.parseFloat(String(p?.montoCobro || '0')) || 0;

      return {
        destinatario: String(p?.destinatario || '').trim(),
        wrCodesRaw: String(p?.wrCodesRaw || '').trim(),
        bultos: String(p?.bultos || '').trim(),
        direccion: String(p?.direccion || '').trim(),
        distrito: String(p?.distrito || '').trim(),
        telefono: String(p?.telefono || '').trim(),
        montoCobro: Number.isFinite(monto) ? monto : 0,
        monedaCobro,
      };
    });

    return {
      paradas,
      usage: ultrafastResult.usage,
    };
  } catch (err) {
    console.error('Error al parsear respuesta JSON de IA para ruta:', ultrafastResult.text, err);
    throw new Error('No se pudo estructurar las paradas de la ruta con AMEXito IA.');
  }
}
