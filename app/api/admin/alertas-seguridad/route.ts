import { NextRequest, NextResponse } from 'next/server';
import {
  sendSecurityAlert,
  SecurityAlertPayload,
  SecurityAlertType,
} from '@/lib/email/securityAlerts';
import { authorizeUser, getUserDisplayName } from '@/lib/auth/guards';
import { checkRateLimit } from '@/lib/security/rateLimit';

export const dynamic = 'force-dynamic';

const ALLOWED_ALERT_TYPES = new Set<SecurityAlertType>([
  'anti_chancado_entregado',
  'movimiento_fuera_horario',
  'fallo_sincronizacion_worker',
]);

export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const rate = checkRateLimit(req, {
      limit: 10,
      windowMs: 60_000,
      prefix: `security-alert:${auth.user.id}`,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Demasiadas alertas enviadas en un minuto. Intenta más tarde.' },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawType = typeof body?.type === 'string' ? body.type.trim() : '';
    const detalles = body?.detalles;

    if (!rawType || !ALLOWED_ALERT_TYPES.has(rawType as SecurityAlertType)) {
      return NextResponse.json(
        { error: 'Tipo de alerta inválido.' },
        { status: 400 }
      );
    }

    if (!detalles || typeof detalles !== 'object' || Array.isArray(detalles)) {
      return NextResponse.json(
        { error: 'Faltan parámetros requeridos (type, detalles)' },
        { status: 400 }
      );
    }

    const ip =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip')?.trim() ||
      undefined;

    // Atribución estricta al usuario autenticado (nunca confiar en body.operador)
    const payload: SecurityAlertPayload = {
      type: rawType as SecurityAlertType,
      operador: `${getUserDisplayName(auth.user)} (${auth.user.email || auth.user.id})`,
      ip,
      detalles,
    };

    const result = await sendSecurityAlert(payload);

    if (!result.success) {
      return NextResponse.json(
        { error: 'No se pudo enviar la alerta de seguridad' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Alerta de seguridad procesada y enviada a los administradores.',
      id: result.id,
    });
  } catch (err: unknown) {
    console.error('❌ [API Alertas Seguridad] Error:', err);
    const msg =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error interno al procesar alerta';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
