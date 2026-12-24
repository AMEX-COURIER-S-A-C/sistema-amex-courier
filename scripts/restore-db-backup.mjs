/**
 * Utilidad de emergencia para inspeccionar o restaurar un snapshot nocturno desde Cloudflare R2.
 * Uso:
 *   node scripts/restore-db-backup.mjs 2026-12-23 --inspect
 *   node scripts/restore-db-backup.mjs 2026-12-23 --table=hojas_cotejo --dry-run
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';

function loadEnvLocal() {
  if (!fs.existsSync('.env.local')) return;
  for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
    }
  }
}

loadEnvLocal();

const dateArg = process.argv[2];
if (!dateArg || !/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) {
  console.error('Uso: node scripts/restore-db-backup.mjs YYYY-MM-DD [--inspect]');
  process.exit(1);
}

const accountId = (process.env.CLOUDFLARE_R2_ACCOUNT_ID || '').replace(/^https?:\/\//i, '').replace(/\.r2\.cloudflarestorage\.com.*$/i, '').trim();
const bucket = (process.env.CLOUDFLARE_R2_BUCKET_NAME || 'amex-courier-cloud').trim();
const root = (process.env.CLOUDFLARE_R2_ROOT_FOLDER || 'FOLDER AMEX').trim();
const key = `${root}/backups-db/${dateArg}/amex-main-backup.json.gz`;

const client = new S3Client({
  region: 'auto',
  endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.CLOUDFLARE_R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY || '',
  },
});

const obj = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
const bytes = await obj.Body.transformToByteArray();
const parsed = JSON.parse(zlib.gunzipSync(Buffer.from(bytes)).toString('utf8'));
console.log(`Snapshot ${key} (${parsed.generated_at})`);
console.table(Object.entries(parsed.counts || {}).map(([table, rows]) => ({ table, rows })));
