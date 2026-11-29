import type { MetadataRoute } from 'next';

/**
 * PWA: el tablero se instala como app (botón «Descargar app», components/InstalarApp.tsx).
 * Íconos generados desde el logo de J Agro sobre blanco (public/icons, app/apple-icon.png).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'J Agro · Tablero gerencial',
    short_name: 'J Agro',
    description: 'Ventas, cartera, P&G y compras de J Agro con datos de HGI',
    lang: 'es-CO',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#FAF8F5',
    theme_color: '#1E4D3B',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
