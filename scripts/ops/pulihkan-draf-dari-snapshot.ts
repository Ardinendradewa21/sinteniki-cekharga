// SB-08 lanjutan: memulihkan produk yang pernah ada di database InsForge tetapi
// tidak ikut pindah ke Supabase. Snapshot 4 Des 2026 hanya memuat produk
// terbit, jadi produk yang saat itu berstatus draft hilang. Snapshot cache
// katalog yang lebih lama (September sampai November 2026) masih memuatnya.
//
// - Produk selalu ditulis sebagai DRAFT: tidak tampil di situs sampai admin
//   memeriksa dan menerbitkannya.
// - Isi diambil dari snapshot terakhir yang memuat produk itu, berikut varian,
//   penawaran, dan riwayat harganya.
// - Dilewati: slug atau kunci sumber yang sudah ada di Supabase, model di
//   daftar pengecualian, dan data uji QA.
// - Daftar pengecualian model (kurasi 8 Oktober 2026) diisi ulang dari
//   data/backups/2026-10-08-kurasi-katalog.json dan contoh yang tertulis di
//   migrasi 20261008120000. Kunci lain di daftar lama tidak punya bukti tertulis.
//
// Bawaan hanya laporan (dry-run). Tulis ke produksi dengan --apply. Aman
// dijalankan ulang: baris yang sudah ada tidak ditimpa.
//   node --env-file=<.env.local> --import ./scripts/tests/register.mjs \
//        --experimental-strip-types <ini>.ts <folder-penyelamatan> [--apply]
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { selectAll } from "@/lib/backend/paged-read";
import { getAdminClient } from "@/lib/backend/supabase";

type Product = {
  id: string;
  slug: string;
  brand: string;
  model: string;
  specs: Record<string, unknown>;
  specsProvenance: { source: string; url: string | null; retrievedAt: string };
};
type Variant = { id: string; productId: string; ramGb: number; storageGb: number; region: string | null };
type Offer = {
  id: string;
  variantId: string;
  marketplace: string;
  sellerName: string;
  url: string;
  condition: string;
  warranty: string | null;
  listingStatus: string;
  sellerVerified: boolean;
  storeId?: string | null;
  colors?: string[];
};
type Observation = { id?: string; offerId: string; priceIdr: number; observedAt: string; origin?: string };
type Check = { id?: string; offerId: string; attemptedAt: string; outcome: string; errorSummary?: string | null };
type Snapshot = {
  products: Product[];
  variants: Variant[];
  offers: Offer[];
  priceObservations: Observation[];
  priceChecks: Check[];
  stores?: { id: string; slug: string }[];
};

const dir = process.argv[2];
const apply = process.argv.includes("--apply");
if (!dir) throw new Error("Folder penyelamatan wajib diisi.");

const snapshots: { takenAt: number; data: Snapshot }[] = [];
for (const sub of readdirSync(dir).filter((d) => d.startsWith("fetch-cache"))) {
  for (const file of readdirSync(join(dir, sub))) {
    let data: Snapshot;
    try {
      const raw = JSON.parse(readFileSync(join(dir, sub, file), "utf8"));
      const text = String(raw?.data?.body ?? "");
      data = JSON.parse(text.startsWith("{") ? text : Buffer.from(text, "base64").toString("utf8"));
    } catch {
      continue;
    }
    if (!Array.isArray(data?.products) || !Array.isArray(data.variants) || !Array.isArray(data.priceObservations)) continue;
    // Snapshot tidak menyimpan waktunya; harga terbaru di dalamnya mewakili umurnya.
    const takenAt = Math.max(0, ...data.priceObservations.map((o) => Date.parse(o.observedAt)));
    snapshots.push({ takenAt, data });
  }
}
snapshots.sort((a, b) => a.takenAt - b.takenAt);
if (snapshots.length === 0) throw new Error("Tidak ada snapshot katalog di folder penyelamatan.");

const sourceKey = (url: string | null) => {
  const match = url?.match(/^https:\/\/www\.gsmarena\.com\/(.+)\.php$/);
  return match ? `gsmarena:${match[1]}` : null;
};

const backup = JSON.parse(readFileSync("data/backups/2026-10-08-kurasi-katalog.json", "utf8")) as {
  deleted: { products: { source_key: string; brand: string; model: string }[] };
};
const exclusions = [
  ...backup.deleted.products.map((p) => ({ source_key: p.source_key, brand: p.brand, model: p.model })),
  { source_key: "gsmarena:oppo_k15_5g-14810", brand: "OPPO", model: "K15" },
].map((row) => ({ ...row, reason: "Tidak dijual di Indonesia (kurasi katalog 8 Oktober 2026)" }));
const excluded = new Set(exclusions.map((row) => row.source_key));

const db = getAdminClient();
const live = (await selectAll("products", "id, slug, source_key", { includeDeleted: true })) as {
  id: string;
  slug: string;
  source_key: string | null;
}[];
const taken = new Set(live.flatMap((p) => [p.id, p.slug, p.source_key ?? ""]).filter(Boolean));
for (const key of excluded) {
  if (live.some((p) => p.source_key === key)) throw new Error(`Model dikecualikan tetapi ada di katalog: ${key}`);
}

const latestOf = new Map<string, { product: Product; from: Snapshot }>();
for (const { data } of snapshots) for (const product of data.products) latestOf.set(product.id, { product, from: data });

const isMissing = ({ product }: { product: Product }) => {
  const key = sourceKey(product.specsProvenance.url);
  return (
    !taken.has(product.id) &&
    !taken.has(product.slug) &&
    !(key && (taken.has(key) || excluded.has(key))) &&
    !product.brand.startsWith("QA")
  );
};
const missing = [...latestOf.values()].filter(isMissing);

const { data: storeRows, error: storeError } = await db.from("stores").select("id, slug");
if (storeError) throw new Error(storeError.message);
const storeBySlug = new Map((storeRows ?? []).map((s) => [s.slug as string, s.id as string]));

const rows = {
  products: [] as Record<string, unknown>[],
  variants: [] as Record<string, unknown>[],
  offers: [] as Record<string, unknown>[],
};
const offerIds = new Set<string>();
for (const { product, from } of missing) {
  rows.products.push({
    id: product.id,
    slug: product.slug,
    brand: product.brand,
    model: product.model,
    specs: product.specs,
    specs_source: product.specsProvenance.source,
    specs_source_url: product.specsProvenance.url,
    specs_retrieved_at: product.specsProvenance.retrievedAt,
    source_key: sourceKey(product.specsProvenance.url),
    status: "draft",
  });
  const variants = from.variants.filter((v) => v.productId === product.id);
  const variantIds = new Set(variants.map((v) => v.id));
  const offers = from.offers.filter((o) => variantIds.has(o.variantId));
  for (const v of variants) {
    rows.variants.push({ id: v.id, product_id: v.productId, ram_gb: v.ramGb, storage_gb: v.storageGb, region: v.region });
  }
  for (const o of offers) {
    offerIds.add(o.id);
    const storeSlug = from.stores?.find((s) => s.id === o.storeId)?.slug;
    rows.offers.push({
      id: o.id,
      variant_id: o.variantId,
      marketplace: o.marketplace,
      seller_name: o.sellerName,
      url: o.url,
      condition: o.condition,
      warranty: o.warranty,
      listing_status: o.listingStatus,
      seller_verified: o.sellerVerified,
      store_id: (storeSlug && storeBySlug.get(storeSlug)) || null,
      colors: o.colors ?? [],
    });
  }
  console.log(`  ${product.brand} ${product.model}: ${variants.length} varian, ${offers.length} penawaran`);
}

const observations = new Map<string, Record<string, unknown>>();
const checks = new Map<string, Record<string, unknown>>();
for (const { data } of snapshots) {
  for (const o of data.priceObservations) {
    if (!offerIds.has(o.offerId)) continue;
    observations.set(`${o.offerId}|${o.observedAt}`, {
      id: o.id ?? randomUUID(),
      offer_id: o.offerId,
      price_idr: o.priceIdr,
      observed_at: o.observedAt,
      origin: o.origin === "automatic" ? "automatic" : "manual",
    });
  }
  for (const c of data.priceChecks ?? []) {
    if (!offerIds.has(c.offerId)) continue;
    checks.set(`${c.offerId}|${c.attemptedAt}|${c.outcome}`, {
      id: c.id ?? randomUUID(),
      offer_id: c.offerId,
      attempted_at: c.attemptedAt,
      outcome: c.outcome,
      error_summary: c.outcome === "failure" ? (c.errorSummary ?? "Tidak tercatat") : null,
    });
  }
}

console.log(
  `draf dipulihkan: ${rows.products.length} produk, ${rows.variants.length} varian, ${rows.offers.length} penawaran, ` +
    `${observations.size} titik harga, ${checks.size} pemeriksaan; pengecualian model: ${exclusions.length}`
);
if (!apply) {
  console.log("Dry-run: tidak ada yang ditulis. Tambahkan --apply untuk menulis ke produksi.");
  process.exit(0);
}

async function insertMissing(table: string, values: Record<string, unknown>[], onConflict: string) {
  if (values.length === 0) return;
  const { error } = await db.from(table).upsert(values, { onConflict, ignoreDuplicates: true });
  if (error) throw new Error(`${table}: ${error.message}`);
  console.log(`ok ${table}: ${values.length}`);
}
await insertMissing("catalog_exclusions", exclusions, "source_key");
await insertMissing("products", rows.products, "id");
await insertMissing("variants", rows.variants, "id");
await insertMissing("offers", rows.offers, "id");
await insertMissing("price_observations", [...observations.values()], "offer_id,observed_at");
await insertMissing("price_checks", [...checks.values()], "offer_id,attempted_at,outcome");
