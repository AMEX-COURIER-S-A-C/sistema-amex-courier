import { supabase } from '@/lib/supabase/client';
import { DniSlotData } from '@/lib/dni-matrix/db';
import { DniPrintSize } from '@/lib/dni-matrix/docx-exporter';
import { isUsableSlotImage } from '@/lib/dni-matrix/export-utils';
import { z } from 'zod';

const DniSlotDataSchema = z.object({
  id: z.number(),
  anverso: z.string().nullable().optional(),
  reverso: z.string().nullable().optional(),
  anversoKey: z.string().nullable().optional(),
  reversoKey: z.string().nullable().optional(),
  label: z.string().optional(),
  dni: z.string().optional(),
  clienteId: z.string().optional(),
  paqueteId: z.string().optional(),
  anversoRotation: z.number().optional(),
  reversoRotation: z.number().optional(),
  updatedAt: z.number().optional(),
});

const DniCloudSettingsSchema = z
  .object({
    // `medium` is a legacy persisted value; it is normalized to `standard` below.
    printSize: z.enum(['large', 'xlarge', 'standard', 'medium']).optional(),
    soundEnabled: z.boolean().optional(),
    activeSlotId: z.number().optional(),
  })
  .partial();

export interface DniCloudSettings {
  printSize?: DniPrintSize;
  soundEnabled?: boolean;
  activeSlotId?: number;
}

export interface DniCloudDraft {
  slots: DniSlotData[];
  settings: DniCloudSettings;
  totalSlots: number;
}

export interface UploadedSlotMediaResult {
  slotId: number;
  side: 'anverso' | 'reverso';
  key: string;
  url: string;
}

export interface SaveCloudDraftResult {
  ok: boolean;
  uploadedMedia: UploadedSlotMediaResult[];
}

/**
 * Sanea un slot remoto descartando cadenas corruptas legacy con `[local_only]`.
 */
export function sanitizeCloudSlot(slot: DniSlotData): DniSlotData {
  const cleanAnverso = isUsableSlotImage(slot.anverso) ? slot.anverso : null;
  const cleanReverso = isUsableSlotImage(slot.reverso) ? slot.reverso : null;

  return {
    ...slot,
    anverso: cleanAnverso,
    reverso: cleanReverso,
    anversoKey: cleanAnverso ? slot.anversoKey || null : null,
    reversoKey: cleanReverso ? slot.reversoKey || null : null,
  };
}

/**
 * Fusiona un mapa local (IndexedDB) con los cupos recuperados de la nube (Supabase + R2)
 * sin perder imágenes locales válidas y descartando cualquier marcador legacy `[local_only]`.
 */
export function mergeLocalAndCloudSlots(
  localMap: Record<number, DniSlotData>,
  cloudSlots: DniSlotData[]
): Record<number, DniSlotData> {
  const mergedMap: Record<number, DniSlotData> = {};

  for (const [idStr, ls] of Object.entries(localMap)) {
    mergedMap[Number(idStr)] = sanitizeCloudSlot(ls);
  }

  for (const rawCloud of cloudSlots) {
    const cs = sanitizeCloudSlot(rawCloud);
    const ls = mergedMap[cs.id];

    if (!ls) {
      if (cs.anverso || cs.reverso || cs.label || cs.dni) {
        mergedMap[cs.id] = cs;
      }
      continue;
    }

    const hasLocalAnverso = isUsableSlotImage(ls.anverso);
    const hasCloudAnverso = isUsableSlotImage(cs.anverso);
    const hasLocalReverso = isUsableSlotImage(ls.reverso);
    const hasCloudReverso = isUsableSlotImage(cs.reverso);

    mergedMap[cs.id] = {
      ...cs,
      ...ls,
      label: ls.label || cs.label || '',
      dni: ls.dni || cs.dni || '',
      anverso: hasLocalAnverso ? ls.anverso : hasCloudAnverso ? cs.anverso : null,
      reverso: hasLocalReverso ? ls.reverso : hasCloudReverso ? cs.reverso : null,
      anversoKey: ls.anversoKey || cs.anversoKey || null,
      reversoKey: ls.reversoKey || cs.reversoKey || null,
      anversoRotation: ls.anversoRotation ?? cs.anversoRotation ?? 0,
      reversoRotation: ls.reversoRotation ?? cs.reversoRotation ?? 0,
      updatedAt: Math.max(ls.updatedAt || 0, cs.updatedAt || 0),
    };
  }

  return mergedMap;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}

export const DniCloudService = {
  /**
   * Sube una cara (anverso o reverso) optimizada a Cloudflare R2 y retorna `{ key, url }`.
   */
  async uploadSlotImageToR2(
    slotId: number,
    side: 'anverso' | 'reverso',
    imageDataUrl: string,
    previousKey?: string | null
  ): Promise<{ key: string; url: string } | null> {
    if (!imageDataUrl || !imageDataUrl.startsWith('data:image/')) return null;

    try {
      const res = await fetch('/api/dni-matrix/draft-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slotId,
          side,
          imageDataUrl,
          previousKey: previousKey || null,
        }),
      });

      if (!res.ok) {
        return null;
      }

      const data = await res.json();
      if (!data?.success || !data?.key || !data?.url) {
        return null;
      }

      return { key: String(data.key), url: String(data.url) };
    } catch (err) {
      console.warn(`[DniCloudService] Error subiendo slot #${slotId} (${side}) a R2:`, err);
      return null;
    }
  },

  /**
   * Elimina una imagen individual de borrador en Cloudflare R2.
   */
  async deleteSlotImageFromR2(key?: string | null): Promise<boolean> {
    if (!key) return true;
    try {
      const res = await fetch(`/api/dni-matrix/draft-media?key=${encodeURIComponent(key)}`, {
        method: 'DELETE',
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  /**
   * Elimina todas las imágenes de borrador del usuario autenticado en Cloudflare R2.
   */
  async clearDraftMediaFromR2(): Promise<boolean> {
    try {
      const res = await fetch('/api/dni-matrix/draft-media?all=true', {
        method: 'DELETE',
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  /**
   * Carga el borrador de la matriz DNI desde Supabase en la nube.
   */
  async loadDraftFromCloud(userEmail?: string): Promise<DniCloudDraft | null> {
    if (!userEmail) return null;
    try {
      const { data, error } = await supabase
        .from('dni_matrix_borradores')
        .select('slots_data, settings, total_slots')
        .eq('usuario_email', userEmail.toLowerCase().trim())
        .maybeSingle();

      if (error || !data) {
        return null;
      }

      const slotsResult = z.array(DniSlotDataSchema).safeParse(data.slots_data);
      const settingsResult = DniCloudSettingsSchema.safeParse(data.settings || {});

      if (!slotsResult.success || !settingsResult.success) {
        console.warn('[DniCloudService] Borrador remoto con formato incompatible.');
        return null;
      }

      const settings = {
        ...settingsResult.data,
        printSize:
          settingsResult.data.printSize === 'medium'
            ? 'standard'
            : settingsResult.data.printSize,
      } as DniCloudSettings;

      const sanitizedSlots = (slotsResult.data as DniSlotData[])
        .map(sanitizeCloudSlot)
        .filter((s) => s.anverso || s.reverso || s.label || s.dni);

      return {
        slots: sanitizedSlots,
        settings,
        totalSlots: data.total_slots || 100,
      };
    } catch (err) {
      console.warn('[DniCloudService] Error al cargar borrador de la nube:', err);
      return null;
    }
  },

  /**
   * Guarda o actualiza el borrador de la matriz DNI en Supabase + Cloudflare R2.
   * Las imágenes pesadas se almacenan en R2 y en Supabase solo se guardan referencias livianas (`/api/storage/file?key=...`).
   */
  async saveDraftToCloud(params: {
    slots: DniSlotData[];
    settings?: DniCloudSettings;
    totalSlots: number;
    userEmail: string;
    userId?: string;
  }): Promise<SaveCloudDraftResult> {
    if (!params.userEmail) return { ok: false, uploadedMedia: [] };

    try {
      const uploadedMedia: UploadedSlotMediaResult[] = [];
      const uploadTasks: Array<{
        slotIndex: number;
        slotId: number;
        side: 'anverso' | 'reverso';
        dataUrl: string;
        previousKey?: string | null;
      }> = [];

      const workingSlots: DniSlotData[] = params.slots.map((slot, index) => {
        const next: DniSlotData = { ...slot };

        if (slot.anverso && slot.anverso.startsWith('data:image/') && !slot.anversoKey) {
          uploadTasks.push({
            slotIndex: index,
            slotId: slot.id,
            side: 'anverso',
            dataUrl: slot.anverso,
            previousKey: slot.anversoKey,
          });
        }
        if (slot.reverso && slot.reverso.startsWith('data:image/') && !slot.reversoKey) {
          uploadTasks.push({
            slotIndex: index,
            slotId: slot.id,
            side: 'reverso',
            dataUrl: slot.reverso,
            previousKey: slot.reversoKey,
          });
        }

        return next;
      });

      let hasUploadFailure = false;

      if (uploadTasks.length > 0) {
        await runWithConcurrency(uploadTasks, 4, async (task) => {
          const uploaded = await DniCloudService.uploadSlotImageToR2(
            task.slotId,
            task.side,
            task.dataUrl,
            task.previousKey
          );

          if (uploaded) {
            uploadedMedia.push({
              slotId: task.slotId,
              side: task.side,
              key: uploaded.key,
              url: uploaded.url,
            });
            const target = workingSlots[task.slotIndex];
            if (task.side === 'anverso') {
              target.anversoKey = uploaded.key;
              target.anverso = uploaded.url;
            } else {
              target.reversoKey = uploaded.key;
              target.reverso = uploaded.url;
            }
          } else {
            hasUploadFailure = true;
          }
        });
      }

      // Construir payload liviano para JSONB en Supabase:
      // Si ya existe clave R2, siempre guardar su URL proxy en lugar del data URL base64.
      const cloudPayload: DniSlotData[] = workingSlots.map((slot) => {
        const anversoCloud = slot.anversoKey
          ? `/api/storage/file?key=${encodeURIComponent(slot.anversoKey)}`
          : isUsableSlotImage(slot.anverso) && !slot.anverso.startsWith('data:')
          ? slot.anverso
          : null;

        const reversoCloud = slot.reversoKey
          ? `/api/storage/file?key=${encodeURIComponent(slot.reversoKey)}`
          : isUsableSlotImage(slot.reverso) && !slot.reverso.startsWith('data:')
          ? slot.reverso
          : null;

        return {
          id: slot.id,
          label: slot.label || '',
          dni: slot.dni || '',
          clienteId: slot.clienteId,
          paqueteId: slot.paqueteId,
          anverso: anversoCloud,
          reverso: reversoCloud,
          anversoKey: slot.anversoKey || null,
          reversoKey: slot.reversoKey || null,
          anversoRotation: slot.anversoRotation || 0,
          reversoRotation: slot.reversoRotation || 0,
          updatedAt: slot.updatedAt || Date.now(),
        };
      });

      const { error } = await supabase.from('dni_matrix_borradores').upsert(
        {
          usuario_id: params.userId || null,
          usuario_email: params.userEmail.toLowerCase().trim(),
          slots_data: cloudPayload,
          settings: params.settings || {},
          total_slots: params.totalSlots,
          actualizado_en: new Date().toISOString(),
        },
        { onConflict: 'usuario_email' }
      );

      if (error) {
        console.warn('[DniCloudService] Error en upsert de borrador en la nube:', error.message);
        return { ok: false, uploadedMedia };
      }

      return { ok: !hasUploadFailure, uploadedMedia };
    } catch (err) {
      console.warn('[DniCloudService] Error guardando borrador en la nube:', err);
      return { ok: false, uploadedMedia: [] };
    }
  },

  /**
   * Elimina el borrador de Supabase y limpia todas las imágenes del usuario en Cloudflare R2.
   */
  async clearDraftFromCloud(userEmail?: string): Promise<boolean> {
    if (!userEmail) return false;
    try {
      const [{ error }, r2Ok] = await Promise.all([
        supabase
          .from('dni_matrix_borradores')
          .delete()
          .eq('usuario_email', userEmail.toLowerCase().trim()),
        DniCloudService.clearDraftMediaFromR2(),
      ]);

      if (error) {
        console.warn('[DniCloudService] Error eliminando borrador de la nube:', error.message);
        return false;
      }
      return r2Ok;
    } catch (err) {
      console.warn('[DniCloudService] Error en clearDraftFromCloud:', err);
      return false;
    }
  },
};
