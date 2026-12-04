"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon, SmartPhone01Icon } from "@hugeicons/core-free-icons";

import {
  clearTray,
  readTray,
  readTrayOnServer,
  removeFromTray,
  subscribeTray,
  subscribeTrayFull,
} from "@/components/compare/compare-tray-store";
import { buttonVariants } from "@/components/ui/button-variants";
import { buildCompareHref, MAX_COMPARE_ITEMS, MIN_COMPARE_ITEMS } from "@/lib/catalog/compare-href";
import type { TrayItem } from "@/lib/catalog/compare-tray-rules";
import { useMotionPreset } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** Halaman yang sudah menjadi tempat membandingkan: baki tidak perlu tampil. */
const HIDDEN_ON = ["/compare", "/bandingkan"];

/**
 * Baki pilihan bandingkan di bawah layar (masukan PO 16 Okt 2026), dengan
 * pola lembar bawah ala aplikasi seluler: ringkas saat tertutup (foto mini,
 * jumlah, tombol Bandingkan), dibuka untuk melihat atau menghapus pilihan.
 * Baki muncul hanya bila ada produk yang dipilih.
 *
 * Tema Verdant (DESIGN.md §7): kaca berteks + blur (elemen melayang), muncul
 * dengan slide-up 450ms dan keluar 200ms; kandidat masuk/keluar dengan layout
 * animation. Hanya opacity dan transform yang dianimasikan (bukan tinggi);
 * reduced motion = seketika.
 */
export function CompareTray() {
  const items = useSyncExternalStore(subscribeTray, readTray, readTrayOnServer);
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const panelId = useId();
  const { transition } = useMotionPreset();

  useEffect(
    () =>
      subscribeTrayFull(() => {
        setNotice(`Maksimal ${MAX_COMPARE_ITEMS} produk. Hapus salah satu dulu.`);
        setOpen(true);
      }),
    []
  );

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const hidden = items.length === 0 || HIDDEN_ON.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const ready = items.length >= MIN_COMPARE_ITEMS;
  // Teks pendek: di layar 360 px baris ini berbagi tempat dengan foto mini dan tombol.
  const status = ready ? `${items.length} produk dipilih` : `Pilih ${MIN_COMPARE_ITEMS - items.length} lagi`;

  return (
    <>
      {/* Ruang kosong seukuran baki supaya footer tidak tertutup. */}
      {hidden ? null : <div aria-hidden className="h-24 print:hidden" />}
      <AnimatePresence>
        {hidden ? null : (
          <m.section
            key="baki"
            aria-label="Pilihan untuk dibandingkan"
            initial={{ y: "110%" }}
            animate={{ y: 0, transition: transition("entrance") }}
            exit={{ y: "110%", transition: transition("exit") }}
            // Di ponsel duduk tepat di atas tab bar (`--tabbar-offset`, CD-01);
            // safe area sudah ditangani tab bar. Mulai md offset-nya 0.
            className="fixed inset-x-0 bottom-(--tabbar-offset) z-40 px-3 pb-2 md:pb-[max(env(safe-area-inset-bottom),0.75rem)] print:hidden"
          >
            <div className="glass-text glass-float mx-auto max-w-2xl overflow-hidden rounded-xl">
              <AnimatePresence initial={false}>
                {open ? (
                  <m.div
                    id={panelId}
                    key="panel"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, transition: transition("micro") }}
                    exit={{ opacity: 0, transition: transition("exit") }}
                    className="border-b border-border"
                  >
                    <ul className="space-y-1 p-2">
                      {Array.from({ length: MAX_COMPARE_ITEMS }, (_, index) => items[index] ?? null).map((item, index) =>
                        item ? (
                          <li key={item.slug} className="flex items-center gap-3 rounded-xl px-2 py-1">
                            <Thumb item={item} />
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{item.name}</span>
                            <button
                              type="button"
                              onClick={() => removeFromTray(item.slug)}
                              aria-label={`Hapus ${item.name} dari pilihan`}
                              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={2} aria-hidden />
                            </button>
                          </li>
                        ) : (
                          <li key={`kosong-${index}`} className="flex min-h-13 items-center gap-3 rounded-xl px-2 py-1">
                            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-dashed border-border-strong text-muted-foreground">
                              <HugeiconsIcon icon={SmartPhone01Icon} size={16} strokeWidth={1.8} aria-hidden />
                            </span>
                            <span className="text-sm text-muted-foreground">Slot kosong. Pilih dari kartu produk.</span>
                          </li>
                        )
                      )}
                    </ul>
                    <div className="flex justify-end px-3 pb-2">
                      <button
                        type="button"
                        onClick={() => {
                          clearTray();
                          setOpen(false);
                        }}
                        className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Hapus semua
                      </button>
                    </div>
                  </m.div>
                ) : null}
              </AnimatePresence>

              <div className="flex items-center gap-2 p-2">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={open ? panelId : undefined}
                  onClick={() => setOpen((value) => !value)}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 text-left transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex shrink-0 -space-x-2">
                    <AnimatePresence initial={false} mode="popLayout">
                      {items.map((item) => (
                        <m.span
                          key={item.slug}
                          layout
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.8, transition: transition("exit") }}
                          transition={transition("layout")}
                          className="flex"
                        >
                          <Thumb item={item} small />
                        </m.span>
                      ))}
                    </AnimatePresence>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-foreground">{status}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {open ? "Tutup daftar" : `Maks. ${MAX_COMPARE_ITEMS}, ketuk untuk ubah`}
                    </span>
                  </span>
                  <HugeiconsIcon icon={open ? ArrowDown01Icon : ArrowUp01Icon} size={18} strokeWidth={2} className="shrink-0 text-muted-foreground" aria-hidden />
                </button>
                {ready ? (
                  <Link
                    href={buildCompareHref(items.map((item) => ({ slug: item.slug, variantKey: null })))}
                    // Baki TIDAK dikosongkan (temuan PO 4 Des 2026): pilihan tetap
                    // ada saat pengguna pindah halaman lalu kembali ke Bandingkan.
                    // Halaman Bandingkan menyamakan baki dengan isi URL-nya.
                    onClick={() => setOpen(false)}
                    aria-label={`Bandingkan ${items.length} produk terpilih`}
                    className={cn(buttonVariants(), "shrink-0")}
                  >
                    Bandingkan
                  </Link>
                ) : (
                  <span aria-hidden className={cn(buttonVariants(), "pointer-events-none shrink-0 opacity-50")}>
                    Bandingkan
                  </span>
                )}
              </div>
              <p role="status" aria-live="polite" className={cn("px-4 text-xs font-medium text-destructive", notice ? "pb-3" : "sr-only")}>
                {notice ?? ""}
              </p>
            </div>
          </m.section>
        )}
      </AnimatePresence>
    </>
  );
}

function Thumb({ item, small = false }: { item: TrayItem; small?: boolean }) {
  return (
    <span
      className={cn(
        // Panggung terang (DESIGN.md §2.2): foto produk berlatar putih.
        "stage flex shrink-0 items-center justify-center overflow-hidden rounded-lg",
        small ? "size-9 ring-2 ring-card" : "size-10"
      )}
    >
      {item.image ? (
        <Image src={item.image} alt="" width={small ? 36 : 40} height={small ? 36 : 40} className="h-[85%] w-auto object-contain" />
      ) : (
        <HugeiconsIcon icon={SmartPhone01Icon} size={16} strokeWidth={1.8} className="text-muted-foreground" aria-hidden />
      )}
    </span>
  );
}
