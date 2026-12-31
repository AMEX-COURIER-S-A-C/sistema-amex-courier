import { NextRequest, NextResponse } from 'next/server';
import { authorizeUser } from '@/lib/auth/guards';
import { callOpenAiResponsesUltrafast } from '@/lib/openai/analyzer';
import { recordAiUsage } from '@/lib/ai/cost-tracker';
import sharp from 'sharp';
import { getFileFromR2, R2_ROOT_FOLDER, uploadFileToR2 } from '@/lib/r2/client';
import { randomUUID } from 'node:crypto';
import { getDateSegments, sanitizeFileName } from '@/lib/r2/datePartitionedUpload';
import { validateUploadBuffer } from '@/lib/r2/uploadValidation';
import { normalizeTibWr } from '@/lib/tib/apiClient';
import {
  normalizeAndGroupManifestRows,
  reconcileManifestCuadre,
} from '@/lib/manifiestos-tib/reconcile';
import {
  checkVpsEngineHealth,
  createR2PresignedReadUrl,
  getManifestEngineHeaders,
  getManifestEngineUrl,
  VPS_JOB_CREATE_TIMEOUT_MS,
} from '@/lib/manifiestos-tib/vpsEngine';

export const maxDuration = 300; // 5 minutos para contingencia de documentos escaneados largos

const VPS_MAX_TIMEOUT_MS = 90_000; // Margen para fallback síncrono VPS legacy
const OPENAI_PAGE_CONCURRENCY = 6; // Procesar hasta 6 páginas en paralelo en el plan B
const ALLOWED_R2_PREFIX = `${R2_ROOT_FOLDER}/manifiestos-tib/`;

/**
 * Prefijo estático idéntico en TODAS las páginas para maximizar Prompt Cache Hits en OpenAI Responses API.
 * Nunca incluir número de página aquí (va en el input de cada página).
 */
const MANIFEST_OCR_STATIC_INSTRUCTIONS = `Eres el motor OCR de manifiestos físicos diarios de entrega de TIB Courier a AMEX.
La tabla contiene 3 columnas principales: "GUIA", "OBSERVACION" y "WR".

INSTRUCCIONES CRÍTICAS DE FORMATO Y OCR:
- FORMATO CANÓNICO DE CÓDIGO WR: Todo recibo de bodega TIB tiene EXACTAMENTE 11 caracteres: "WR" + TRES CEROS INICIALES ("000") + 6 DÍGITOS CORRELATIVOS (ejemplo: "WR000481141"). NUNCA omitas el tercer cero aunque la tinta del margen izquierdo esté desgastada o cortada. Si ves "WR00482...", el código real impreso es "WR000482...".
- ALERTA TIPOGRÁFICA DE MATRIZ DE PUNTOS (0 vs 8, 3 vs 8, 1 vs 4, 1 vs 7): En esta tipografía de agujas, NUNCA confundas:
  * "0" con "8": "WR000482002" termina en "2002" (NO "2802"); "WR000481988" termina en "988" (NO "908").
  * "3" con "8": verifica si el lado izquierdo está cerrado ("8") o abierto ("3"); ej: "WR000509886" tiene "886" (NO "386"), "WR000509838" termina en "838" (NO "338").
  * "1" con "4": "WR000480131" tiene "131" (NO "431"); "WR000481904" termina en "904" (NO "901").
  * "1" con "7": "WR000480177" tiene "177" (NO "777"); "WR000481101" tiene "101" (NO "701").
- FORMATO DE GUÍA AMX: Cuando la columna GUIA tenga valor, inicia con "AMX" seguido de dígitos correlativos (ej: "AMX000010658"). Si la columna GUIA está en blanco (manifiesto solo con WRs), deja "guia": "" y extrae normalmente el código WR de esa fila.
- ALINEACIÓN POR LÍNEA HORIZONTAL: Cada fila está estrictamente delimitada por las líneas horizontales negras continuas de la tabla. Sigue la cuadrícula fila por fila de arriba a abajo sin desplazar filas.
- FILAS CON MÚLTIPLES PAQUETES: Si una fila tiene 2 o más códigos WR dentro de la misma celda, agrúpalos TODOS en el arreglo "wrs" de esa misma fila.
- Si una celda WR estuviese vacía (y la fila tiene guía), asigna "wrs": []. Ignora filas completamente vacías al final de la hoja.
- No omitas ninguna fila visible con datos.`;

interface ExtractedManifestRow {
  guia: string;
  wrs: string[];
  observacion: string;
  pagina: number;
}

/**
 * Extrae los streams JPEG incrustados de un PDF escaneado multipágina.
 */
function extractJpegsFromPdfBuffer(fileBuffer: Buffer): Buffer[] {
  const extractedJpegs: Buffer[] = [];
  let pos = 0;
  while (pos < fileBuffer.length) {
    const start = fileBuffer.indexOf(Buffer.from([0xff, 0xd8, 0xff]), pos);
    if (start === -1) break;
    const end = fileBuffer.indexOf(Buffer.from([0xff, 0xd9]), start + 3);
    if (end === -1) break;
    const jpegBuf = fileBuffer.subarray(start, end + 2);
    if (jpegBuf.length > 15_000) {
      extractedJpegs.push(jpegBuf);
    }
    pos = end + 2;
  }
  return extractedJpegs;
}

/**
 * Calcula la varianza del perfil de proyección horizontal para una imagen rotada a un ángulo dado.
 */
async function measureProjectionVariance(
  rawGray: Buffer,
  width: number,
  height: number,
  angle: number
): Promise<number> {
  const rot = await sharp(rawGray, { raw: { width, height, channels: 1 } })
    .rotate(angle, { background: '#ffffff' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rotData = rot.data;
  const rW = rot.info.width;
  const rH = rot.info.height;

  const startY = Math.floor(rH * 0.15);
  const endY = Math.floor(rH * 0.85);
  const startX = Math.floor(rW * 0.1);
  const endX = Math.floor(rW * 0.9);
  const rowCount = Math.max(1, endY - startY);

  let mean = 0;
  const sums = new Float64Array(rowCount);
  for (let i = 0; i < rowCount; i++) {
    const rowOffset = (startY + i) * rW;
    let sum = 0;
    for (let x = startX; x < endX; x++) {
      sum += rotData[rowOffset + x];
    }
    sums[i] = sum;
    mean += sum;
  }
  mean /= rowCount;

  let variance = 0;
  for (let i = 0; i < rowCount; i++) {
    const diff = sums[i] - mean;
    variance += diff * diff;
  }
  return variance;
}

/**
 * Corrige inclinación (deskew) usando búsqueda gruesa-fina (coarse-to-fine) en 400px:
 * reduce de 21 rotaciones en 600px a 11 rotaciones en 400px (~4x más rápido con igual precisión de 0.5°).
 */
async function detectAndDeskew(buffer: Buffer): Promise<Buffer> {
  try {
    const small = await sharp(buffer)
      .resize({ width: 400 })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const { data, info } = small;
    const { width, height } = info;

    // 1. Pasada gruesa (7 ángulos: -4.5° a +4.5° paso 1.5°)
    const coarseAngles = [-4.5, -3.0, -1.5, 0, 1.5, 3.0, 4.5];
    let bestAngle = 0;
    let maxVariance = -1;

    for (const a of coarseAngles) {
      const variance = await measureProjectionVariance(data, width, height, a);
      if (variance > maxVariance) {
        maxVariance = variance;
        bestAngle = a;
      }
    }

    // 2. Pasada fina alrededor del mejor ángulo (±1.0° y ±0.5°, 4 rotaciones adicionales)
    const fineOffsets = [-1.0, -0.5, 0.5, 1.0];
    const coarseBest = bestAngle;
    for (const offset of fineOffsets) {
      const candidate = Math.round((coarseBest + offset) * 10) / 10;
      if (candidate < -5.0 || candidate > 5.0) continue;
      const variance = await measureProjectionVariance(data, width, height, candidate);
      if (variance > maxVariance) {
        maxVariance = variance;
        bestAngle = candidate;
      }
    }

    if (Math.abs(bestAngle) >= 0.5) {
      return await sharp(buffer)
        .rotate(bestAngle, { background: '#ffffff' })
        .jpeg({ quality: 95 })
        .toBuffer();
    }
  } catch (err) {
    console.warn('[Deskew]: Error al corregir inclinación, continuando con imagen original:', err);
  }
  return buffer;
}

/**
 * Ejecuta tareas asíncronas con concurrencia acotada preservando el orden exacto de resultados.
 */
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  });

  await Promise.all(runners);
  return results;
}

export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const reqContentType = req.headers.get('content-type') || '';
    const engineUrl = getManifestEngineUrl();
    const vpsHealth = await checkVpsEngineHealth(engineUrl);

    let fileBuffer: Buffer;
    let fileName: string;
    let fileMimeType: string;
    let r2UploadPromise: Promise<string | null>;

    if (reqContentType.includes('application/json')) {
      // Modo subida directa a R2 (sin límite de 4.5 MB de Vercel)
      const body = (await req.json().catch(() => ({}))) as {
        r2Key?: string;
        filename?: string;
        contentType?: string;
      };
      const r2Key = String(body.r2Key || '').trim();
      if (!r2Key || !r2Key.startsWith(ALLOWED_R2_PREFIX) || r2Key.includes('..')) {
        return NextResponse.json({ error: 'Clave R2 inválida o fuera del directorio permitido.' }, { status: 400 });
      }

      fileName = String(body.filename || r2Key.split('/').pop() || 'manifiesto.pdf').trim();
      fileMimeType = String(body.contentType || 'application/pdf').trim();
      const archivoUrl = `/api/storage/file?key=${encodeURIComponent(r2Key)}`;

      // RUTA ÓPTIMA v3: Descarga directa R2 -> VPS con job asíncrono y 0 MB pasando por Vercel
      if (vpsHealth.reachable && vpsHealth.isV3Async) {
        try {
          const presignedReadUrl = await createR2PresignedReadUrl(r2Key, 900);
          const jobRes = await fetch(`${engineUrl}/jobs/manifest`, {
            method: 'POST',
            headers: getManifestEngineHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              download_url: presignedReadUrl,
              filename: fileName,
              content_type: fileMimeType,
              r2_key: r2Key,
            }),
            signal: AbortSignal.timeout(VPS_JOB_CREATE_TIMEOUT_MS),
          });

          if (jobRes.ok) {
            const jobData = (await jobRes.json()) as { job_id?: string; status?: string; message?: string };
            if (jobData.job_id) {
              return NextResponse.json({
                success: true,
                async: true,
                jobId: jobData.job_id,
                status: jobData.status || 'queued',
                message: jobData.message || 'Job iniciado en VPS Híbrido v3...',
                archivo: fileName,
                archivo_url: archivoUrl,
                motor: 'vps_hybrid_v3_async',
              });
            }
          } else {
            const errTxt = await jobRes.text().catch(() => '');
            console.warn(`[VPS v3 Job Warning]: HTTP ${jobRes.status} al crear job R2->VPS: ${errTxt.slice(0, 200)}`);
          }
        } catch (jobErr) {
          console.warn('[VPS v3 Job Warning]: Falló creación de job asíncrono R2->VPS, continuando a contingencia:', jobErr);
        }
      }

      // Contingencia: descargar desde R2 a Vercel solo si el VPS v3 no aceptó el job directo
      const r2Obj = await getFileFromR2(r2Key);
      if (!r2Obj.Body) {
        return NextResponse.json({ error: 'No se encontró el archivo subido en la nube (R2).' }, { status: 404 });
      }

      const bytes = await r2Obj.Body.transformToByteArray();
      fileBuffer = Buffer.from(bytes);
      fileMimeType = String(body.contentType || r2Obj.ContentType || 'application/pdf').trim();
      r2UploadPromise = Promise.resolve(archivoUrl);
    } else {
      // Modo legacy multipart/form-data (archivos pequeños <= 4 MB o pruebas directas)
      const formData = await req.formData();
      const file = formData.get('file') as File | null;

      if (!file) {
        return NextResponse.json({ error: 'No se subió ningún archivo PDF o imagen.' }, { status: 400 });
      }
      if (file.size > 50 * 1024 * 1024) {
        return NextResponse.json({ error: 'El archivo supera el límite de 50 MB.' }, { status: 413 });
      }

      const arrayBuffer = await file.arrayBuffer();
      fileBuffer = Buffer.from(arrayBuffer);
      fileName = file.name;
      const validated = validateUploadBuffer({
        filename: fileName,
        declaredMime: file.type,
        buffer: fileBuffer,
        profile: 'pdf_or_image',
      });
      if (!validated.ok) {
        return NextResponse.json({ error: validated.error }, { status: 400 });
      }
      fileMimeType = validated.contentType;

      // Subida a Cloudflare R2 en paralelo al procesamiento OCR/IA para no añadir latencia
      r2UploadPromise = (async () => {
        try {
          const { year, month, day } = getDateSegments();
          const cleanBase = sanitizeFileName(fileName.replace(/\.[^/.]+$/, '')) || 'MANIFIESTO';
          const suffix = randomUUID().replace(/-/g, '').slice(0, 8);
          const subPath = `manifiestos-tib/${year}/${month}/${day}/${cleanBase}_${suffix}.${validated.ext}`;
          const r2Res = await uploadFileToR2(fileBuffer, subPath, fileMimeType);
          return r2Res.url;
        } catch (r2Err) {
          console.warn('[R2 Upload Warning in procesar]:', r2Err);
          return null;
        }
      })();

      // Si el VPS v3 está disponible, también despachamos como job asíncrono con progreso real
      if (vpsHealth.reachable && vpsHealth.isV3Async) {
        try {
          const pythonFormData = new FormData();
          const blob = new Blob([new Uint8Array(fileBuffer)], { type: fileMimeType });
          pythonFormData.append('file', blob, fileName);

          const jobRes = await fetch(`${engineUrl}/jobs/manifest-upload`, {
            method: 'POST',
            headers: getManifestEngineHeaders(),
            body: pythonFormData,
            signal: AbortSignal.timeout(VPS_JOB_CREATE_TIMEOUT_MS),
          });

          if (jobRes.ok) {
            const jobData = (await jobRes.json()) as { job_id?: string; status?: string; message?: string };
            if (jobData.job_id) {
              const archivoUrl = await r2UploadPromise;
              return NextResponse.json({
                success: true,
                async: true,
                jobId: jobData.job_id,
                status: jobData.status || 'queued',
                message: jobData.message || 'Job iniciado en VPS Híbrido v3...',
                archivo: fileName,
                archivo_url: archivoUrl,
                motor: 'vps_hybrid_v3_async',
              });
            }
          }
        } catch (jobErr) {
          console.warn('[VPS v3 Multipart Job Warning]:', jobErr);
        }
      }
    }

    const isPdf = fileMimeType === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf');

    // Estimar cantidad de páginas del PDF para ajustar timeout del VPS y reutilizar en contingencia
    const extractedPdfJpegs = isPdf ? extractJpegsFromPdfBuffer(fileBuffer) : [];
    const estimatedPages = Math.max(1, isPdf ? extractedPdfJpegs.length || 1 : 1);

    // 1. Intentar modo síncrono del VPS si responde pero no soportó job asíncrono
    if (vpsHealth.reachable && !vpsHealth.isV3Async) {
      try {
        const pythonFormData = new FormData();
        const blob = new Blob([new Uint8Array(fileBuffer)], { type: fileMimeType });
        pythonFormData.append('file', blob, fileName);

        const vpsTimeoutMs = Math.min(VPS_MAX_TIMEOUT_MS, 15_000 + estimatedPages * 3_000);

        const pyRes = await fetch(`${engineUrl}/process-manifest-hd`, {
          method: 'POST',
          headers: getManifestEngineHeaders(),
          body: pythonFormData,
          signal: AbortSignal.timeout(vpsTimeoutMs),
        });

        if (pyRes.ok) {
          const pyData = await pyRes.json();
          const encabezado = pyData.encabezado || {};
          const rawFilas = Array.isArray(pyData.filas) ? pyData.filas : [];
          const filas = normalizeAndGroupManifestRows(encabezado, rawFilas);
          // Guard contra falsos HTTP 200 vacíos de motores legacy (ej. 429 silencioso)
          if (filas.length > 0) {
            const archivoUrl = await r2UploadPromise;
            const cuadre = reconcileManifestCuadre(encabezado, filas, {
              engineSuffix: 'con Motor VPS',
            });

            return NextResponse.json({
              success: true,
              archivo: fileName,
              archivo_url: archivoUrl,
              motor: pyData.motor || 'vps_hybrid_sync',
              total_paginas: pyData.total_paginas || estimatedPages,
              encabezado,
              cuadre,
              filas,
              telemetria: pyData.telemetria || null,
            });
          }
          console.warn('[VPS Manifest Engine Warning]: VPS devolvió 0 filas; conmutando a plan B.');
        }
      } catch (pyErr) {
        console.warn('[VPS Manifest Engine Warning]: Falló motor VPS, conmutando a motor paralelo Vercel/OpenAI:', pyErr);
      }
    } else if (!vpsHealth.reachable) {
      console.warn(`[VPS Manifest Engine Warning]: Motor VPS (${engineUrl}) no respondió al health-check; usando motor paralelo directo.`);
    }

    // 2. Motor de Contingencia Inteligente Paralelo (Soporta PDF multipágina e imágenes)
    if (process.env.OPENAI_API_KEY) {
      let pageImages: Array<{ buffer: Buffer; mime: string }> = [];

      if (isPdf) {
        if (extractedPdfJpegs.length > 0) {
          pageImages = extractedPdfJpegs.map((buf) => ({ buffer: buf, mime: 'image/jpeg' }));
        } else {
          return NextResponse.json(
            {
              error:
                'No se pudieron extraer imágenes legibles del PDF escaneado. Por favor sube fotografías (.jpg, .png) o un PDF escaneado estándar.',
            },
            { status: 400 }
          );
        }
      } else {
        const mime = fileMimeType || 'image/jpeg';
        pageImages = [{ buffer: fileBuffer, mime }];
      }

      let encabezadoExtraid: {
        fecha_vuelo: string;
        cliente: string;
        modalidad: string;
        guias_declaradas: number;
        paquetes_declarados: number;
      } = {
        fecha_vuelo: '',
        cliente: 'AMEX',
        modalidad: 'OFICINA',
        guias_declaradas: 0,
        paquetes_declarados: 0,
      };

      // Procesar páginas en paralelo (concurrencia 5) manteniendo el orden exacto de páginas y filas
      const pageOutputs = await mapWithConcurrency(
        pageImages,
        OPENAI_PAGE_CONCURRENCY,
        async (pageItem, pIdx) => {
          const pageNum = pIdx + 1;
          const isFirstPage = pIdx === 0;

          // Corregir inclinación óptica (deskew coarse-to-fine) para alinear la cuadrícula
          const processedBuffer = await detectAndDeskew(pageItem.buffer);
          const pageBase64 = processedBuffer.toString('base64');

          const pagePrompt = isFirstPage
            ? `Página 1 del manifiesto. Extrae:
1. "encabezado": fecha_vuelo (texto en 'FECHA DE VUELO'), cliente (ej. "AMEX"), modalidad (['OFICINA','DOMICILIO','PROVINCIA'] según recuadro marcado con 'X'), guias_declaradas ('# GUIAS' o 0 si está en blanco), paquetes_declarados ('# PAQUETES EMBARCADOS' o '# PAQUETES ENTREGADOS').
2. "filas": todas las filas visibles con datos en esta página 1.`
            : `Página ${pageNum} del manifiesto. Extrae en "filas" todas las filas visibles con datos de arriba a abajo.`;

          const schema = isFirstPage
            ? {
                type: 'object',
                properties: {
                  encabezado: {
                    type: 'object',
                    properties: {
                      fecha_vuelo: { type: 'string' },
                      cliente: { type: 'string' },
                      modalidad: { type: 'string', enum: ['OFICINA', 'DOMICILIO', 'PROVINCIA'] },
                      guias_declaradas: { type: 'number' },
                      paquetes_declarados: { type: 'number' },
                    },
                    required: ['fecha_vuelo', 'cliente', 'modalidad', 'guias_declaradas', 'paquetes_declarados'],
                    additionalProperties: false,
                  },
                  filas: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        guia: { type: 'string' },
                        wrs: { type: 'array', items: { type: 'string' } },
                        observacion: { type: 'string' },
                      },
                      required: ['guia', 'wrs', 'observacion'],
                      additionalProperties: false,
                    },
                  },
                },
                required: ['encabezado', 'filas'],
                additionalProperties: false,
              }
            : {
                type: 'object',
                properties: {
                  filas: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        guia: { type: 'string' },
                        wrs: { type: 'array', items: { type: 'string' } },
                        observacion: { type: 'string' },
                      },
                      required: ['guia', 'wrs', 'observacion'],
                      additionalProperties: false,
                    },
                  },
                },
                required: ['filas'],
                additionalProperties: false,
              };

          const pageResponse = await callOpenAiResponsesUltrafast({
            instructions: MANIFEST_OCR_STATIC_INSTRUCTIONS,
            prompt: pagePrompt,
            imageBase64: pageBase64,
            imageMimeType: pageItem.mime,
            // Timeouts holgados para evitar abortar páginas pesadas a los 22s y pagar doble intento
            timeoutMs: 60_000,
            attemptTimeoutsMs: [45_000, 60_000],
            jsonSchema: {
              name: `page_${pageNum}_extraction`,
              strict: true,
              schema: schema as Record<string, unknown>,
            },
          });

          const parsedContent = JSON.parse(pageResponse.text || '{}') as {
            encabezado?: typeof encabezadoExtraid;
            filas?: Array<{ guia?: unknown; wrs?: unknown; observacion?: unknown }>;
          };

          const pageRows: ExtractedManifestRow[] = (parsedContent.filas || [])
            .map((r) => {
              const rawWrs = Array.isArray(r.wrs) ? r.wrs : [];
              const normalizedWrs = rawWrs
                .map((w: unknown) => normalizeTibWr(w))
                .filter((w: string) => Boolean(w));

              return {
                guia: String(r.guia || '').trim().toUpperCase(),
                wrs: normalizedWrs,
                observacion: String(r.observacion || '').trim(),
                pagina: pageNum,
              };
            })
            // Descartar renglones completamente vacíos al final de la última página
            .filter((row) => Boolean(row.guia || row.wrs.length > 0 || row.observacion));

          return {
            encabezado: isFirstPage ? parsedContent.encabezado : undefined,
            rows: pageRows,
            usage: pageResponse.usage,
          };
        }
      );

      if (pageOutputs[0]?.encabezado) {
        encabezadoExtraid = pageOutputs[0].encabezado;
      }

      const todasLasFilas: ExtractedManifestRow[] = [];
      let totalPromptTokens = 0;
      let totalCompletionTokens = 0;
      let totalTokens = 0;
      let totalCachedTokens = 0;
      let totalAttempts = 0;
      let modelUsed = 'gpt-6.1-terra';

      for (const pageOut of pageOutputs) {
        todasLasFilas.push(...pageOut.rows);
        if (pageOut.usage) {
          totalPromptTokens += Number(pageOut.usage.prompt_tokens || 0);
          totalCompletionTokens += Number(pageOut.usage.completion_tokens || 0);
          totalTokens += Number(pageOut.usage.total_tokens || 0);
          totalCachedTokens += Number(pageOut.usage.cached_tokens || 0);
          totalAttempts += Number(pageOut.usage.attempt_count || 1);
          if (pageOut.usage.model) modelUsed = pageOut.usage.model;
        }
      }

      // Registrar consumo real de OpenAI en ai_usage_logs (elimina punto ciego en Manifiestos TIB)
      if (totalPromptTokens > 0 || totalCompletionTokens > 0 || totalTokens > 0) {
        void recordAiUsage({
          feature: 'manifest-tib',
          model: modelUsed,
          promptTokens: totalPromptTokens,
          completionTokens: totalCompletionTokens,
          totalTokens: totalTokens || totalPromptTokens + totalCompletionTokens,
          usuarioId: auth.user.id,
          usuarioEmail: auth.user.email,
          metadata: {
            fileName,
            totalPages: pageImages.length,
            rowsExtracted: todasLasFilas.length,
            cachedTokens: totalCachedTokens,
            attemptCount: totalAttempts,
            motor: 'openai_vision_multipage_parallel',
          },
        });
      }

      const archivoUrl = await r2UploadPromise;
      const filasAgrupadas = normalizeAndGroupManifestRows(encabezadoExtraid, todasLasFilas);
      const cuadre = reconcileManifestCuadre(encabezadoExtraid, filasAgrupadas);

      return NextResponse.json({
        success: true,
        archivo: fileName,
        archivo_url: archivoUrl,
        motor: 'openai_vision_multipage_parallel',
        total_paginas: pageImages.length,
        encabezado: encabezadoExtraid,
        cuadre,
        filas: filasAgrupadas,
        usage: {
          model: modelUsed,
          prompt_tokens: totalPromptTokens,
          completion_tokens: totalCompletionTokens,
          total_tokens: totalTokens || totalPromptTokens + totalCompletionTokens,
          cached_tokens: totalCachedTokens,
          attempt_count: totalAttempts,
        },
      });
    }

    return NextResponse.json(
      { error: 'No se pudo conectar al motor Python VPS y no hay clave OPENAI_API_KEY configurada para contingencia.' },
      { status: 503 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error interno al procesar el manifiesto';
    console.error('[API Manifiestos TIB]:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
