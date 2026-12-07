import { rewritesConciliador } from './lib/conciliador/zona.mjs';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Multi-zona: /conciliador/* lo sirve la app del conciliador (solo si CONCILIADOR_URL es válida).
  async rewrites() {
    return rewritesConciliador();
  },
  // El service worker nunca se cachea: así un cambio en public/sw.js llega en la siguiente visita.
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },
};

export default nextConfig;
