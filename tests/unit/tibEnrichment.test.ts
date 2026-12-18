import { describe, expect, it } from 'vitest';
import {
  TIB_NO_IMAGE_SENTINEL,
  hasRealTibPhotoUrl,
  isTibImagePendingSync,
  isTibNoImageSentinel,
  sanitizeTibPhotoForExternal,
  splitPhotoUrls,
} from '@/lib/tib/cargoSystemHelpers';
import { buildPackageUpdatePayload } from '@/lib/tib/hybridEnricher';
import type { NormalizedTibItem } from '@/lib/tib/apiClient';

describe('TIB Package Data Enrichment Logic', () => {
  it('identifies incomplete package fields correctly', () => {
    const pkgIncomplete = {
      id: 'p1',
      numeroReciboBodega: 'WR000477223',
      tracking: '-',
      nombreConsignatario: 'CLIENTE AMEX',
      pesoKg: 0,
      tipoEmpaque: '',
      estadoTib: '',
      tibImagenUrl: null,
    };

    const isMissingImage = !pkgIncomplete.tibImagenUrl;
    const isMissingTracking = !pkgIncomplete.tracking || pkgIncomplete.tracking === '-' || pkgIncomplete.tracking.trim() === '';
    const isMissingPeso = !pkgIncomplete.pesoKg || Number(pkgIncomplete.pesoKg) <= 0;
    const isMissingCliente =
      !pkgIncomplete.nombreConsignatario ||
      pkgIncomplete.nombreConsignatario.trim() === '' ||
      pkgIncomplete.nombreConsignatario.toUpperCase().includes('CLIENTE AMEX');
    const isMissingEmpaque = !pkgIncomplete.tipoEmpaque || pkgIncomplete.tipoEmpaque.trim() === '';
    const isMissingEstadoTib = !pkgIncomplete.estadoTib || pkgIncomplete.estadoTib.trim() === '';

    expect(isMissingImage).toBe(true);
    expect(isMissingTracking).toBe(true);
    expect(isMissingPeso).toBe(true);
    expect(isMissingCliente).toBe(true);
    expect(isMissingEmpaque).toBe(true);
    expect(isMissingEstadoTib).toBe(true);
  });

  it('correctly maps and backfills missing TIB fields without overwriting valid data', () => {
    const currentPkg = {
      id: 'p2',
      numero_recibo_bodega: 'WR000477223',
      tracking: '', // Empty: should be updated
      nombre_consignatario: 'MARIA LOPEZ', // Valid: should NOT be overwritten unless forceRefresh
      peso_kg: 0, // 0: should be updated
      tipo_empaque: '', // Empty: should be updated
      estado_tib: 'EnAlmacen',
      tib_imagen_url: null,
      tib_ticket_pdf_url: null,
    };

    const tibResponseItem = {
      seqwr: '477223',
      wr: '000477223',
      tracking: '1Z999999999999',
      status: 'ENTREGADO',
      img: 'files/packageimg/foto_123.png',
      ticket: 'files/packageimg/ticket_123.pdf',
      nclient: 'AMEX JANIRA AMEX',
      container: 'CAJA',
      weight: '2.45',
    };

    const TIB_BASE_URL = 'https://www.tibcourier.com/global-courier/ajax/';
    const forceRefresh = false;
    const updatePayload: Record<string, any> = {};
    const updatedFields: string[] = [];

    // Image
    if (tibResponseItem.img && (forceRefresh || !currentPkg.tib_imagen_url)) {
      updatePayload.tib_imagen_url = `${TIB_BASE_URL}${tibResponseItem.img}`;
      updatedFields.push('foto');
    }

    // Tracking
    if (tibResponseItem.tracking && (forceRefresh || !currentPkg.tracking || currentPkg.tracking === '-')) {
      updatePayload.tracking = tibResponseItem.tracking.trim();
      updatedFields.push('tracking');
    }

    // Cliente (should NOT be updated because MARIA LOPEZ is valid)
    const isClienteEmpty =
      !currentPkg.nombre_consignatario ||
      currentPkg.nombre_consignatario.trim() === '' ||
      currentPkg.nombre_consignatario.toUpperCase().includes('CLIENTE AMEX');
    if (tibResponseItem.nclient && (forceRefresh || isClienteEmpty)) {
      updatePayload.nombre_consignatario = tibResponseItem.nclient.trim();
      updatedFields.push('cliente');
    }

    // Peso
    const parsedWeight = parseFloat(tibResponseItem.weight);
    if (!isNaN(parsedWeight) && parsedWeight > 0 && (forceRefresh || !currentPkg.peso_kg || currentPkg.peso_kg <= 0)) {
      updatePayload.peso_kg = parsedWeight;
      updatedFields.push('peso');
    }

    // Empaque
    if (tibResponseItem.container && (forceRefresh || !currentPkg.tipo_empaque)) {
      updatePayload.tipo_empaque = tibResponseItem.container.trim().toUpperCase();
      updatedFields.push('empaque');
    }

    expect(updatedFields).toEqual(['foto', 'tracking', 'peso', 'empaque']);
    expect(updatePayload.tracking).toBe('1Z999999999999');
    expect(updatePayload.peso_kg).toBe(2.45);
    expect(updatePayload.tipo_empaque).toBe('CAJA');
    expect(updatePayload.nombre_consignatario).toBeUndefined(); // Kept original 'MARIA LOPEZ'
  });

  it('normalizes WR codes to clean numeric query parameters for TIB API', () => {
    const rawCodes = ['WR000477223', 'wr00001234', 'WR475750', '  WR000005  '];
    const cleaned = rawCodes.map((code) => code.replace(/\D/g, '').replace(/^0+/, ''));

    expect(cleaned).toEqual(['477223', '1234', '475750', '5']);
  });

  it('handles NO_IMAGE sentinel cleanly across helpers, modal filtering, forceRefresh, and Portal sanitization', () => {
    expect(isTibNoImageSentinel(TIB_NO_IMAGE_SENTINEL)).toBe(true);
    expect(isTibNoImageSentinel('no_image')).toBe(true);
    expect(isTibNoImageSentinel('https://www.tibgrupo.com/photo.jpg')).toBe(false);

    expect(hasRealTibPhotoUrl(TIB_NO_IMAGE_SENTINEL)).toBe(false);
    expect(hasRealTibPhotoUrl(null)).toBe(false);
    expect(hasRealTibPhotoUrl('https://www.tibgrupo.com/photo.jpg')).toBe(true);

    // Por defecto NO_IMAGE NO se considera pendiente; con forceRefresh (includeNoImageSentinel=true) SÍ se re-consulta
    expect(isTibImagePendingSync(null, false)).toBe(true);
    expect(isTibImagePendingSync('', false)).toBe(true);
    expect(isTibImagePendingSync(TIB_NO_IMAGE_SENTINEL, false)).toBe(false);
    expect(isTibImagePendingSync(TIB_NO_IMAGE_SENTINEL, true)).toBe(true);
    expect(isTibImagePendingSync('https://www.tibgrupo.com/photo.jpg', true)).toBe(false);

    // Nunca exponer NO_IMAGE como URL real en Portal ni en splitPhotoUrls
    expect(sanitizeTibPhotoForExternal(TIB_NO_IMAGE_SENTINEL)).toBeNull();
    expect(sanitizeTibPhotoForExternal('https://www.tibgrupo.com/photo.jpg')).toBe('https://www.tibgrupo.com/photo.jpg');
    expect(splitPhotoUrls(TIB_NO_IMAGE_SENTINEL)).toEqual([]);
  });

  it('marks NO_IMAGE in buildPackageUpdatePayload when TIB confirms WR exists without photo, and upgrades if photo appears later', () => {
    const baseTib: NormalizedTibItem = {
      wr: 'WR000516633',
      rawWr: '516633',
      seqwr: '516633',
      tracking: 'SBX4',
      cliente: 'AMEX BRIGITTE PESANTES',
      tipoEmpaque: 'CAJA',
      peso: 3.4,
      status: 'RECIBIDO',
      estadoBd: 'Recibido',
      fecRegister: '2026-12-08T00:46:17.743Z',
      fecModify: '',
      timestampRank: 0,
      statusPriority: 1,
      rack: '',
      postal: '',
      fotoUrl: null,
      ticketUrl: 'tibv2://receipt/516633',
      source: 'tib_v2',
    };

    const opts = {
      syncImages: true,
      syncTracking: true,
      syncPeso: true,
      syncCliente: true,
      syncEmpaque: true,
      syncEstadoTib: true,
      forceRefresh: false,
    };

    // 1. Paquete sin tib_imagen_url y TIB sin foto -> guarda NO_IMAGE
    const pkgWithoutImg = {
      tracking: 'SBX4',
      nombre_consignatario: 'AMEX BRIGITTE PESANTES',
      peso_kg: 3.4,
      tipo_empaque: 'CAJA',
      estado_tib: 'Recibido',
      tib_imagen_url: null,
      tib_ticket_pdf_url: 'tibv2://receipt/516633',
    };
    const first = buildPackageUpdatePayload(pkgWithoutImg, baseTib, opts);
    expect(first.payload.tib_imagen_url).toBe(TIB_NO_IMAGE_SENTINEL);
    expect(first.updatedFields).toEqual(['sin_foto_tib']);

    // 2a. Si ya tiene NO_IMAGE y TIB sigue sin foto (sin forceRefresh) -> no vuelve a escribir nada
    const secondNormal = buildPackageUpdatePayload(
      { ...pkgWithoutImg, tib_imagen_url: TIB_NO_IMAGE_SENTINEL },
      baseTib,
      opts
    );
    expect(secondNormal.payload.tib_imagen_url).toBeUndefined();
    expect(secondNormal.updatedFields).toEqual([]);

    // 2b. Con forceRefresh=true y TIB aún sin foto -> refresca otros campos pero no reescribe tib_imagen_url
    const secondForced = buildPackageUpdatePayload(
      { ...pkgWithoutImg, tib_imagen_url: TIB_NO_IMAGE_SENTINEL },
      baseTib,
      { ...opts, forceRefresh: true }
    );
    expect(secondForced.payload.tib_imagen_url).toBeUndefined();
    expect(secondForced.updatedFields).not.toContain('sin_foto_tib');
    expect(secondForced.updatedFields).not.toContain('foto');

    // 3. Si luego TIB sí sube una foto real -> reemplaza NO_IMAGE automáticamente
    const third = buildPackageUpdatePayload(
      { ...pkgWithoutImg, tib_imagen_url: TIB_NO_IMAGE_SENTINEL },
      { ...baseTib, fotoUrl: 'https://www.tibgrupo.com/photos/516633.jpg' },
      opts
    );
    expect(third.payload.tib_imagen_url).toBe('https://www.tibgrupo.com/photos/516633.jpg');
    expect(third.updatedFields).toEqual(['foto']);
  });
});
