import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

/**
 * Jumlah worker paralel saat build.
 *
 * Secara default Next memakai banyak worker sekaligus (di mesin ini 11). Itu
 * cepat kalau memorinya lega, tetapi pada mesin yang RAM bebasnya sedang tipis
 * seluruh worker berebut memori dan build gagal dengan "JavaScript heap out of
 * memory" — kegagalan yang terlihat seperti bug kode padahal bukan.
 *
 * Nilainya sengaja TIDAK dipatok di sini supaya mesin yang memorinya lega tetap
 * memakai default Next yang cepat. Kalau build gagal karena kehabisan memori,
 * jalankan dengan pembatas:
 *
 *   CEKHARGA_BUILD_CPUS=2 pnpm build
 */
const buildCpus = Number(process.env.CEKHARGA_BUILD_CPUS);

// Host storage Supabase (<ref>.supabase.co) untuk foto produk dan materi iklan.
const storageHostname = (() => {
  try {
    const url = new URL(process.env.SUPABASE_URL ?? "");
    return url.protocol === "https:" ? url.hostname : null;
  } catch {
    return null;
  }
})();

/*
  Header keamanan (audit full stack 4 Desember 2026, area 8). HSTS sudah
  dikirim Vercel. CSP tanpa nonce, karena nonce memaksa semua halaman dirender
  dinamis dan kehilangan cache CDN (dokumentasi Next 16, "Without Nonces").

  - ENFORCED: direktif yang tidak membatasi pemuatan sumber, jadi tidak bisa
    merusak tampilan: plugin, <base>, tujuan form, pembingkaian (clickjacking),
    dan paksaan HTTPS.
  - REPORT-ONLY: daftar izin skrip/gambar/frame/koneksi. Dipantau dulu
    karena AdSense (hanya setelah persetujuan cookie) belum aktif dan belum
    bisa diuji. Pelanggaran tampil di konsol peramban; tegakkan setelah bersih.
*/
const isDev = process.env.NODE_ENV === "development";
const storageOrigin = storageHostname ? `https://${storageHostname}` : "";
const ADSENSE = "https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.doubleclick.net https://*.google.com";

const enforcedCsp = [
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "upgrade-insecure-requests",
].join("; ");

const reportOnlyCsp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} ${ADSENSE}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://i.ytimg.com ${storageOrigin} ${ADSENSE}`.trim(),
  "font-src 'self' data:",
  // Sentry (galat browser) dikirim langsung ke ingest region US.
  `connect-src 'self' https://*.ingest.us.sentry.io ${ADSENSE}`,
  `frame-src https://www.youtube-nocookie.com ${ADSENSE}`,
  "object-src 'none'",
  "base-uri 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: enforcedCsp },
  { key: "Content-Security-Policy-Report-Only", value: reportOnlyCsp },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Fitur yang tidak pernah dipakai situs ini dimatikan. Autoplay, fullscreen,
  // dan clipboard-write tidak disebut supaya pemutar YouTube tetap berfungsi.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  images: {
    /*
      AVIF lebih dulu, WebP sebagai cadangan (dokumentasi Next 16: urutan
      menentukan format yang dipilih dari header Accept). Foto scene tema
      Verdant dan foto produk ikut lebih ringan di HP (DESIGN.md §6.2).
    */
    formats: ["image/avif", "image/webp"],
    /*
      Foto hasil optimasi disimpan 31 hari (bawaan Next 16: 4 jam). Aman karena
      isi objek storage tidak pernah berubah di URL yang sama: materi iklan
      bernama UUID acak, dan kunci foto produk adalah hash dari URL sumber plus
      versi pipeline (product-images.ts) dengan ?v= dari storage, jadi foto
      yang berbeda selalu berganti URL. Bonusnya: saat
      storage backend gangguan (InsForge 502, 4 Des 2026) foto yang sudah
      tersimpan tetap tampil, dan kuota optimasi gambar Vercel lebih hemat.
    */
    minimumCacheTTL: 2_678_400,
    remotePatterns: [
      // Thumbnail video ulasan (RV-01): sampul dari YouTube sebelum pemutar dimuat.
      { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**" },
      ...(storageHostname
        ? [
            {
              protocol: "https" as const,
              hostname: storageHostname,
              pathname: "/storage/v1/object/public/product-images/**",
            },
            {
              // Materi iklan mitra (slot iklan situs publik).
              protocol: "https" as const,
              hostname: storageHostname,
              pathname: "/storage/v1/object/public/ad-creatives/**",
            },
          ]
        : []),
    ],
  },
  experimental: {
    ...(Number.isFinite(buildCpus) && buildCpus > 0 ? { cpus: buildCpus } : {}),
    // `inlineCss` dicoba di audit 004 no. 2: FCP/LCP tidak berubah di luar
    // derau pengukuran, padahal CSS jadi tidak bisa di-cache terpisah. Tidak dipakai.
    serverActions: {
      /**
       * Batas bawaan Server Action adalah 1 MB, dan berkas CSV dataset
       * spesifikasi gampang melewatinya. Dinaikkan seperlunya saja: batas ini
       * juga yang menahan pengiriman payload raksasa, jadi menaikkannya
       * berlebihan berarti membuka pintu yang tidak perlu.
       */
      bodySizeLimit: "4mb",
    },
  },
};

/*
  Sentry (audit full stack 4 Des 2026, area 12). Source map diunggah hanya bila
  env SENTRY_AUTH_TOKEN ada (diisi PO di Vercel, rahasia); tanpa token build
  tetap jalan, stack trace saja yang masih ter-minify. Tanpa tunnel: opsi
  `tunnelRoute` sudah deprecated di SDK v11, dan galat server tidak
  terpengaruh ad-blocker.
*/
export default withSentryConfig(nextConfig, {
  org: "faqih-dewa",
  project: "sinteniki-cekharga",
  silent: !process.env.CI,
  widenClientFileUpload: true,
  /*
    Matikan tunnel terkelola (4 Des 2026). Tanpa nilai ini, build di Vercel
    membuat src/app/sentry-tunnel/route.ts dan rewrite di SEMUA path untuk
    permintaan ber-content-type application/x-sentry-envelope, padahal
    browser mengirim langsung ke ingest. Rute terbuka itu bisa dipakai
    mengisi proyek Sentry dengan kiriman sampah dan menghabiskan kuota gratis.
    `false` hanya memunculkan peringatan "deprecated" di log build.
  */
  tunnelRoute: false,
});
