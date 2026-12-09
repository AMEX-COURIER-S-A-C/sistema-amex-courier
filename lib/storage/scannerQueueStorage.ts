import { z } from 'zod';
import { ScannedLog } from '@/types';
import {
  readVersionedStorage,
  writeVersionedStorage,
  removeVersionedStorage,
  type VersionedStorageConfig,
} from './versionedStorage';

export const ScannedLogStorageItemSchema = z.object({
  id: z.string().min(1),
  code: z.string().min(1),
  format: z.string().default('CODE_128'),
  time: z.string().default(''),
  timestamp: z.number(),
  location: z.string().optional(),
  anaquel: z.string().optional(),
  piso: z.string().optional(),
  workflow: z.enum(['slotting', 'lookup', 'delivery', 'relocate', 'general']).optional(),
  nombreConsignatario: z.string().optional(),
  operadorEmail: z.string().optional(),
  operadorNombre: z.string().optional(),
  synced: z.boolean().default(false),
  syncedAt: z.string().optional(),
});

export const SCANNER_QUEUE_STORAGE_KEY = 'amex_scanner_staging_queue_v2';

export const SCANNER_QUEUE_STORAGE_CONFIG: VersionedStorageConfig<ScannedLog[]> = {
  key: SCANNER_QUEUE_STORAGE_KEY,
  version: 2,
  schema: z.array(ScannedLogStorageItemSchema),
};

export function loadScannerQueueStorage(): ScannedLog[] {
  return readVersionedStorage(SCANNER_QUEUE_STORAGE_CONFIG, []);
}

export function saveScannerQueueStorage(queue: ScannedLog[]): void {
  writeVersionedStorage(SCANNER_QUEUE_STORAGE_CONFIG, queue);
}

export function clearScannerQueueStorage(): void {
  removeVersionedStorage(SCANNER_QUEUE_STORAGE_KEY);
}
