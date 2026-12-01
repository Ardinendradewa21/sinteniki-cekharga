"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RupiahInput } from "@/components/ui/rupiah-input";
import type { ActionState } from "@/lib/admin/actions";
import { formatIdr } from "@/lib/catalog/pricing";
import type { AdminProductDetail } from "@/lib/admin/queries";

/**
 * Panel varian, penawaran, dan pencatatan harga.
 *
 * Aksi hapus sengaja berupa <form> dengan tombol submit, bukan tautan. Tautan
 * yang menghapus data bisa terpicu prefetch atau crawler; operasi yang mengubah
 * data harus lewat POST.
 *
 * Perbaikan 15 November 2026 (penawaran manual Motorola Moto G77 Power):
 * - Kolom harga berupa teks, bukan `type="number" step=1000`: Chrome menolak
 *   "2.849.000" dan harga bukan kelipatan Rp1.000 dengan gelembung berbahasa
 *   Inggris, sehingga harga tidak pernah terkirim. Angkanya diurai di server
 *   (`rupiah-input.ts`).
 * - Hapus penawaran meminta konfirmasi, dan penawaran terhapus bisa
 *   dipulihkan. Pesan hasil catat harga tampil di kartu penawarannya.
 * - Varian yang punya penawaran (termasuk yang terhapus) tidak menampilkan
 *   tombol Hapus, karena database memang menolaknya demi riwayat harga.
 */

/**
 * Kolom harga: titik ribuan muncul saat diketik ("2.849.000", RupiahInput),
 * yang terkirim angka bulat; server tetap mengurai lewat `rupiah-input.ts`.
 */
const PRICE_INPUT = { placeholder: "2.849.000" } as const;

function confirmSubmit(message: string) {
  return (event: React.FormEvent<HTMLFormElement>) => {
    if (!window.confirm(message)) event.preventDefault();
  };
}

const INITIAL: ActionState = { error: null };

function Notice({ state }: { state: ActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="mt-3 text-sm font-medium text-destructive">
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p role="status" className="mt-3 text-sm font-medium text-success">
        {state.message}
      </p>
    );
  }
  return null;
}

export function VariantPanel({
  product,
  addAction,
  deleteAction,
}: {
  product: AdminProductDetail;
  addAction: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  deleteAction: (formData: FormData) => Promise<void>;
}) {
  const [state, action, pending] = useActionState(addAction, INITIAL);

  return (
    <section className="rounded-xl border border-border bg-card p-6">
      <h2 className="text-base font-bold text-foreground">Varian</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Harga selalu terikat varian, jadi produk tanpa varian tidak bisa
        diterbitkan.
      </p>

      {product.variants.length > 0 ? (
        <ul className="mt-4 divide-y divide-border rounded-lg border border-border">
          {product.variants.map((v) => {
            const hasHistory = v.offers.length + v.deletedOfferCount > 0;
            return (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {v.ramGb}/{v.storageGb} GB
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {v.region ?? "Region belum diketahui"} · {v.offers.length} penawaran
                    {v.deletedOfferCount > 0 ? ` · ${v.deletedOfferCount} dihapus` : ""}
                  </p>
                </div>
                {hasHistory ? (
                  // Database menolak menghapus varian yang punya riwayat
                  // penawaran; tombol yang pasti gagal tidak ditampilkan.
                  <p className="max-w-56 text-right text-xs text-muted-foreground">
                    Punya riwayat penawaran, jadi tidak bisa dihapus.
                  </p>
                ) : (
                  <form
                    action={deleteAction}
                    onSubmit={confirmSubmit(`Hapus varian ${v.ramGb}/${v.storageGb} GB? Varian tanpa penawaran dihapus permanen.`)}
                  >
                    <input type="hidden" name="variantId" value={v.id} />
                    <input type="hidden" name="productId" value={product.id} />
                    <Button type="submit" variant="ghost" size="sm">
                      Hapus
                    </Button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-4 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
          Belum ada varian.
        </p>
      )}

      <form action={action} className="mt-5 grid gap-4 sm:grid-cols-[1fr_1fr_1.5fr_auto] sm:items-end">
        <div className="space-y-2">
          <Label htmlFor="ramGb">RAM (GB)</Label>
          <Input id="ramGb" name="ramGb" type="number" min={1} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="storageGb">Penyimpanan (GB)</Label>
          <Input id="storageGb" name="storageGb" type="number" min={1} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="region">Region / garansi</Label>
          <Input id="region" name="region" placeholder="Garansi resmi Indonesia" />
        </div>
        <Button type="submit" disabled={pending}>
          Tambah
        </Button>
      </form>
      <Notice state={state} />
    </section>
  );
}

export function OfferPanel({
  product,
  addAction,
  deleteAction,
  priceAction,
  failedCheckAction,
  urlAction,
  restoreAction,
}: {
  product: AdminProductDetail;
  addAction: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  deleteAction: (formData: FormData) => Promise<void>;
  priceAction: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  failedCheckAction: (formData: FormData) => Promise<void>;
  urlAction: (formData: FormData) => Promise<void>;
  restoreAction: (formData: FormData) => Promise<void>;
}) {
  const [addState, add, adding] = useActionState(addAction, INITIAL);
  const [priceState, recordPrice, recording] = useActionState(priceAction, INITIAL);

  const allOffers = product.variants.flatMap((v) =>
    v.offers.map((o) => ({ ...o, variantLabel: `${v.ramGb}/${v.storageGb} GB` }))
  );

  return (
    <section id="penawaran" className="scroll-mt-24 rounded-xl border border-border bg-card p-6">
      <h2 className="text-base font-bold text-foreground">Penawaran dan harga</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Mencatat harga sekaligus menyimpan waktu pemeriksaan yang berhasil.
        Harga lama tidak pernah ikut terlihat baru karena penyuntingan lain.
      </p>

      {allOffers.length > 0 ? (
        <ul className="mt-4 space-y-3">
          {allOffers.map((o) => (
            <li key={o.id} className="rounded-lg border border-border p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {o.marketplace} · {o.sellerName}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Varian {o.variantLabel} · {o.listingStatus}
                    {o.sellerVerified ? " · terverifikasi" : ""}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {o.latestPriceIdr !== null
                      ? `Terakhir ${formatIdr(o.latestPriceIdr)} pada ${new Date(o.latestObservedAt!).toLocaleString("id-ID")}`
                      : "Belum ada harga tercatat"}
                  </p>
                  <a
                    href={o.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 block break-all text-xs text-brand underline-offset-4 hover:underline"
                  >
                    {o.url}
                  </a>
                </div>
                <form
                  action={deleteAction}
                  onSubmit={confirmSubmit(
                    `Hapus penawaran ${o.marketplace} (${o.sellerName}) varian ${o.variantLabel}? Penawaran hilang dari situs. Riwayat harganya tetap tersimpan dan penawaran bisa dipulihkan dari bagian Penawaran terhapus.`
                  )}
                >
                  <input type="hidden" name="offerId" value={o.id} />
                  <input type="hidden" name="productId" value={product.id} />
                  <Button type="submit" variant="ghost" size="sm">
                    Hapus
                  </Button>
                </form>
              </div>

              {o.urlSuggestion ? (
                <div className="mt-3 rounded-lg border border-warning/40 bg-warning-muted p-3">
                  <p className="text-sm font-semibold text-foreground">
                    {o.urlSuggestion.duplicate ? "Penawaran ganda" : "URL di situs resmi berganti"}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {o.urlSuggestion.duplicate
                      ? "URL di atas tidak tercantum lagi, dan varian ini sudah punya penawaran lain dari penjual yang sama di halaman yang tercantum sekarang:"
                      : `Pemeriksaan harga harian ${new Date(o.urlSuggestion.seenAt).toLocaleDateString("id-ID", { dateStyle: "medium" })} mencocokkan penawaran ini lewat nama model, karena URL di atas tidak tercantum lagi. Halaman yang tercantum sekarang:`}
                  </p>
                  <a
                    href={o.urlSuggestion.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 block break-all text-xs font-medium text-brand underline-offset-4 hover:underline"
                  >
                    {o.urlSuggestion.url}
                  </a>
                  <form action={urlAction} className="mt-3 flex flex-wrap gap-2">
                    <input type="hidden" name="offerId" value={o.id} />
                    <input type="hidden" name="productId" value={product.id} />
                    <Button type="submit" name="keputusan" value="terima" size="sm">
                      {o.urlSuggestion.duplicate ? "Hapus penawaran ganda ini" : "Pakai URL baru"}
                    </Button>
                    <Button type="submit" name="keputusan" value="tolak" variant="outline" size="sm">
                      Tetap URL lama
                    </Button>
                  </form>
                </div>
              ) : null}

              <form action={recordPrice} className="mt-3 flex flex-wrap items-end gap-3">
                <input type="hidden" name="offerId" value={o.id} />
                <div className="space-y-2">
                  <Label htmlFor={`price-${o.id}`}>Harga hari ini (Rp)</Label>
                  <RupiahInput id={`price-${o.id}`} name="priceIdr" required {...PRICE_INPUT} />
                </div>
                <Button type="submit" variant="outline" disabled={recording}>
                  Catat harga
                </Button>
              </form>
              {priceState.offerId === o.id ? <Notice state={priceState} /> : null}

              {/*
                Mencatat pemeriksaan yang GAGAL, mis. listing hilang atau
                halamannya tidak bisa dibaca. Sengaja tidak menulis harga apa
                pun: PRD §7 butir 6 melarang percobaan gagal memperbarui waktu
                keberhasilan, karena itu akan membuat harga lama tampak baru
                diperiksa justru saat harganya sedang tidak bisa dipastikan.
              */}
              <form action={failedCheckAction} className="mt-3 flex flex-wrap items-end gap-3">
                <input type="hidden" name="offerId" value={o.id} />
                <input type="hidden" name="productId" value={product.id} />
                <div className="min-w-64 flex-1 space-y-2">
                  <Label htmlFor={`gagal-${o.id}`}>Pemeriksaan gagal karena</Label>
                  <Input
                    id={`gagal-${o.id}`}
                    name="alasan"
                    placeholder="Listing tidak ditemukan"
                    required
                  />
                </div>
                <Button type="submit" variant="ghost">
                  Catat kegagalan
                </Button>
              </form>

              {o.checks.length > 0 ? (
                <details className="mt-3">
                  <summary className="min-h-11 cursor-pointer content-center text-xs text-muted-foreground">
                    Riwayat pemeriksaan ({o.checks.length} terakhir)
                  </summary>
                  <ul className="mt-2 space-y-1 text-xs">
                    {o.checks.map((c, i) => (
                      <li key={`${o.id}-${i}`} className="flex flex-wrap gap-2">
                        <span
                          className={
                            c.outcome === "success" ? "text-success" : "text-destructive"
                          }
                        >
                          {c.outcome === "success" ? "Berhasil" : "Gagal"}
                        </span>
                        <span className="text-muted-foreground">
                          {new Date(c.attemptedAt).toLocaleString("id-ID")}
                          {c.errorSummary ? `: ${c.errorSummary}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
          Belum ada penawaran.
        </p>
      )}

      {product.deletedOffers.length > 0 ? (
        <details className="mt-4 rounded-lg border border-border p-4">
          <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-foreground">
            Penawaran terhapus ({product.deletedOffers.length})
          </summary>
          <p className="mt-1 text-xs text-muted-foreground">
            Tidak tampil di situs. Memulihkan mengembalikan penawaran beserta riwayat harganya; URL yang sama tidak bisa
            ditambahkan ulang sebagai penawaran baru untuk varian yang sama.
          </p>
          <ul className="mt-3 space-y-2">
            {product.deletedOffers.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted p-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {o.marketplace} · {o.sellerName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Varian {o.variantLabel} · dihapus {new Date(o.deletedAt).toLocaleString("id-ID")} ·{" "}
                    {o.latestPriceIdr !== null ? `harga terakhir ${formatIdr(o.latestPriceIdr)}` : "belum ada harga tercatat"}
                  </p>
                  <p className="break-all text-xs text-muted-foreground">{o.url}</p>
                </div>
                <form action={restoreAction}>
                  <input type="hidden" name="offerId" value={o.id} />
                  <input type="hidden" name="productId" value={product.id} />
                  <Button type="submit" variant="outline" size="sm">
                    Pulihkan
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {product.variants.length > 0 ? (
        <form action={add} className="mt-6 space-y-4 border-t border-border pt-5">
          <p className="text-sm font-semibold text-foreground">Tambah penawaran</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="variantId">Varian</Label>
              <select
                id="variantId"
                name="variantId"
                required
                className="flex min-h-11 w-full rounded-lg border border-border-strong bg-card px-3 text-base text-foreground"
              >
                {product.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.ramGb}/{v.storageGb} GB
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="listingStatus">Status listing</Label>
              <select
                id="listingStatus"
                name="listingStatus"
                defaultValue="active"
                className="flex min-h-11 w-full rounded-lg border border-border-strong bg-card px-3 text-base text-foreground"
              >
                <option value="active">Aktif</option>
                <option value="out-of-stock">Habis</option>
                <option value="ambiguous">Ambigu</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="marketplace">Marketplace</Label>
              <Input id="marketplace" name="marketplace" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sellerName">Nama penjual</Label>
              <Input id="sellerName" name="sellerName" required />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="url">URL listing</Label>
              <Input id="url" name="url" type="url" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="offerPrice">Harga sekarang (Rp)</Label>
              <RupiahInput id="offerPrice" name="priceIdr" aria-describedby="offerPrice-hint" {...PRICE_INPUT} />
              <p id="offerPrice-hint" className="text-xs text-muted-foreground">
                Boleh kosong. Bila diisi, harga langsung tercatat dengan waktu pemeriksaan sekarang.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="warranty">Garansi</Label>
              <Input id="warranty" name="warranty" placeholder="Boleh kosong" />
            </div>
            <div className="flex items-center gap-2 pt-8">
              <input
                id="sellerVerified"
                name="sellerVerified"
                type="checkbox"
                className="size-4"
              />
              <Label htmlFor="sellerVerified" className="font-normal">
                Penjual terverifikasi (hanya bila ada buktinya)
              </Label>
            </div>
          </div>
          <Button type="submit" disabled={adding}>
            Tambah penawaran
          </Button>
          <Notice state={addState} />
        </form>
      ) : null}
    </section>
  );
}
