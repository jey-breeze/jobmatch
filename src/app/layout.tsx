import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Baloo_2, Chewy, Geist_Mono } from "next/font/google";
import { WebAnalytics } from "@/components/WebAnalytics";
import "./globals.css";

// Baloo 2 — the rounded, friendly Weavio typeface. Loaded in one place and
// referenced via --font-baloo-2 in globals.css, so swapping it later is a
// one-line change with no component edits.
const baloo = Baloo_2({
  variable: "--font-baloo-2",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

// Chewy — the brand display face, used only for the WEAVIO wordmark
// (src/components/Wordmark.tsx). next/font serves it from this site.
const chewy = Chewy({
  variable: "--font-chewy",
  subsets: ["latin"],
  weight: "400",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Weavio",
  description: "Your next job, built in seconds.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Explicit theme from the cookie (default light), set on <html> before paint
  // so there's no flash and Tailwind's `dark:` variant resolves server-side.
  // With no cookie the visitor never chose, and data-theme-default says so:
  // the signed-out landing then follows the OS setting (globals.css).
  const stored = (await cookies()).get("theme")?.value;
  const theme = stored === "dark" ? "dark" : "light";
  return (
    <html
      lang="en"
      data-theme={theme}
      data-theme-default={stored === "dark" || stored === "light" ? undefined : ""}
      className={`${baloo.variable} ${chewy.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <WebAnalytics />
      </body>
    </html>
  );
}
