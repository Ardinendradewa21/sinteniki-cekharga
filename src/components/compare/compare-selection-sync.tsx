"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

import {
  clearTray,
  lastCompareHref,
  readTray,
  rememberCompareHref,
  setTray,
} from "@/components/compare/compare-tray-store";
import { buildCompareHref, MIN_COMPARE_ITEMS } from "@/lib/catalog/compare-href";
import type { TrayItem } from "@/lib/catalog/compare-tray-rules";

/**
 * Menjaga pilihan Bandingkan tetap hidup saat pengguna berpindah halaman
 * (temuan PO 4 Desember 2026). Dulu baki dikosongkan begitu tombol
 * Bandingkan ditekan, jadi kembali lewat menu "Bandingkan" selalu membuka
 * halaman kosong.
 *
 * - Ada produk di halaman: baki disamakan dengan produk itu dan alamatnya
 *   (termasuk varian, dihitung server) diingat.
 * - Dibuka tanpa produk, baru tiba dari halaman lain: perbandingan terakhir
 *   dipulihkan (replace, jadi tombol Back tidak berputar).
 * - Produk dihapus di halaman ini sampai habis: pengguna memang mengosongkan,
 *   jadi baki dan alamat terakhir ikut dikosongkan.
 */
export function CompareSelectionSync({ items, href }: { items: TrayItem[]; href: string | null }) {
  const router = useRouter();
  const hadItems = useRef(false);

  useEffect(() => {
    if (items.length > 0) {
      hadItems.current = true;
      setTray(items);
      rememberCompareHref(href);
      return;
    }
    if (hadItems.current) {
      clearTray();
      rememberCompareHref(null);
      return;
    }
    const saved = readTray();
    const target =
      lastCompareHref() ??
      (saved.length >= MIN_COMPARE_ITEMS ? buildCompareHref(saved.map((item) => ({ slug: item.slug, variantKey: null }))) : null);
    if (target) router.replace(target, { scroll: false });
    // `items` diwakili `href` (slug + varian); objek baru tiap render tidak berarti pilihan berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [href]);

  return null;
}
