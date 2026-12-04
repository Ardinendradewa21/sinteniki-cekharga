import * as Sentry from "@sentry/nextjs";

/**
 * Pendaftaran Sentry di server (audit full stack 4 Des 2026, area 12).
 * Berkas ini harus sejajar dengan folder `app` (di `src/`), kalau tidak build
 * produksi tidak memakainya.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

// Galat dari Server Component, Route Handler, dan Server Action.
export const onRequestError = Sentry.captureRequestError;
