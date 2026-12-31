#!/usr/bin/env node
/**
 * Conciliación de Inventario Físico (CSV por columnas de ubicación) vs Módulo 3 (Supabase `paquetes`).
 *
 * Uso:
 *   node scripts/reconcile-physical-inventory.mjs --csv=ruta/al/archivo.csv [--zones=DSP-Z1,DSP-Z2] [--dry-run]
 *   node scripts/reconcile-physical-inventory.mjs --csv=ruta/al/archivo.csv [--zones=DSP-Z1,DSP-Z2] --apply [--backup-dir=ruta]
 *
 * Por seguridad, corre en modo `--dry-run` por defecto (no modifica la BD).
 * Si se indica `--zones=ZONA1,ZONA2`, solo se marcan como entregados los paquetes ausentes
 * que actualmente pertenezcan a esas zonas (el resto del almacén queda intacto).
 * Siempre genera un respaldo JSON completo antes de aplicar cualquier cambio.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { createClient } from '@supabase/supabase-js';

const WR_REGEX = /^WR[A-Z0-9]{9}$/i;
const LEVEL_LESS_ZONES = new Set(['OFI', 'DSP-Z1', 'DSP-Z2', 'PAS-Z1', 'PAS-Z2', 'TRANSITO']);

function loadEnvLocal(rootDir) {
  const envPath = path.join(rootDir, '.env.local');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const sep = trimmed.indexOf('=');
    if (sep <= 0) continue;
    const key = trimmed.slice(0, sep).trim();
    const val = trimmed.slice(sep + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

function parseArgs(argv) {
  const opts = {
    csv: '',
    apply: false,
    backupDir: '',
    operador: 'Conciliación Inventario Físico',
    zones: [],
  };
  for (const arg of argv.slice(2)) {
    if (arg === '--apply') opts.apply = true;
    else if (arg === '--dry-run') opts.apply = false;
    else if (arg.startsWith('--csv=')) opts.csv = arg.slice(6).trim();
    else if (arg.startsWith('--backup-dir=')) opts.backupDir = arg.slice(13).trim();
    else if (arg.startsWith('--operador=')) opts.operador = arg.slice(11).trim() || opts.operador;
    else if (arg.startsWith('--zones=')) {
      opts.zones = arg
        .slice(8)
        .split(',')
        .map((z) => z.trim())
        .filter(Boolean)
        .map((z) => parseLocation(z).posicionEstante);
    }
  }
  return opts;
}

function normalizeLocationString(rawLoc) {
  if (!rawLoc) return 'OFI';
  let norm = String(rawLoc).trim().toUpperCase().replace(/\s+/g, '-');
  if (norm === 'DSP' || norm === 'DESPACHO' || norm.startsWith('DSP-P')) return 'DSP-Z1';
  if (norm.startsWith('PAS-Z1-')) return 'PAS-Z1';
  if (norm.startsWith('PAS-Z2-')) return 'PAS-Z2';
  if (norm === 'REC' || norm === 'RECEPCION' || norm.startsWith('REC-') || norm.startsWith('OFI-')) return 'OFI';
  return norm;
}

function buildCatalogFromRows(rows) {
  const map = new Map();
  for (const r of rows || []) {
    const code = String(r.codigo_posicion || '').trim().toUpperCase();
    const estante = String(r.codigo_estante || '').trim().toUpperCase();
    const pisoRaw = String(r.nivel_piso || '').trim().toUpperCase();
    const isLevelLess = !pisoRaw || pisoRaw === 'N/A' || pisoRaw === 'NA';
    if (!code) continue;
    map.set(code, {
      anaquel: isLevelLess ? code : (estante || code),
      piso: isLevelLess ? null : pisoRaw,
      posicionEstante: code,
      isLevelLess,
      isValid: true,
    });
  }
  return map;
}

function parseLocation(rawLoc, catalog = null) {
  let norm = normalizeLocationString(rawLoc);
  if (catalog && catalog.size > 0) {
    if (catalog.has(norm)) return catalog.get(norm);
    const floorStrip = norm.match(/^(.+)-P\d+$/);
    if (floorStrip && catalog.has(floorStrip[1]) && catalog.get(floorStrip[1]).isLevelLess) {
      return catalog.get(floorStrip[1]);
    }
    if (norm === 'TRANSITO') {
      return { anaquel: 'TRANSITO', piso: null, posicionEstante: 'TRANSITO', isLevelLess: true, isValid: true };
    }
    return { anaquel: norm, piso: null, posicionEstante: norm, isLevelLess: true, isValid: false };
  }
  if (LEVEL_LESS_ZONES.has(norm)) {
    return { anaquel: norm, piso: null, posicionEstante: norm, isLevelLess: true, isValid: true };
  }
  const floorMatch = norm.match(/^(.+)-(P\d+)$/);
  if (floorMatch) {
    return { anaquel: floorMatch[1], piso: floorMatch[2], posicionEstante: `${floorMatch[1]}-${floorMatch[2]}`, isLevelLess: false, isValid: true };
  }
  return { anaquel: norm, piso: null, posicionEstante: norm, isLevelLess: true, isValid: true };
}

function parsePhysicalCsv(csvPath, catalog = null) {
  const raw = readFileSync(csvPath, 'utf8');
  const rows = raw
    .split(/\r?\n/)
    .map((line) => line.split(',').map((cell) => cell.trim()))
    .filter((cells) => cells.some((c) => c.length > 0));

  if (rows.length < 2) {
    throw new Error('El CSV debe contener al menos una fila de encabezados de ubicación y una fila de códigos.');
  }

  const headerRow = rows[0];
  const columns = [];
  const invalidHeaders = [];
  headerRow.forEach((header, idx) => {
    if (header) {
      const location = parseLocation(header, catalog);
      if (catalog && catalog.size > 0 && !location.isValid) {
        invalidHeaders.push(`${header} -> ${location.posicionEstante}`);
      }
      columns.push({ idx, rawHeader: header, location });
    }
  });
  if (invalidHeaders.length > 0) {
    throw new Error(`Ubicación(es) del CSV no registradas en Configuración de Almacén: ${invalidHeaders.join(', ')}`);
  }

  if (columns.length === 0) {
    throw new Error('No se encontraron encabezados de ubicación válidos en la primera fila no vacía del CSV.');
  }

  const validPhysical = new Map();
  const duplicatePhysical = [];
  const excludedCodes = [];

  for (let r = 1; r < rows.length; r++) {
    for (const col of columns) {
      const rawCode = (rows[r][col.idx] || '').trim().toUpperCase();
      if (!rawCode) continue;

      if (!WR_REGEX.test(rawCode)) {
        excludedCodes.push({
          code: rawCode,
          rawZone: col.rawHeader,
          posicionEstante: col.location.posicionEstante,
          reason: 'Formato no cumple regla WR (11 caracteres, prefijo WR)',
        });
        continue;
      }

      if (validPhysical.has(rawCode)) {
        duplicatePhysical.push({
          code: rawCode,
          firstZone: validPhysical.get(rawCode).location.posicionEstante,
          duplicateZone: col.location.posicionEstante,
        });
        continue;
      }

      validPhysical.set(rawCode, {
        code: rawCode,
        rawZone: col.rawHeader,
        location: col.location,
      });
    }
  }

  return { columns, validPhysical, duplicatePhysical, excludedCodes };
}

async function fetchAllActivePackages(supabase) {
  const rows = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('paquetes')
      .select('id, numero_recibo_bodega, tracking, nombre_consignatario, ubicacion_actual, anaquel, piso, posicion_estante, estado_amex, estado_tib, tipo_entrega, detalle_entrega, eliminado_en, creado_en, actualizado_en')
      .is('eliminado_en', null)
      .range(from, from + pageSize - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return rows;
}

async function runInChunks(items, chunkSize, handler) {
  for (let i = 0; i < items.length; i += chunkSize) {
    await handler(items.slice(i, i + chunkSize));
  }
}

async function main() {
  const rootDir = process.cwd();
  loadEnvLocal(rootDir);

  const opts = parseArgs(process.argv);
  if (!opts.csv) {
    console.error('Uso: node scripts/reconcile-physical-inventory.mjs --csv=ruta.csv [--dry-run | --apply]');
    process.exitCode = 1;
    return;
  }

  const csvPath = path.resolve(rootDir, opts.csv);
  if (!existsSync(csvPath)) {
    console.error(`No se encontró el archivo CSV: ${csvPath}`);
    process.exitCode = 1;
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    console.error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en .env.local');
    process.exitCode = 1;
    return;
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: catalogRows, error: catErr } = await supabase
    .from('estanterias_posiciones')
    .select('codigo_estante, nivel_piso, codigo_posicion')
    .is('eliminado_en', null);
  if (catErr) throw catErr;
  const catalog = buildCatalogFromRows(catalogRows);

  const { columns, validPhysical, duplicatePhysical, excludedCodes } = parsePhysicalCsv(csvPath, catalog);
  const activePackages = await fetchAllActivePackages(supabase);

  const byWr = new Map();
  const byTracking = new Map();
  for (const pkg of activePackages) {
    const wr = (pkg.numero_recibo_bodega || '').trim().toUpperCase();
    const trk = (pkg.tracking || '').trim().toUpperCase();
    if (wr) byWr.set(wr, pkg);
    if (trk) byTracking.set(trk, pkg);
  }

  const alreadySynced = [];
  const toRelocate = [];
  const alreadyDeliveredInDb = [];
  const toCreate = [];

  for (const [code, phys] of validPhysical.entries()) {
    const pkg = byWr.get(code) || byTracking.get(code);
    if (!pkg) {
      toCreate.push(phys);
      continue;
    }

    const isInWarehouse = (pkg.estado_amex === 'en_almacen' || pkg.estado_amex === 'recibido') && pkg.ubicacion_actual !== 'Entregado';
    if (!isInWarehouse) {
      alreadyDeliveredInDb.push({
        id: pkg.id,
        code,
        estado_amex: pkg.estado_amex,
        ubicacion_actual: pkg.ubicacion_actual,
        physicalZone: phys.location.posicionEstante,
      });
      continue;
    }

    const rawDbPos = pkg.posicion_estante || (pkg.anaquel && pkg.piso ? `${pkg.anaquel}-${pkg.piso}` : (pkg.anaquel || 'OFI'));
    const dbLoc = parseLocation(rawDbPos, catalog);

    if (dbLoc.posicionEstante === phys.location.posicionEstante && pkg.ubicacion_actual === 'AmexLince') {
      alreadySynced.push({ id: pkg.id, code, posicion: dbLoc.posicionEstante });
    } else {
      toRelocate.push({
        pkg,
        code,
        fromUbicacion: pkg.ubicacion_actual || 'AmexLince',
        fromPosicion: dbLoc.posicionEstante,
        toLocation: phys.location,
      });
    }
  }

  // Paquetes en inventario lógico activo que NO aparecieron en el escaneo físico -> entrega presencial
  // Si se especificó `--zones`, solo se evalúan los paquetes cuya posición actual pertenece a esas zonas.
  const scopedZoneSet = opts.zones.length > 0 ? new Set(opts.zones) : null;
  const toDeliver = [];
  for (const pkg of activePackages) {
    const isInWarehouse = (pkg.estado_amex === 'en_almacen' || pkg.estado_amex === 'recibido') && pkg.ubicacion_actual !== 'Entregado';
    if (!isInWarehouse) continue;

    const rawDbPos = pkg.posicion_estante || (pkg.anaquel && pkg.piso ? `${pkg.anaquel}-${pkg.piso}` : (pkg.anaquel || 'OFI'));
    const currentPos = parseLocation(rawDbPos, catalog).posicionEstante;
    if (scopedZoneSet && !scopedZoneSet.has(currentPos)) continue;

    const wr = (pkg.numero_recibo_bodega || '').trim().toUpperCase();
    const trk = (pkg.tracking || '').trim().toUpperCase();
    const scanned = (wr && validPhysical.has(wr)) || (trk && validPhysical.has(trk));
    if (!scanned) {
      toDeliver.push({
        pkg,
        code: wr || trk || pkg.id,
        currentPos,
      });
    }
  }

  // Respaldo JSON previo obligatorio
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = opts.backupDir
    ? path.resolve(rootDir, opts.backupDir)
    : path.join(os.tmpdir(), 'amex-reconcile-backups');
  mkdirSync(backupDir, { recursive: true });

  const backupPath = path.join(backupDir, `reconcile-backup-${timestamp}.json`);
  const backupSnapshot = {
    createdAt: new Date().toISOString(),
    mode: opts.apply ? 'apply' : 'dry-run',
    supabaseHost: new URL(supabaseUrl).hostname,
    csvPath,
    zonesDetected: columns.map((c) => c.location.posicionEstante),
    scopedZones: scopedZoneSet ? Array.from(scopedZoneSet) : null,
    summary: {
      physicalValidWr: validPhysical.size,
      physicalExcluded: excludedCodes.length,
      physicalDuplicatesInCsv: duplicatePhysical.length,
      alreadySynced: alreadySynced.length,
      toRelocate: toRelocate.length,
      toDeliver: toDeliver.length,
      toCreate: toCreate.length,
      alreadyDeliveredInDb: alreadyDeliveredInDb.length,
    },
    excludedCodes,
    duplicatePhysical,
    alreadyDeliveredInDb,
    affectedRowsBefore: {
      toDeliver: toDeliver.map((d) => d.pkg),
      toRelocate: toRelocate.map((r) => r.pkg),
    },
    plannedCreates: toCreate.map((c) => ({
      code: c.code,
      anaquel: c.location.anaquel,
      piso: c.location.piso,
      posicion_estante: c.location.posicionEstante,
    })),
  };
  writeFileSync(backupPath, JSON.stringify(backupSnapshot, null, 2), 'utf8');

  console.log(`Modo: ${opts.apply ? 'APPLY (escritura en BD)' : 'DRY-RUN (solo vista previa)'}`);
  console.log(`Supabase host: ${backupSnapshot.supabaseHost}`);
  console.log(`Alcance zonas: ${scopedZoneSet ? Array.from(scopedZoneSet).join(', ') : 'ALMACÉN COMPLETO'}`);
  console.log(`Respaldo JSON generado en: ${backupPath}`);
  console.log('Resumen:');
  console.log(`  - Físico válido (WR):           ${validPhysical.size}`);
  console.log(`  - Físico excluido (no-WR):      ${excludedCodes.length}`);
  console.log(`  - Ya sincronizados (sin cambios): ${alreadySynced.length}`);
  console.log(`  - A reubicar (misma sede):      ${toRelocate.length}`);
  console.log(`  - A marcar entregado presencial:${toDeliver.length}`);
  console.log(`  - A crear como nuevos en BD:    ${toCreate.length}`);
  if (excludedCodes.length > 0) {
    console.log('Excluidos para verificación física:');
    for (const ex of excludedCodes) {
      console.log(`  * ${ex.code} (${ex.posicionEstante}) -> ${ex.reason}`);
    }
  }

  if (!opts.apply) {
    console.log('\nDry-run completado sin modificar la base de datos. Ejecuta con --apply para aplicar.');
    return;
  }

  const nowIso = new Date().toISOString();

  // 1. Marcar como entregado presencialmente los no escaneados del inventario lógico
  if (toDeliver.length > 0) {
    const deliverIds = toDeliver.map((d) => d.pkg.id);
    await runInChunks(deliverIds, 50, async (chunkIds) => {
      const { error } = await supabase
        .from('paquetes')
        .update({
          estado_amex: 'entregado',
          estado_tib: 'Entregado',
          ubicacion_actual: 'Entregado',
          tipo_entrega: 'Presencial',
          detalle_entrega: null,
          actualizado_en: nowIso,
        })
        .in('id', chunkIds);
      if (error) throw error;
    });

    const scopeLabel = scopedZoneSet ? ` (${Array.from(scopedZoneSet).join(', ')})` : '';
    const deliverKardex = toDeliver.map((d) => ({
      paquete_id: d.pkg.id,
      codigo_paquete: d.pkg.numero_recibo_bodega || d.code,
      consignatario: d.pkg.nombre_consignatario || 'Cliente AMEX',
      origen_descripcion: `${d.pkg.ubicacion_actual || 'AmexLince'} (${d.currentPos})`,
      destino_descripcion: 'Entregado al Cliente - Modalidad: Presencial (Mostrador Lince)',
      tipo_movimiento: 'ENTREGA',
      motivo: `Conciliación de inventario físico${scopeLabel} [Entrega Presencial]`,
      usuario_operador: opts.operador,
      creado_en: nowIso,
    }));

    await runInChunks(deliverKardex, 50, async (chunk) => {
      const { error } = await supabase.from('movimientos_kardex').insert(chunk);
      if (error) throw error;
    });
  }

  // 2. Reubicar los encontrados en otra posición física (agrupados por destino)
  if (toRelocate.length > 0) {
    const groups = new Map();
    for (const item of toRelocate) {
      const key = item.toLocation.posicionEstante;
      if (!groups.has(key)) groups.set(key, { location: item.toLocation, items: [] });
      groups.get(key).items.push(item);
    }

    for (const group of groups.values()) {
      const ids = group.items.map((x) => x.pkg.id);
      await runInChunks(ids, 50, async (chunkIds) => {
        const { error } = await supabase
          .from('paquetes')
          .update({
            ubicacion_actual: 'AmexLince',
            anaquel: group.location.anaquel,
            piso: group.location.piso,
            posicion_estante: group.location.posicionEstante,
            actualizado_en: nowIso,
          })
          .in('id', chunkIds);
        if (error) throw error;
      });
    }

    const relocateKardex = toRelocate.map((r) => ({
      paquete_id: r.pkg.id,
      codigo_paquete: r.pkg.numero_recibo_bodega || r.code,
      consignatario: r.pkg.nombre_consignatario || 'Cliente AMEX',
      origen_descripcion: `${r.fromUbicacion} (${r.fromPosicion})`,
      destino_descripcion: `AmexLince (${r.toLocation.posicionEstante})`,
      tipo_movimiento: 'REUBICACION',
      motivo: 'Conciliación de inventario físico (actualización de posición)',
      usuario_operador: opts.operador,
      creado_en: nowIso,
    }));

    await runInChunks(relocateKardex, 50, async (chunk) => {
      const { error } = await supabase.from('movimientos_kardex').insert(chunk);
      if (error) throw error;
    });
  }

  // 3. Crear los WR físicos faltantes en paquetes + Kardex de ingreso
  if (toCreate.length > 0) {
    const newRows = toCreate.map((c) => ({
      numero_recibo_bodega: c.code,
      tracking: null,
      nombre_consignatario: null,
      tipo_empaque: null,
      descripcion: 'Mercadería General',
      peso_kg: null,
      ubicacion_actual: 'AmexLince',
      anaquel: c.location.anaquel,
      piso: c.location.piso,
      posicion_estante: c.location.posicionEstante,
      estado_amex: 'en_almacen',
      estado_tib: 'EnAlmacen',
      creado_en: nowIso,
      actualizado_en: nowIso,
    }));

    const insertedPkgs = [];
    await runInChunks(newRows, 50, async (chunk) => {
      const { data, error } = await supabase
        .from('paquetes')
        .insert(chunk)
        .select('id, numero_recibo_bodega, posicion_estante');
      if (error) throw error;
      if (data) insertedPkgs.push(...data);
    });

    const createKardex = insertedPkgs.map((p) => ({
      paquete_id: p.id,
      codigo_paquete: p.numero_recibo_bodega,
      consignatario: null,
      origen_descripcion: 'INGRESO BODEGA / INVENTARIO FISICO',
      destino_descripcion: `AmexLince (${p.posicion_estante})`,
      tipo_movimiento: 'INGRESO_MASIVO_EXCEL',
      motivo: 'Conciliación de inventario físico [Nuevo Ingreso]',
      usuario_operador: opts.operador,
      creado_en: nowIso,
    }));

    await runInChunks(createKardex, 50, async (chunk) => {
      const { error } = await supabase.from('movimientos_kardex').insert(chunk);
      if (error) throw error;
    });
  }

  console.log('\nConciliación aplicada exitosamente en Supabase.');
}

main().catch((err) => {
  console.error('Error en conciliación:', err);
  process.exitCode = 1;
});
