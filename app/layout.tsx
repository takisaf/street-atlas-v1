import type { Metadata } from "next";
import "@fontsource/overpass/400.css";
import "@fontsource/overpass/600.css";
import "@fontsource/overpass/800.css";
import "@fontsource/overpass/900.css";
import "mapbox-gl/dist/mapbox-gl.css";
import "./globals.css";
import ThemeSwitch from "@/components/ThemeSwitch";
import { THEME_BOOT } from "@/lib/theme";

export const metadata: Metadata = {
  title: { default: "Street Atlas", template: "%s · Street Atlas" },
  description: "Street interventions worldwide, pinned to the street they changed.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body>
        <header className="top">
          <a href="/" className="brand">
            <span className="mark" />
            Street Atlas
          </a>
          <p className="tag">Street interventions worldwide, pinned to the street they changed.</p>
          <ThemeSwitch />
        </header>
        {children}
        <footer className="foot">
          <p>Results are as reported by each source. Photos belong to their credited owners.</p>
        </footer>
      </body>
    </html>
  );
}
