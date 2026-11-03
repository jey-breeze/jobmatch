import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Baloo_2, Geist_Mono } from "next/font/google";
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

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Weavio",
  description: "Every job source, woven into one feed and scored against what you actually want.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Explicit theme from the cookie (default light), set on <html> before paint
  // so there's no flash and Tailwind's `dark:` variant resolves server-side.
  const theme = (await cookies()).get("theme")?.value === "dark" ? "dark" : "light";
  return (
    <html
      lang="en"
      data-theme={theme}
      className={`${baloo.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <WebAnalytics />
      </body>
    </html>
  );
}
