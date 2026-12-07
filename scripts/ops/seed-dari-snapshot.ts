// SB-08: isi database Supabase dari snapshot cache katalog 4 Des 2026 22.32 WIB.
// Idempoten: upsert per id (jalankan ulang aman). Foto: hanya yang punya URL
// gambar asli, diproses lewat reprocessAssetPhoto (pipeline aplikasi). Foto
// lain dicatat ke berkas JSON untuk dipulihkan dari storage InsForge nanti.
//
// Jalankan dari worktree:
//   node --env-file=<.env.local> --import ./scripts/tests/register.mjs \
//        --experimental-strip-types <ini>.ts <folder-snapshot> [--photos]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { getAdminClient } from "@/lib/backend/supabase";
import { reprocessAssetPhoto } from "@/lib/import/product-images";

type Snap = {
  products: { id: string; slug: string; brand: string; model: string; specs: unknown; specsProvenance: { source: string; url: string | null; retrievedAt: string }; status: string }[];
  variants: { id: string; productId: string; ramGb: number; storageGb: number; region: string | null }[];
  assets: { id: string; productId: string; variantId: string | null; kind: string; src: string; alt: string; provenance: { source: string; url: string | null; retrievedAt: string }; usageRights: string; color: string | null; sortOrder: number; isCover: boolean }[];
  reviews: { id: string; productId: string; variantId: string | null; channelName: string; videoUrl: string; publishedAt: string; timestampSeconds: number | null; aspect: string; summary: string; strengths: string[]; limitations: string[]; verdict: string | null; goodFor: string[]; notFor: string[]; strengthSeconds: (number | null)[]; limitationSeconds: (number | null)[]; testContext: string | null; isSponsored: boolean; status: string }[];
  offers: { id: string; variantId: string; marketplace: string; sellerName: string; url: string; condition: string; warranty: string | null; listingStatus: string; sellerVerified: boolean; storeId: string | null; colors: string[] }[];
  priceObservations: { id: string; offerId: string; priceIdr: number; observedAt: string; origin: string }[];
  priceChecks: { id: string; offerId: string; attemptedAt: string; outcome: string; errorSummary: string | null }[];
  stores: { id: string; slug: string; name: string; kind: string }[];
  slugRedirects: { oldSlug: string; productId: string }[];
};

const dir = process.argv[2];
const withPhotos = process.argv.includes("--photos");
const file = readdirSync(dir).find((f) => f.startsWith("a870f43de04f"));
if (!file) throw new Error("Snapshot a870f43de04f... tidak ditemukan");
const raw = JSON.parse(readFileSync(join(dir, file), "utf8"));
const body: string = raw.data.body;
const snap: Snap = JSON.parse(body.startsWith("{") ? body : Buffer.from(body, "base64").toString("utf8"));

const db = getAdminClient();
const IMAGE_URL = /\.(jpe?g|png|webp|avif|gif)(\?|$)/i;

async function upsert(table: string, rows: Record<string, unknown>[], onConflict = "id") {
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await db.from(table).upsert(rows.slice(i, i + 200), { onConflict });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  console.log(`ok ${table}: ${rows.length}`);
}

// Toko sudah diisi migrasi dengan UUID baru: petakan id snapshot lewat slug.
const { data: liveStores, error: storeError } = await db.from("stores").select("id, slug");
if (storeError) throw new Error(storeError.message);
const storeBySlug = new Map((liveStores ?? []).map((s) => [s.slug as string, s.id as string]));
const storeId = new Map(snap.stores.map((s) => [s.id, storeBySlug.get(s.slug) ?? null]));
const missingStores = snap.stores.filter((s) => !storeBySlug.has(s.slug)).map((s) => s.slug);
if (missingStores.length > 0) throw new Error(`Toko belum ada di Supabase: ${missingStores.join(", ")}`);

const sourceKey = (url: string | null) => {
  const m = url?.match(/^https:\/\/www\.gsmarena\.com\/(.+)\.php$/);
  return m ? `gsmarena:${m[1]}` : null;
};

await upsert("products", snap.products.map((p) => ({
  id: p.id, slug: p.slug, brand: p.brand, model: p.model, specs: p.specs,
  specs_source: p.specsProvenance.source, specs_source_url: p.specsProvenance.url,
  specs_retrieved_at: p.specsProvenance.retrievedAt, source_key: sourceKey(p.specsProvenance.url),
  status: p.status,
})));
await upsert("variants", snap.variants.map((v) => ({
  id: v.id, product_id: v.productId, ram_gb: v.ramGb, storage_gb: v.storageGb, region: v.region,
})));
await upsert("offers", snap.offers.map((o) => ({
  id: o.id, variant_id: o.variantId, marketplace: o.marketplace, seller_name: o.sellerName, url: o.url,
  condition: o.condition, warranty: o.warranty, listing_status: o.listingStatus, seller_verified: o.sellerVerified,
  store_id: o.storeId ? storeId.get(o.storeId) ?? null : null, colors: o.colors,
})));
await upsert("price_observations", snap.priceObservations.map((x) => ({
  id: x.id, offer_id: x.offerId, price_idr: x.priceIdr, observed_at: x.observedAt, origin: x.origin,
})));
await upsert("price_checks", snap.priceChecks.map((x) => ({
  id: x.id, offer_id: x.offerId, attempted_at: x.attemptedAt, outcome: x.outcome, error_summary: x.errorSummary,
})));
await upsert("review_summaries", snap.reviews.map((r) => ({
  id: r.id, product_id: r.productId, variant_id: r.variantId, channel_name: r.channelName, video_url: r.videoUrl,
  published_at: r.publishedAt, timestamp_seconds: r.timestampSeconds, aspect: r.aspect, summary: r.summary,
  strengths: r.strengths, limitations: r.limitations, verdict: r.verdict, good_for: r.goodFor, not_for: r.notFor,
  strength_seconds: r.strengthSeconds, limitation_seconds: r.limitationSeconds, test_context: r.testContext,
  is_sponsored: r.isSponsored, status: r.status,
})));
await upsert("product_slug_redirects", snap.slugRedirects.map((r) => ({ old_slug: r.oldSlug, product_id: r.productId })), "old_slug");

const generic = snap.assets.filter((a) => a.kind !== "photo");
await upsert("product_assets", generic.map((a) => ({
  id: a.id, product_id: a.productId, variant_id: a.variantId, kind: a.kind, src: a.src, alt: a.alt,
  source: a.provenance.source, source_url: a.provenance.url, retrieved_at: a.provenance.retrievedAt,
  usage_rights: a.usageRights, color: a.color, sort_order: a.sortOrder, is_cover: a.isCover,
})));

const photos = snap.assets.filter((a) => a.kind === "photo");
const recoverable = photos.filter((a) => a.provenance.url && IMAGE_URL.test(a.provenance.url));
const pending = photos.filter((a) => !recoverable.includes(a));

if (withPhotos) {
  const failed: { id: string; url: string | null; reason: string }[] = [];
  let done = 0;
  for (const a of recoverable) {
    // Baris dulu (src lama sementara), lalu pipeline mengganti src/storage_key.
    const row = {
      id: a.id, product_id: a.productId, variant_id: a.variantId, kind: "photo", src: a.src, alt: a.alt,
      source: a.provenance.source, source_url: a.provenance.url, retrieved_at: a.provenance.retrievedAt,
      usage_rights: a.usageRights, color: a.color, sort_order: a.sortOrder, is_cover: a.isCover,
      original_url: a.provenance.url, storage_key: null,
    };
    const { data: existing } = await db.from("product_assets").select("storage_key").eq("id", a.id).limit(1);
    if (!existing?.[0]?.storage_key) {
      const { error } = await db.from("product_assets").upsert([row], { onConflict: "id" });
      if (error) throw new Error(`product_assets ${a.id}: ${error.message}`);
    }
    const result = await reprocessAssetPhoto(a.id, a.provenance.retrievedAt);
    if (!result.ok) {
      failed.push({ id: a.id, url: a.provenance.url, reason: result.reason });
      // Jangan tinggalkan baris yang menunjuk ke storage InsForge.
      await db.from("product_assets").delete().eq("id", a.id).is("storage_key", null);
    } else done += 1;
  }
  console.log(`foto: ${done} tersimpan di Supabase, ${failed.length} gagal`);
  pending.push(...photos.filter((a) => failed.some((f) => f.id === a.id)));
  writeFileSync(join(dir, "..", "foto-gagal-unduh.json"), JSON.stringify(failed, null, 2));
}

// Foto yang menunggu InsForge: baris lengkap + kunci storage InsForge (dari src).
writeFileSync(
  join(dir, "..", "foto-menunggu-insforge.json"),
  JSON.stringify(pending.map((a) => ({ ...a, insforgeKey: decodeURIComponent(a.src.split("/objects/")[1]?.split("?")[0] ?? "") })), null, 2)
);
console.log(`foto menunggu InsForge: ${pending.length} (dicatat di foto-menunggu-insforge.json)`);
