import { NextRequest, NextResponse } from 'next/server';
import { getAppBaseUrl } from '@/lib/auth/appUrl';
import { sendEmail } from '@/lib/email/resend';
import { createCargoSystemClient, isTibV2Configured } from '@/lib/tib/cargoSystemClient';
import {
  buildCargoTicketReference,
  CARGO_SYNC_STATUSES,
  cleanNullableText,
  formatCargoCanonicalWr,
  formatDateYmdLima,
  parseCargoDatePartsLima,
  resolveDisplayTicketUrl,
  resolveLegacyTibMediaUrl,
  splitPhotoUrls,
} from '@/lib/tib/cargoSystemHelpers';
import { normalizeTibWr } from '@/lib/tib/apiClient';
import { authorizeUser } from '@/lib/auth/guards';
import * as XLSX from 'xlsx';

export const dynamic = 'force-dynamic';

const DEFAULT_MIAMI_RECIPIENTS = ['sistemaamexcourier@gmail.com', 'maldonado4250@gmail.com'];

function getAllowedMiamiRecipients(): Set<string> {
  const fromEnv = (process.env.MIAMI_REPORT_RECIPIENTS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return new Set(fromEnv.length > 0 ? fromEnv : DEFAULT_MIAMI_RECIPIENTS);
}

const LEGACY_TIB_API_URL = 'https://www.tibcourier.com/global-courier/ajax/readListaWarehouse.php';
const LEGACY_TIB_MEDIA_BASE = 'https://www.tibcourier.com/global-courier/ajax/';

interface EmailFeedPkg {
  wr: string;
  nclient: string;
  tracking: string;
  weight: number;
  rack: string;
  container: string;
  fecha: string;
  hora: string;
  fecRegister: string;
  nuser: string;
  fotoUrl: string | null;
  ticketUrl: string | null;
}

function addDaysYmd(ymd: string, delta: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return formatDateYmdLima();
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await req.json().catch(() => ({}));
    const dateParam = typeof body.date === 'string' ? body.date.trim() : '';
    if (dateParam && !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      return NextResponse.json(
        { error: 'Formato de fecha inválido (esperado YYYY-MM-DD).' },
        { status: 400 }
      );
    }

    const allowedRecipients = getAllowedMiamiRecipients();
    let customRecipients: string[] = Array.from(allowedRecipients);
    if (Array.isArray(body.recipients) && body.recipients.length > 0) {
      const normalized = body.recipients
        .map((r: unknown) => String(r || '').trim().toLowerCase())
        .filter(Boolean);
      const unauthorized = normalized.filter((r: string) => !allowedRecipients.has(r));
      if (unauthorized.length > 0) {
        return NextResponse.json(
          { error: 'Uno o más destinatarios no están autorizados para recibir reportes diarios.' },
          { status: 403 }
        );
      }
      customRecipients = Array.from(new Set(normalized));
    }

    // 1. Determinar fecha a consultar (por defecto ayer en Lima)
    let targetDate = dateParam;
    if (!targetDate) {
      targetDate = addDaysYmd(formatDateYmdLima(), -1);
    }

    const appBaseUrl = getAppBaseUrl();
    const mergedByWr = new Map<string, EmailFeedPkg>();

    // 2A. Prioridad TIB v2 (Cargo System)
    if (isTibV2Configured()) {
      try {
        const client = createCargoSystemClient({ timeoutMs: 20000, maxRetries: 2 });
        const rawV2 = await client.fetchMultipleStatuses(CARGO_SYNC_STATUSES, {
          startDate: addDaysYmd(targetDate, -1),
          endDate: addDaysYmd(targetDate, 1),
        });
        for (const item of rawV2) {
          const idInfo = formatCargoCanonicalWr(item?.id);
          if (!idInfo) continue;
          const dateParts = parseCargoDatePartsLima(item.dateRegister);
          if (dateParts.date !== targetDate) continue;
          const nclient = cleanNullableText(item.nameClient) || cleanNullableText(item.nameConsignee) || '';
          if (!nclient.toUpperCase().includes('AMEX')) continue;

          const wRaw = cleanNullableText(item.weight);
          const wNum = wRaw !== null ? parseFloat(wRaw.replace(',', '.')) : 0;
          const fotos = splitPhotoUrls(item.photoUrl);
          const relTicket = resolveDisplayTicketUrl(buildCargoTicketReference(idInfo.numericId), idInfo.canonicalWr);

          mergedByWr.set(idInfo.canonicalWr, {
            wr: idInfo.canonicalWr,
            nclient,
            tracking: cleanNullableText(item.tracking) || cleanNullableText(item.secondTracking) || '',
            weight: Number.isFinite(wNum) && wNum > 0 ? wNum : 0,
            rack: cleanNullableText(item.rack) || '',
            container: (cleanNullableText(item.container) || 'CAJA').toUpperCase(),
            fecha: dateParts.date,
            hora: dateParts.time,
            fecRegister: dateParts.full,
            nuser: '',
            fotoUrl: fotos[0] || null,
            ticketUrl: relTicket ? `${appBaseUrl}${relTicket}` : null,
          });
        }
      } catch (v2Err) {
        console.warn('[recepcion-diaria/enviar-email] Aviso TIB v2:', v2Err instanceof Error ? v2Err.message : v2Err);
      }
    }

    // 2B. Fallback histórico TIB v1 (para fechas previas a la migración)
    try {
      const tibRes = await fetch(LEGACY_TIB_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({}),
        signal: AbortSignal.timeout(12000),
        cache: 'no-store',
      });
      if (tibRes.ok) {
        const rawList = await tibRes.json();
        if (Array.isArray(rawList)) {
          for (const pkg of rawList) {
            const clientName = String(pkg.nclient || '').trim();
            if (!clientName.toUpperCase().includes('AMEX')) continue;
            const fecRegister = String(pkg.fecRegister || '').trim();
            const [fecha = '', hora = ''] = fecRegister.split(' ');
            if (fecha !== targetDate) continue;

            const canonicalWr = normalizeTibWr(pkg.wr, pkg.seqwr);
            if (!canonicalWr || mergedByWr.has(canonicalWr)) continue;
            const wNum = parseFloat(String(pkg.weight || '0').replace(/[^0-9.,]/g, '').replace(',', '.')) || 0;

            mergedByWr.set(canonicalWr, {
              wr: canonicalWr,
              nclient: clientName,
              tracking: String(pkg.tracking || '').trim(),
              weight: wNum,
              rack: String(pkg.rack || '').trim(),
              container: String(pkg.container || 'CAJA').trim().toUpperCase(),
              fecha,
              hora,
              fecRegister,
              nuser: String(pkg.nuser || pkg.seqUser || '').trim(),
              fotoUrl: resolveLegacyTibMediaUrl(pkg.img, LEGACY_TIB_MEDIA_BASE),
              ticketUrl: resolveLegacyTibMediaUrl(pkg.ticket, LEGACY_TIB_MEDIA_BASE),
            });
          }
        }
      }
    } catch {
      // Continuar con los paquetes recuperados de TIB v2
    }

    // 3. Ordenar cronológicamente (más antiguo al más reciente)
    const amexPackages = Array.from(mergedByWr.values()).sort((a, b) =>
      a.fecRegister.localeCompare(b.fecRegister)
    );

    // 4. Calcular KPIs Operativos
    const totalBultos = amexPackages.length;
    let pesoTotalLbs = 0;
    let primeraRecepcion = '--:--';
    let ultimaRecepcion = '--:--';

    if (totalBultos > 0) {
      pesoTotalLbs = amexPackages.reduce((acc, p) => acc + (p.weight || 0), 0);
      primeraRecepcion = amexPackages[0].hora ? amexPackages[0].hora.slice(0, 5) : '--:--';
      ultimaRecepcion = amexPackages[amexPackages.length - 1].hora
        ? amexPackages[amexPackages.length - 1].hora.slice(0, 5)
        : '--:--';
    }

    // 5. Construir Hoja de Cálculo Excel (.xlsx) en memoria
    const excelRows = amexPackages.map((p, idx) => ({
      '#': idx + 1,
      'Guía WR': p.wr,
      'Consignatario': p.nclient,
      'Tracking USA': p.tracking,
      'Peso (lbs)': p.weight || '',
      'Rack Miami': p.rack,
      'Tipo Empaque': p.container,
      'Fecha Registro': p.fecha,
      'Hora Registro': p.hora,
      'Operador TIB': p.nuser,
      'URL Foto': p.fotoUrl || 'Sin foto',
      'URL Ticket': p.ticketUrl || 'Sin ticket',
    }));

    const worksheet = XLSX.utils.json_to_sheet(excelRows);
    worksheet['!cols'] = [
      { wch: 5 },  // #
      { wch: 15 }, // WR
      { wch: 30 }, // Cliente
      { wch: 25 }, // Tracking
      { wch: 12 }, // Peso
      { wch: 15 }, // Rack
      { wch: 15 }, // Empaque
      { wch: 14 }, // Fecha
      { wch: 12 }, // Hora
      { wch: 20 }, // Operador
      { wch: 45 }, // Foto
      { wch: 45 }, // Ticket
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Recepcion_Miami');
    const excelBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    const fileName = `Recepcion_Miami_AMEX_${targetDate}.xlsx`;
    const horaEnvioLima = new Date().toLocaleString('es-PE', {
      timeZone: 'America/Lima',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });

    // 6. Diseñar Plantilla HTML Ejecutiva
    const htmlContent = `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Reporte Miami AMEX Courier</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0b1329; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #0b1329; padding: 40px 15px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.35); max-width: 600px; width: 100%;">
          
          <!-- Encabezado Hero -->
          <tr>
            <td style="background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 60%, #065f46 100%); padding: 32px 30px; text-align: center; border-bottom: 3px solid #10b981;">
              <span style="display: inline-block; background: rgba(16, 185, 129, 0.2); border: 1px solid rgba(16, 185, 129, 0.4); color: #6ee7b7; padding: 4px 14px; border-radius: 20px; font-size: 11px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 12px;">
                📡 TIB Radar En Vivo • Almacén Miami
              </span>
              <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 900; letter-spacing: -0.5px;">
                AMEX COURIER
              </h1>
              <p style="color: #cbd5e1; margin: 6px 0 0 0; font-size: 13.5px;">
                Reporte de Recepción Diaria — Fecha: <strong>${targetDate}</strong>
              </p>
            </td>
          </tr>

          <!-- Resumen de Métricas / KPIs -->
          <tr>
            <td style="padding: 28px 30px 15px 30px;">
              <div style="font-size: 12px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 14px;">
                Indicadores Operativos Miami:
              </div>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom: 20px;">
                <tr>
                  <td width="50%" style="padding: 6px;">
                    <div style="background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 12px; padding: 16px; text-align: center;">
                      <div style="font-size: 11px; font-weight: 700; color: #1e40af; text-transform: uppercase;">Total Bultos AMEX</div>
                      <div style="font-size: 28px; font-weight: 900; color: #1d4ed8; margin-top: 4px;">📦 ${totalBultos}</div>
                      <div style="font-size: 11px; color: #60a5fa; margin-top: 2px;">paquetes recepcionados</div>
                    </div>
                  </td>
                  <td width="50%" style="padding: 6px;">
                    <div style="background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 12px; padding: 16px; text-align: center;">
                      <div style="font-size: 11px; font-weight: 700; color: #065f46; text-transform: uppercase;">Peso Total</div>
                      <div style="font-size: 28px; font-weight: 900; color: #059669; margin-top: 4px;">⚖️ ${pesoTotalLbs.toFixed(1)} <span style="font-size: 16px;">lbs</span></div>
                      <div style="font-size: 11px; color: #34d399; margin-top: 2px;">acumulado del día</div>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td width="50%" style="padding: 6px;">
                    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; text-align: center;">
                      <div style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase;">Apertura Miami</div>
                      <div style="font-size: 18px; font-weight: 800; color: #334155; margin-top: 2px;">🌅 ${primeraRecepcion}</div>
                      <div style="font-size: 10.5px; color: #94a3b8;">primer paquete escaneado</div>
                    </div>
                  </td>
                  <td width="50%" style="padding: 6px;">
                    <div style="background-color: #fef3c7; border: 1px solid #fde68a; border-radius: 12px; padding: 14px; text-align: center;">
                      <div style="font-size: 11px; font-weight: 700; color: #92400e; text-transform: uppercase;">Cierre Miami</div>
                      <div style="font-size: 18px; font-weight: 800; color: #b45309; margin-top: 2px;">🌙 ${ultimaRecepcion}</div>
                      <div style="font-size: 10.5px; color: #d97706;">última recepción registrada</div>
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Aviso de Archivo Adjunto -->
              <div style="background-color: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 12px; padding: 16px 20px; display: flex; align-items: center; margin-bottom: 20px;">
                <p style="margin: 0; font-size: 13px; color: #334155; line-height: 1.5;">
                  📎 <strong>Archivo Excel Adjunto:</strong> Hemos adjuntado el archivo <strong>${fileName}</strong> con el detalle completo de los ${totalBultos} paquetes (WRs, trackings USA, consignatarios, racks y enlaces directos a fotos y tickets).
                </p>
              </div>

              <!-- Enlace al Sistema Web -->
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 0 auto 15px auto;">
                <tr>
                  <td align="center" style="border-radius: 8px; background: linear-gradient(135deg, #10b981 0%, #059669 100%);">
                    <a href="${getAppBaseUrl(req)}/manifiestos-tib" target="_blank" style="display: inline-block; padding: 13px 30px; font-size: 13.5px; font-weight: 800; color: #ffffff; text-decoration: none; border-radius: 8px;">
                      📡 Abrir Submódulo 17.2 en Sistema AMEX →
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Pie Institucional -->
          <tr>
            <td style="background-color: #f8fafc; padding: 22px 30px; text-align: center; border-top: 1px solid #e2e8f0;">
              <p style="margin: 0; font-size: 11.5px; color: #64748b; font-weight: 600;">
                AMEX Courier S.A.C. — Reporte Automatizado de Almacén Miami
              </p>
              <p style="margin: 4px 0 0 0; font-size: 11px; color: #94a3b8;">
                Generado el ${horaEnvioLima} (Hora Lima) para Gerencia y Operaciones.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    const textContent = `
AMEX COURIER - REPORTE DE RECEPCIÓN DIARIA MIAMI
Fecha consultada: ${targetDate}

INDICADORES OPERATIVOS:
- Total Bultos AMEX: ${totalBultos} paquetes
- Peso Total: ${pesoTotalLbs.toFixed(1)} lbs
- Apertura Miami: ${primeraRecepcion}
- Cierre de Bodega Miami: ${ultimaRecepcion}

Archivo Adjunto:
Se adjunta el archivo Excel "${fileName}" con el detalle completo de las guías WR y trackings.

AMEX Courier S.A.C.
Generado el ${horaEnvioLima}
    `.trim();

    // 7. Enviar a través de Resend con el archivo Excel adjunto
    const emailResult = await sendEmail({
      to: customRecipients,
      subject: `📊 Reporte Miami AMEX (${targetDate}) — ${totalBultos} bultos (${pesoTotalLbs.toFixed(1)} lbs) [Excel Adjunto]`,
      html: htmlContent,
      text: textContent,
      attachments: [
        {
          filename: fileName,
          content: excelBuffer,
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      ],
    });

    if (!emailResult.success) {
      return NextResponse.json(
        { error: emailResult.error || 'No se pudo enviar el correo con Resend' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Reporte de Miami enviado con éxito a ${customRecipients.join(', ')}`,
      recipients: customRecipients,
      id: emailResult.id,
      kpis: {
        totalBultos,
        pesoTotalLbs,
        primeraRecepcion,
        ultimaRecepcion,
        fecha: targetDate,
      },
    });
  } catch (err: unknown) {
    console.error('❌ [Reporte Miami Email] Excepción:', err);
    const msg =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error interno al generar y enviar reporte de Miami.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
