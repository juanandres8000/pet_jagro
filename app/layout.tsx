import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/contexts/ThemeContext";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

// Títulos y cifras del shell nuevo y de Inicio (clase `font-display`).
const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "J Agro",
  description: "Sistema de picking y trazabilidad para gestión de pedidos de J Agro",
  applicationName: "J Agro",
  // iPhone/iPad: al agregarla a la pantalla de inicio abre como app, con este nombre e ícono.
  appleWebApp: { capable: true, title: "J Agro", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  themeColor: "#1F5A43",
};

/** Guarda el evento de instalación si llega antes de que React hidrate (lo usa components/InstalarApp.tsx). */
const capturarInstalacion =
  "window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__jagroInstall=e;});";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={`${inter.variable} ${spaceGrotesk.variable}`}>
      <body className="font-sans">
        <script dangerouslySetInnerHTML={{ __html: capturarInstalacion }} />
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
