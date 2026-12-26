import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./tokens.css";
import "./globals.css";
import "./documentary-light.css";
import "@/components/ui/overlays.css";
import DialogProvider from "@/components/providers/DialogProvider";
import ToastProvider from "@/components/providers/ToastProvider";
import VersionGuard from "@/components/providers/VersionGuard";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SISTEMA AMEX COURIER",
  description: "Plataforma Logística para Gestión de Paquetes, Almacén Central Lince y Despachos",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "AMEX Courier",
  },
  icons: {
    icon: "/logo-amex.jpg",
    shortcut: "/logo-amex.jpg",
    apple: "/logo-amex.jpg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#ffffff"
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={`h-full antialiased ${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-full flex flex-col font-sans">
        <DialogProvider>
          <ToastProvider>
            <VersionGuard />
            {children}
          </ToastProvider>
        </DialogProvider>
      </body>
    </html>
  );
}
