// SB-08 lanjutan: memulihkan foto produk dari URL gambar aslinya, karena
// server InsForge ditutup dan storage-nya tidak bisa dibaca lagi.
//
// Cara kerja:
// - Nama berkas di storage lama = sha256(versi pipeline + URL asli + warna),
//   sama dengan `storageKeyFor` di src/lib/import/product-images.ts. Daftar
//   `foto-url-asli.json` ({ id, url }) disusun dari CSV impor, halaman Erafone,
//   dan pola nama GSMArena. Setiap URL dihitung ulang hash-nya di sini dan
//   ditolak bila tidak sama dengan kunci lama, jadi foto tidak bisa tertukar.
// - Foto diunduh, dioptimasi, dan diunggah lewat pipeline aplikasi
//   (`reprocessAssetPhoto`) dengan id, warna, urutan, dan hak pakai lama.
// - Foto yang sebelumnya dipulihkan dari cache gambar (original_url kosong)
//   diganti dengan berkas asli pada baris yang sama.
// - Satu sampul per warna: sampul lama kembali dipasang bila warnanya belum
//   punya sampul atau sampul sekarang hanya pengganti dari pemulihan cache.
//
// Bawaan hanya laporan (dry-run). Tulis ke produksi dengan --apply. Aman
// dijalankan ulang: foto yang sudah lengkap dilewati.
//   node --env-file=<.env.local> --import ./scripts/tests/register.mjs \
//        --experimental-strip-types <ini>.ts <folder-penyelamatan> [--apply]
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { selectAll } from "@/lib/backend/paged-read";
import { getAdminClient } from "@/lib/backend/supabase";
import { storageColorSuffix } from "@/lib/import/photo-rules";
import { reprocessAssetPhoto } from "@/lib/import/product-images";

type Saved = {
  id: string;
  productId: string;
  variantId: string | null;
  kind: string;
  alt: string;
  provenance: { source: string; url: string | null; retrievedAt: string };
  usageRights: string;
  color: string | null;
  sortOrder: number;
  isCover: boolean;
  insforgeKey: string;
};
type AssetRow = {
  id: string;
  product_id: string;
  color: string | null;
  is_cover: boolean;
  original_url: string | null;
  storage_key: string | null;
};

const dir = process.argv[2];
const apply = process.argv.includes("--apply");
if (!dir) throw new Error("Folder penyelamatan wajib diisi.");

const PIPELINE_VERSIONS = ["webp-v3-trim", "webp-v2-matte", "webp-v1"];
const BUCKET = "product-images";
// Cukup cepat tanpa membebani CDN asal dan database paket gratis.
const CONCURRENCY = 6;

function isOriginalOf(row: Saved, url: string): boolean {
  return PIPELINE_VERSIONS.some((version) =>
    // Foto sebelum galeri per warna (Oktober 2026) disimpan tanpa akhiran warna.
    [storageColorSuffix(row.color), ""].some((suffix) => {
      const hash = createHash("sha256").update(`${version}:${url}${suffix}`).digest("hex").slice(0, 24);
      return row.insforgeKey === `products/${row.productId}/${hash}.webp`;
    })
  );
}

const saved: Saved[] = JSON.parse(readFileSync(join(dir, "foto-menunggu-insforge.json"), "utf8"));
const urls = new Map<string, string>(
  (JSON.parse(readFileSync(join(dir, "foto-url-asli.json"), "utf8")) as { id: string; url: string }[]).map((r) => [r.id, r.url])
);

const db = getAdminClient();
const loadAssets = async () =>
  (await selectAll("product_assets", "id, product_id, color, is_cover, original_url, storage_key")) as unknown as AssetRow[];
const products = new Set(((await selectAll("products", "id")) as unknown as { id: string }[]).map((p) => p.id));
const assets = new Map((await loadAssets()).map((a) => [a.id, a]));

const tasks: { row: Saved; url: string; existing: AssetRow | undefined }[] = [];
let complete = 0;
let withoutUrl = 0;
let rejected = 0;
let productGone = 0;
for (const row of saved) {
  const existing = assets.get(row.id);
  if (existing?.original_url && existing.storage_key) complete += 1;
  else if (!urls.has(row.id)) withoutUrl += 1;
  else if (!isOriginalOf(row, urls.get(row.id)!)) rejected += 1;
  else if (!products.has(row.productId)) productGone += 1;
  else tasks.push({ row, url: urls.get(row.id)!, existing });
}
tasks.sort((a, b) => a.row.productId.localeCompare(b.row.productId) || a.row.sortOrder - b.row.sortOrder);

const upgrades = tasks.filter((t) => t.existing).length;
console.log(
  `foto lama: ${saved.length}; sudah lengkap: ${complete}; ditambahkan: ${tasks.length - upgrades}; ` +
    `diganti berkas asli: ${upgrades}; tanpa URL asli: ${withoutUrl}; hash tidak cocok: ${rejected}; produk terhapus: ${productGone}`
);
if (!apply) {
  console.log("Dry-run: tidak ada yang ditulis. Tambahkan --apply untuk menulis ke produksi.");
  process.exit(0);
}

const failed: { id: string; alt: string; url: string; reason: string }[] = [];
let written = 0;
async function restore({ row, url, existing }: (typeof tasks)[number]): Promise<void> {
  if (existing) {
    const { error } = await db.from("product_assets").update({ original_url: url }).eq("id", row.id);
    if (error) throw new Error(`product_assets ${row.id}: ${error.message}`);
  } else {
    const { error } = await db.from("product_assets").insert([
      {
        id: row.id,
        product_id: row.productId,
        variant_id: row.variantId,
        kind: "photo",
        // Alamat sementara di storage sendiri; diganti pipeline setelah unggah.
        src: db.storage.from(BUCKET).getPublicUrl(row.insforgeKey).data.publicUrl,
        alt: row.alt,
        source: row.provenance.source,
        source_url: row.provenance.url,
        retrieved_at: row.provenance.retrievedAt,
        usage_rights: row.usageRights,
        original_url: url,
        storage_key: null,
        color: row.color,
        sort_order: row.sortOrder,
        is_cover: false,
      },
    ]);
    if (error) throw new Error(`product_assets ${row.id}: ${error.message}`);
  }

  const result = await reprocessAssetPhoto(row.id, row.provenance.retrievedAt).catch((cause: unknown) => ({
    ok: false as const,
    reason: cause instanceof Error ? cause.message : "Galat tidak dikenal.",
  }));
  if (result.ok) {
    written += 1;
    if (written % 50 === 0) console.log(`  ${written}/${tasks.length}`);
    return;
  }
  failed.push({ id: row.id, alt: row.alt, url, reason: result.reason });
  // Kembalikan keadaan semula: tanpa baris yang menunjuk berkas yang tidak ada.
  if (existing) await db.from("product_assets").update({ original_url: null }).eq("id", row.id);
  else await db.from("product_assets").delete().eq("id", row.id).is("storage_key", null);
}

const queue = [...tasks];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let task = queue.shift(); task; task = queue.shift()) await restore(task);
  })
);

// Sampul lama. Indeks unik hanya membolehkan satu sampul per warna, jadi
// sampul pengganti dilepas dulu.
const groupOf = (productId: string, color: string | null) => `${productId}:${storageColorSuffix(color)}`;
const savedById = new Map(saved.map((r) => [r.id, r]));
const current = await loadAssets();
const currentIds = new Set(current.map((a) => a.id));
const coverOf = new Map(current.filter((a) => a.is_cover).map((a) => [groupOf(a.product_id, a.color), a.id]));
let covers = 0;
for (const row of saved.filter((r) => r.isCover && currentIds.has(r.id))) {
  const holder = coverOf.get(groupOf(row.productId, row.color));
  if (holder === row.id) continue;
  if (holder) {
    // Sampul yang tidak dikenal atau memang sampul lama tidak disentuh.
    if (savedById.get(holder)?.isCover !== false) continue;
    const released = await db.from("product_assets").update({ is_cover: false }).eq("id", holder);
    if (released.error) throw new Error(`sampul ${holder}: ${released.error.message}`);
  }
  const { error } = await db.from("product_assets").update({ is_cover: true }).eq("id", row.id);
  if (error) throw new Error(`sampul ${row.id}: ${error.message}`);
  coverOf.set(groupOf(row.productId, row.color), row.id);
  covers += 1;
}

writeFileSync(join(dir, "foto-url-asli-gagal.json"), JSON.stringify(failed, null, 2));
console.log(`tertulis: ${written} foto; sampul dipasang: ${covers}; gagal: ${failed.length}`);
for (const f of failed) console.log(`  ${f.alt}: ${f.reason} (${f.url})`);
