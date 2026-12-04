"use client";

import { useEffect } from "react";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";

/**
 * Batas galat paling akhir: galat di layout akar, saat `error.tsx` sendiri
 * tidak bisa dirender. Menggantikan seluruh dokumen, jadi CSS situs tidak
 * termuat; gaya ditulis langsung dan cukup untuk dibaca di terang maupun gelap.
 * Galat dikirim ke Sentry (audit full stack 4 Des 2026, area 12).
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="id">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#ffffff", color: "#16191d" }}>
        <main style={{ maxWidth: 560, margin: "0 auto", padding: "64px 16px" }}>
          <p style={{ fontSize: 14, fontWeight: 600, color: "#7a4e09" }}>Terjadi gangguan</p>
          <h1 style={{ fontSize: 28, margin: "8px 0 16px" }}>Halaman gagal dimuat</h1>
          <p style={{ lineHeight: 1.6, color: "#4a4f56" }}>
            Ini masalah di sisi kami, bukan kesalahanmu. Coba muat ulang halaman sebentar lagi.
          </p>
          <Link href="/" style={{ display: "inline-block", marginTop: 24, color: "#08599c", fontWeight: 600 }}>
            Kembali ke beranda
          </Link>
          {error.digest ? (
            <p style={{ marginTop: 32, fontSize: 12, color: "#4a4f56" }}>Kode kejadian: {error.digest}</p>
          ) : null}
        </main>
      </body>
    </html>
  );
}
