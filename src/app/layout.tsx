import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "katex/dist/katex.min.css";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "MathViz — Interactive function plotter",
  description:
    "Plot one or more functions of x with typeset formulas, zoom, pan and live coordinates. Expressions are parsed safely with mathjs and rendered with KaTeX.",
};

/**
 * Runs while the HTML is parsed, before the first paint, so the saved (or
 * system) theme is applied without a flash. Keep the storage key and logic in
 * sync with components/ThemeToggle.tsx.
 */
const themeScript = `(function(){try{var s=localStorage.getItem("mathviz-theme"),d=s==="dark"||(s!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches),e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light";}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
