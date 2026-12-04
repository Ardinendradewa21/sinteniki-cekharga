import type { BrowserOptions } from "@sentry/nextjs";

/**
 * Opsi Sentry bersama untuk klien, server, dan edge (audit full stack
 * 4 Desember 2026, area 12). Dipasang PO 4 Desember 2026; data Sentry
 * organisasi `faqih-dewa` tersimpan di region US.
 *
 * Privasi (UU PDP, PRD §10 "jangan mencatat percakapan"): Sentry v11
 * mengumpulkan SEMUA kategori data bila `dataCollection` tidak diatur,
 * termasuk body permintaan (pesan Tanya AI), input/output AI, cookie, IP,
 * dan variabel lokal di stack trace. Semua kategori itu dimatikan di sini;
 * yang dikirim hanya jenis galat, stack trace, rute, dan browser.
 *
 * DSN bukan rahasia (memang terlihat di browser), jadi boleh menjadi bawaan.
 * Nilai env `NEXT_PUBLIC_SENTRY_DSN` menimpanya bila diisi.
 */
const DEFAULT_DSN = "https://e88c0dd21e383fd8d394fb8b44ae70a8@o4512542588010496.ingest.us.sentry.io/4512542914641920";

/** Parameter URL yang bisa berisi ketikan pengguna. */
const PRIVATE_QUERY = ["pesan", "q", "token", "code", "email"];

export function sentryOptions(): BrowserOptions {
  return {
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN || DEFAULT_DSN,
    // Hanya build produksi (Vercel production dan preview). `next dev` tidak
    // mengirim apa pun, supaya uji lokal tidak memakan kuota paket gratis.
    enabled: process.env.NODE_ENV === "production",
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV ?? "development",
    // Paket gratis: jejak performa secukupnya untuk melihat halaman lambat.
    tracesSampleRate: 0.05,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { allow: ["user-agent", "content-type", "accept-language", "referer"] },
      httpBodies: [],
      urlQueryParams: { deny: PRIVATE_QUERY },
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    beforeSend(event) {
      // Lapisan kedua: identitas pengguna tidak pernah dikirim.
      delete event.user;
      return event;
    },
  };
}
