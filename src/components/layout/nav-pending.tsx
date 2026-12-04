"use client";

import { useLinkStatus } from "next/link";

/**
 * Penanda halaman sedang dimuat untuk tautan menu (temuan PO 4 Desember
 * 2026). Rute publik dinamis, jadi saat data lambat Next menahan halaman lama
 * sampai halaman tujuan siap; tanpa penanda, klik "Bandingkan" terlihat tidak
 * bekerja. Garis tipis di bawah tautan selama navigasi berjalan, berdenyut
 * hanya bila pengguna tidak meminta gerak dikurangi (PRD §8).
 *
 * Wajib dirender di dalam <Link> (aturan `useLinkStatus`).
 */
export function NavPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <>
      <span aria-hidden className="absolute inset-x-3 bottom-1 h-0.5 rounded-pill bg-brand motion-safe:animate-pulse" />
      <span role="status" className="sr-only">
        Memuat halaman
      </span>
    </>
  );
}
