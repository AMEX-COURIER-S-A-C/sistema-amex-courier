import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Sistema AMEX Courier',
    short_name: 'AMEX Courier',
    description: 'Plataforma Logística Integral — Almacén Central Lince, Miami Hub y Tingo María',
    start_url: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#0f172a',
    theme_color: '#0f172a',
    lang: 'es-PE',
    icons: [
      {
        src: '/images/logo-amex-clean.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/images/logo-amex-clean.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
