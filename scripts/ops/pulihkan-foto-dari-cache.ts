// SB-08 lanjutan: memulihkan foto produk dari cache optimasi gambar Next
// (`.next/cache/images` yang disalin ke folder penyelamatan 5 Des 2026),
// karena storage InsForge tidak menjawab sejak 5 Des 2026.
//
// Cara kerja:
// - Nama folder cache Next = sha256 base64url dari [4, href, lebar, kualitas,
//   mime] (`ImageOptimizerCache.getCacheKey`, Next 16.3). Kunci itu dihitung
//   ulang untuk setiap foto di `foto-menunggu-insforge.json`.
// - Next tidak memperbesar gambar, jadi berkas yang lebarnya di bawah lebar
//   permintaan adalah ukuran asli foto. Thumbnail kecil (sisi < 150 px, atau
//   hasil perkecilan di bawah 384 px) dilewati.
// - Hanya produk yang saat ini belum punya foto sama sekali yang diisi, supaya
//   galeri yang sudah diatur admin tidak berubah. Satu pengecualian: grup warna
//   yang berfoto tetapi tanpa sampul mendapat kembali sampul lamanya.
// - Baris memakai id lama, jadi bila InsForge pulih, pemulihan penuh menimpa
//   baris yang sama. original_url dikosongkan karena URL gambar asli tidak
//   diketahui.
//
// Bawaan hanya laporan (dry-run). Tulis ke produksi dengan --apply.
//   node --env-file=<.env.local> --import ./scripts/tests/register.mjs \
//        --experimental-strip-types <ini>.ts <folder-penyelamatan> [--apply]
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import sharp from "sharp";

import { getAdminClient } from "@/lib/backend/supabase";

type Pending = {
  id: string;
  productId: string;
  variantId: string | null;
  kind: string;
  src: string;
  alt: string;
  provenance: { source: string; url: string | null; retrievedAt: string };
  usageRights: string;
  color: string | null;
  sortOrder: number;
  isCover: boolean;
};

type CacheFile = { path: string; requestedWidth: number };

const dir = process.argv[2];
const apply = process.argv.includes("--apply");
if (!dir) throw new Error("Folder penyelamatan wajib diisi.");

const BUCKET = "product-images";
const NEXT_CACHE_VERSION = 4;
const WIDTHS = [16, 32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];
const QUALITY = 75;
const MIMES = ["image/avif", "image/webp"];
const MIN_ORIGINAL_SIDE = 150;
const MIN_DOWNSCALED_WIDTH = 384;

const pending: Pending[] = JSON.parse(readFileSync(join(dir, "foto-menunggu-insforge.json"), "utf8"));

const cacheDirs = new Map<string, string>();
for (const sub of readdirSync(dir).filter((d) => d.startsWith("images-"))) {
  for (const key of readdirSync(join(dir, sub))) {
    const file = readdirSync(join(dir, sub, key))[0];
    if (file) cacheDirs.set(key, join(dir, sub, key, file));
  }
}

function cacheKey(href: string, width: number, mime: string): string {
  const hash = createHash("sha256");
  for (const item of [NEXT_CACHE_VERSION, href, width, QUALITY, mime]) hash.update(String(item));
  return hash.digest("base64url");
}

function cacheFilesFor(src: string): CacheFile[] {
  const found: CacheFile[] = [];
  for (const href of new Set([src, src.split("?")[0]])) {
    for (const width of WIDTHS) {
      for (const mime of MIMES) {
        const path = cacheDirs.get(cacheKey(href, width, mime));
        if (path) found.push({ path, requestedWidth: width });
      }
    }
  }
  return found;
}

/** Berkas terbesar yang layak tampil, atau null bila hanya ada thumbnail. */
async function bestFile(src: string) {
  let best: { path: string; width: number; height: number } | null = null;
  for (const file of cacheFilesFor(src)) {
    const meta = await sharp(file.path).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    const isOriginal = width < file.requestedWidth;
    const usable = isOriginal ? Math.max(width, height) >= MIN_ORIGINAL_SIDE : width >= MIN_DOWNSCALED_WIDTH;
    if (usable && (!best || width * height > best.width * best.height)) best = { path: file.path, width, height };
  }
  return best;
}

const db = getAdminClient();

const { data: products, error: productError } = await db
  .from("products")
  .select("id, brand, model")
  .is("deleted_at", null);
if (productError) throw new Error(productError.message);
const { data: photoRows, error: photoError } = await db
  .from("product_assets")
  .select("id, product_id, color, is_cover")
  .eq("kind", "photo");
if (photoError) throw new Error(photoError.message);

const groupOf = (productId: string, color: string | null) => `${productId}:${color ?? ""}`;
const withPhotos = new Set((photoRows ?? []).map((r) => r.product_id as string));
const names = new Map((products ?? []).map((p) => [p.id as string, `${p.brand} ${p.model}`]));
const targets = new Set([...names.keys()].filter((id) => !withPhotos.has(id)));
const existingIds = new Set((photoRows ?? []).map((r) => r.id as string));
// Grup warna yang sudah berfoto tetapi sampulnya masih tertahan di InsForge:
// hanya sampul lamanya yang dipulihkan, foto lain di grup itu tidak diubah.
const coveredGroups = new Set(
  (photoRows ?? []).filter((r) => r.is_cover).map((r) => groupOf(r.product_id as string, r.color as string | null))
);
const groupsWithoutCover = new Set(
  (photoRows ?? [])
    .map((r) => groupOf(r.product_id as string, r.color as string | null))
    .filter((group) => !coveredGroups.has(group))
);

type Planned = Pending & { file: string; width: number; height: number };
const planned: Planned[] = [];
for (const row of pending) {
  if (row.kind !== "photo" || existingIds.has(row.id)) continue;
  const fillsProduct = targets.has(row.productId);
  const fillsCover = row.isCover && groupsWithoutCover.has(groupOf(row.productId, row.color));
  if (!fillsProduct && !fillsCover) continue;
  const best = await bestFile(row.src);
  if (best) planned.push({ ...row, file: best.path, width: best.width, height: best.height });
}

// Satu sampul per warna: pertahankan sampul lama bila ikut terpulihkan,
// selain itu foto dengan urutan terkecil di warna itu menjadi sampul.
const coverByGroup = new Map<string, string>();
for (const row of [...planned].sort((a, b) => Number(b.isCover) - Number(a.isCover) || a.sortOrder - b.sortOrder)) {
  const group = `${row.productId}:${row.color ?? ""}`;
  if (!coverByGroup.has(group)) coverByGroup.set(group, row.id);
}

const helped = new Set(planned.filter((r) => targets.has(r.productId)).map((r) => r.productId));
console.log(`produk tanpa foto: ${targets.size}; tertolong: ${helped.size}; foto dipulihkan: ${planned.length}`);
for (const row of planned.filter((r) => !targets.has(r.productId))) {
  console.log(`  sampul ${names.get(row.productId)} (${row.color ?? "tanpa warna"}): ${row.width}x${row.height}`);
}
for (const id of targets) {
  const rows = planned.filter((r) => r.productId === id);
  console.log(`  ${names.get(id)}: ${rows.length ? rows.map((r) => `${r.width}x${r.height}`).join(", ") : "tidak ada di cache"}`);
}

if (!apply) {
  console.log("Dry-run: tidak ada yang ditulis. Tambahkan --apply untuk menulis ke produksi.");
  process.exit(0);
}

const bucket = db.storage.from(BUCKET);
const done: { id: string; productId: string; key: string }[] = [];
for (const row of planned) {
  const key = `products/${row.productId}/${createHash("sha256").update(`cache-restore:${row.id}`).digest("hex").slice(0, 24)}.webp`;
  const webp = await sharp(row.file).webp({ quality: 90 }).toBuffer();
  const uploaded = await bucket.upload(key, new Blob([new Uint8Array(webp)], { type: "image/webp" }), {
    contentType: "image/webp",
    upsert: true,
  });
  if (uploaded.error || !uploaded.data) throw new Error(`unggah ${row.id}: ${uploaded.error?.message}`);
  const storageKey = uploaded.data.path || key;
  const publicUrl = bucket.getPublicUrl(storageKey).data.publicUrl;
  const { error } = await db.from("product_assets").upsert(
    [
      {
        id: row.id,
        product_id: row.productId,
        variant_id: row.variantId,
        kind: "photo",
        src: publicUrl,
        alt: row.alt,
        source: row.provenance.source,
        source_url: row.provenance.url,
        retrieved_at: row.provenance.retrievedAt,
        usage_rights: row.usageRights,
        storage_key: storageKey,
        original_url: null,
        color: row.color,
        sort_order: row.sortOrder,
        is_cover: coverByGroup.get(`${row.productId}:${row.color ?? ""}`) === row.id,
      },
    ],
    { onConflict: "id" }
  );
  if (error) {
    await bucket.remove([storageKey]);
    throw new Error(`product_assets ${row.id}: ${error.message}`);
  }
  done.push({ id: row.id, productId: row.productId, key: storageKey });
}

// Jalankan ulang aman: baris yang sudah ada dilewati, daftar lama ditambah.
const logFile = join(dir, "foto-dipulihkan-dari-cache.json");
const previous: typeof done = (() => {
  try {
    return JSON.parse(readFileSync(logFile, "utf8"));
  } catch {
    return [];
  }
})();
writeFileSync(logFile, JSON.stringify([...previous, ...done], null, 2));
console.log(`tertulis: ${done.length} foto (daftar di foto-dipulihkan-dari-cache.json)`);
