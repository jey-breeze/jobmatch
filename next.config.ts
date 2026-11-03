import type { NextConfig } from "next";

/**
 * Security headers applied to every route.
 *
 * `frame-ancestors 'none'` (plus X-Frame-Options) blocks clickjacking of the
 * signed-in app; HSTS forces TLS; `nosniff` stops MIME confusion on the resume
 * download path; the referrer policy keeps job URLs and query strings off
 * third-party sites. Permissions-Policy denies hardware this app never uses.
 *
 * The microphone is the one exception: it is allowed but scoped to
 * `microphone=(self)`, so only this origin's own frames may prompt for it and
 * no embedded third party can. The interview coach records the candidate's
 * answers in the browser; camera, geolocation and payment stay fully denied
 * because nothing here uses them.
 *
 * The CSP is deliberately conservative but must allow what Next and Supabase
 * actually need:
 *   - 'unsafe-inline'/'unsafe-eval' in script-src: Next's dev overlay and
 *     inlined bootstrap require them. Tightening this to a nonce is a separate
 *     change — it needs the proxy to mint a per-request nonce.
 *   - connect-src must include the Supabase project origin (REST, auth,
 *     storage, realtime) — read from the public env var so it follows the
 *     project rather than being hardcoded. The coach's voice round-trips go
 *     through this app's own Server Actions, so no external origin is added
 *     here: in v1 the browser talks only to this app.
 *   - media-src 'self' blob: data: so the interviewer's synthesized audio can
 *     play from a blob URL built in the browser.
 *   - fonts.googleapis.com / fonts.gstatic.com for Baloo 2.
 *   - Vercel Web Analytics loads from and reports to this app's own
 *     /_vercel/insights in production, so 'self' covers it. Only the dev
 *     server pulls its debug script from va.vercel-scripts.com.
 */
const supabaseOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return "";
  }
})();

const isDev = process.env.NODE_ENV === "development";

// Supabase Realtime uses wss://; the dev server's HMR channel uses ws://
// localhost. Without these in connect-src the browser blocks both — HMR
// visibly fails to connect in dev.
const socketOrigins = [
  supabaseOrigin ? supabaseOrigin.replace(/^https:/, "wss:") : "",
  isDev ? "ws://localhost:* http://localhost:*" : "",
]
  .filter(Boolean)
  .join(" ");

const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  `script-src 'self' 'unsafe-inline' 'unsafe-eval'${isDev ? " https://va.vercel-scripts.com" : ""}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: data:",
  `connect-src 'self' ${supabaseOrigin} ${socketOrigins} https://fonts.googleapis.com https://fonts.gstatic.com`
    .replace(/\s+/g, " ")
    .trim(),
]
  .filter(Boolean)
  .join("; ");

const nextConfig: NextConfig = {
  experimental: {
    // The coach's voice turn posts a recorded answer to a Server Action as
    // multipart form-data. The action caps the audio itself at 3 MB; this
    // raises Next's 1 MB default to 4 MB so the cap governs, with headroom for
    // the multipart boundary and part-header overhead on top of the audio.
    serverActions: {
      bodySizeLimit: "4mb",
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(self), geolocation=(), payment=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
