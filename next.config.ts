import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

function resolveBuildId(): string {
  if (process.env.VERCEL_DEPLOYMENT_ID) return process.env.VERCEL_DEPLOYMENT_ID;
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 12);
  if (process.env.NEXT_PUBLIC_BUILD_ID) return process.env.NEXT_PUBLIC_BUILD_ID;
  return process.env.NODE_ENV === "production" ? "prod-local" : "dev";
}

const BUILD_ID = resolveBuildId();

try {
  const versionFilePath = path.join(process.cwd(), "public", "version.json");
  let existingBuildId = "";
  if (fs.existsSync(versionFilePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(versionFilePath, "utf8")) as { buildId?: string };
      existingBuildId = parsed?.buildId || "";
    } catch {
      existingBuildId = "";
    }
  }
  if (existingBuildId !== BUILD_ID) {
    const nextPayload = JSON.stringify({
      buildId: BUILD_ID,
      builtAt: new Date().toISOString(),
    });
    fs.writeFileSync(versionFilePath, `${nextPayload}\n`, "utf8");
  }
} catch {
  // Evitar bloquear entornos de solo lectura
}

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_BUILD_ID: BUILD_ID,
  },
  allowedDevOrigins: ['192.168.1.126', '192.168.*.*', '10.*.*.*', 'localhost:3000'],
  async headers() {
    return [
      {
        source: '/wasm/:path*',
        headers: [
          {
            key: 'Content-Type',
            value: 'application/wasm',
          },
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/version.json',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, s-maxage=30, must-revalidate',
          },
        ],
      },
      {
        source: '/((?!_next/static|_next/image|images|wasm|favicon.ico|version.json).*)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-cache, no-store, must-revalidate',
          },
          {
            key: 'Pragma',
            value: 'no-cache',
          },
          {
            key: 'Expires',
            value: '0',
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: '/clientes',
        destination: 'https://clientes.sistemaamexcourier.online',
        permanent: false,
      },
      {
        source: '/clientes/:path*',
        destination: 'https://clientes.sistemaamexcourier.online/:path*',
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [],
      afterFiles: [
        { source: '/dashboard', destination: '/' },
        { source: '/amex-excel', destination: '/' },
        { source: '/amex-excel/:path*', destination: '/' },
        { source: '/inventario', destination: '/' },
        { source: '/cobros', destination: '/' },
        { source: '/cobros/:path*', destination: '/' },
        { source: '/armar-planilla', destination: '/' },
        { source: '/directorio-clientes', destination: '/' },
        { source: '/directorio', destination: '/' },
        { source: '/clientes-360', destination: '/' },
        { source: '/clientes360', destination: '/' },
        { source: '/crm-clientes', destination: '/' },
        { source: '/escaner', destination: '/' },
        { source: '/escaner/:path*', destination: '/' },
        { source: '/matriz-dni', destination: '/' },
        { source: '/rotulos', destination: '/' },
        { source: '/boletas-shalom', destination: '/' },
        { source: '/formato-entrega', destination: '/' },
        { source: '/acta-entrega', destination: '/' },
        { source: '/entrega', destination: '/' },
        { source: '/invoices-usa', destination: '/' },
        { source: '/invoices', destination: '/' },
        { source: '/invoice', destination: '/' },
        { source: '/facturas-usa', destination: '/' },
        { source: '/facturas', destination: '/' },
        { source: '/info-amex', destination: '/' },
        { source: '/imagenes', destination: '/' },
        { source: '/info', destination: '/' },
        { source: '/info-imagenes', destination: '/' },
        { source: '/despacho-rutas', destination: '/' },
        { source: '/rutas', destination: '/' },
        { source: '/manifiestos-tib', destination: '/' },
        { source: '/manifiesto', destination: '/' },
        { source: '/manifiestos', destination: '/' },
        { source: '/auditoria', destination: '/' },
        { source: '/configuracion', destination: '/' },
        { source: '/config', destination: '/' },
        { source: '/configuracion-general', destination: '/' },
        { source: '/herramientas', destination: '/' },
        { source: '/tools', destination: '/' },
        { source: '/separador-wr', destination: '/' },
        { source: '/separador-wrs', destination: '/' },
        { source: '/completar-inventario', destination: '/' },
        { source: '/completar', destination: '/' },
        { source: '/inventario-tib', destination: '/' },
        { source: '/admin-usuarios', destination: '/' },
        // Aliases para retrocompatibilidad
        { source: '/live-sheets', destination: '/' },
        { source: '/sheets', destination: '/' },
        { source: '/dni-matrix', destination: '/' },
        { source: '/rotulos-a4', destination: '/' },
        { source: '/mobile-scanner', destination: '/' },
        { source: '/fico-cobros', destination: '/' },
        { source: '/mm-lince', destination: '/' },
        { source: '/mm-inventory', destination: '/' },
      ],
      fallback: [
        {
          // Nunca reescribir rutas /api/* inexistentes hacia / (deben devolver 404 limpio)
          source: '/((?!api(?:/|$)).*)',
          destination: '/',
        },
      ],
    };
  },
};

export default withSentryConfig(nextConfig, {
  org: "mm-kk",
  project: "sistema-amex-courier",
  silent: !process.env.CI,
  widenClientFileUpload: true,
  tunnelRoute: "/monitoring",
});
