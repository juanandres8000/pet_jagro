import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: 'class',
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Fondo de la aplicación: crema editorial.
        cream: {
          DEFAULT: '#F6F7F4',
        },
        // Superficies elevadas (cards, tablas, sidebar).
        // Escala de claro a oscuro: surface → cream → surface-hover → surface-muted.
        // `muted` es un paso más oscuro que `cream` para que se lea también sobre
        // el fondo de la app (headers de tabla, paneles, tracks de barras).
        surface: {
          DEFAULT: '#FFFFFF',
          muted: '#EBEFE8',
          hover: '#F0F3EE',
        },
        // Bordes y divisores.
        line: {
          DEFAULT: '#E1E5DE',
          strong: '#CDD3CA',
        },
        // Texto.
        ink: {
          DEFAULT: '#17211B',
          muted: '#5B665F',
          // ≥ 4,5:1 también sobre surface-muted (antes #9A968C, 2,9:1).
          faint: '#616B64',
          inverse: '#F6F7F4',
        },
        // Único acento de la marca: verde oscuro.
        accent: {
          DEFAULT: '#1F5A43',
          dark: '#123A2A',
          light: '#2A6B52',
          soft: '#E7F0EA',
        },
        // Estados apagados, para badges y alertas.
        warn: {
          DEFAULT: '#6B4700',
          soft: '#FCF2DA',
        },
        danger: {
          DEFAULT: '#A3302A',
          soft: '#FBEAE8',
        },
        // ── Paleta del layout nuevo (shell + Inicio). Espejo en globals.css. ──
        // Los tokens de arriba (cream, surface, ink, accent, warn, danger) apuntan a
        // esta misma paleta, así las vistas existentes la heredan sin tocarlas.
        fondo: '#F6F7F4',
        tarjeta: '#FFFFFF',
        borde: '#E1E5DE',
        texto: {
          DEFAULT: '#17211B',
          2: '#5B665F',
        },
        verde: {
          DEFAULT: '#1F5A43',
          oscuro: '#123A2A',
          suave: '#E7F0EA',
        },
        rojo: {
          DEFAULT: '#A3302A',
          suave: '#FBEAE8',
          chip: '#8A211C',
        },
        ambar: {
          texto: '#6B4700',
          suave: '#FCF2DA',
        },
        azul: {
          texto: '#1D4F8C',
          suave: '#E8F0FA',
        },
      },
      borderRadius: {
        tarjeta: '14px',
        campo: '10px',
      },
      minHeight: {
        toque: '44px',
      },
      minWidth: {
        toque: '44px',
      },
      fontFamily: {
        // Space Grotesk: títulos y cifras del shell nuevo y de Inicio.
        display: ['var(--font-display)', 'system-ui', 'sans-serif'],
        // `font-serif` de las vistas existentes ahora es Space Grotesk (un solo estilo).
        serif: ['var(--font-display)', 'system-ui', 'sans-serif'],
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        'soft': '0 1px 2px rgba(26, 26, 24, 0.04)',
        'card': '0 1px 2px rgba(26, 26, 24, 0.03)',
        'card-hover': '0 2px 8px rgba(26, 26, 24, 0.06)',
      },
    },
  },
  plugins: [],
};
export default config;
