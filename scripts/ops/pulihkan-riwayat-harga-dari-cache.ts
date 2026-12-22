// SB-08 lanjutan: memulihkan riwayat harga (price_observations dan
// price_checks) dari cache data Next yang diselamatkan 5 Des 2026. InsForge
// ditutup tanpa cadangan, jadi cache ini satu-satunya salinan riwayat lama.
//
// Sumber: semua entri `fetch-cache*` di folder penyelamatan, yaitu snapshot
// katalog (Sep sampai 4 Des 2026, baris ber-id dan ber-origin) dan cache
// grafik riwayat harga per varian (PB-36, tanpa id dan origin).
//
// Aturan:
// - Titik dikenali dari (offer_id, observed_at), sama dengan batasan unik
//   tabel, jadi baris yang sudah ada tidak disentuh dan skrip aman diulang.
// - Hanya penawaran yang ada di Supabase. Penawaran yang sudah dihapus sebelum
//   migrasi tidak ikut pindah, jadi titiknya dilewati dan dihitung.
// - Origin yang tidak tercatat di cache diisi "manual" (asal sebagian besar
//   titik ber-origin di periode yang sama).
// - Titik yang lebih baru dari harga terkini penawaran ditolak, supaya harga
//   yang tampil tidak berubah.
//
// Bawaan hanya laporan. Tulis ke produksi dengan --apply.
//   node --env-file=<.env.local> --import ./scripts/tests/register.mjs \
//        --experimental-strip-types <ini>.ts <folder-penyelamatan> [--apply]
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { getAdminClient } from "@/lib/backend/supabase";
import { selectAll } from "@/lib/backend/paged-read";

type Observation = { id?: string; offerId: string; priceIdr: number; observedAt: string; origin?: string };
type Check = { id?: string; offerId: string; attemptedAt: string; outcome: string; errorSummary?: string | null };

const dir = process.argv[2];
const apply = process.argv.includes("--apply");
if (!dir) throw new Error("Folder penyelamatan wajib diisi.");

const observations = new Map<string, Observation>();
const checks = new Map<string, Check>();
const merge = <T extends object>(map: Map<string, T>, key: string, row: T) => map.set(key, { ...map.get(key), ...row });

for (const sub of readdirSync(dir).filter((d) => d.startsWith("fetch-cache"))) {
  for (const file of readdirSync(join(dir, sub))) {
    let body: unknown;
    try {
      const raw = JSON.parse(readFileSync(join(dir, sub, file), "utf8"));
      const text = String(raw?.data?.body ?? "");
      body = JSON.parse(text.startsWith("{") || text.startsWith("[") ? text : Buffer.from(text, "base64").toString("utf8"));
    } catch {
      continue;
    }
    if (!body || Array.isArray(body) || typeof body !== "object") continue;
    const entry = body as Record<string, unknown>;
    for (const o of (entry.observations ?? entry.priceObservations ?? []) as Observation[]) {
      if (o?.offerId && o.observedAt && Number.isFinite(o.priceIdr)) merge(observations, `${o.offerId}|${o.observedAt}`, o);
    }
    for (const c of (entry.checks ?? entry.priceChecks ?? []) as Check[]) {
      if (c?.offerId && c.attemptedAt && c.outcome) merge(checks, `${c.offerId}|${c.attemptedAt}|${c.outcome}`, c);
    }
  }
}

const db = getAdminClient();
const offers = (await selectAll("offers", "id", { includeDeleted: true })) as { id: string }[];
const offerIds = new Set(offers.map((o) => o.id));
const existingObs = (await selectAll("price_observations", "id, offer_id, observed_at", {
  includeDeleted: true,
})) as { offer_id: string; observed_at: string }[];
const existingChecks = (await selectAll("price_checks", "id, offer_id, attempted_at, outcome", {
  includeDeleted: true,
})) as { offer_id: string; attempted_at: string; outcome: string }[];

const iso = (value: string) => new Date(value).toISOString();
const haveObs = new Set(existingObs.map((r) => `${r.offer_id}|${iso(r.observed_at)}`));
const haveChecks = new Set(existingChecks.map((r) => `${r.offer_id}|${iso(r.attempted_at)}|${r.outcome}`));
const latest = new Map<string, string>();
for (const r of existingObs) {
  const at = iso(r.observed_at);
  if ((latest.get(r.offer_id) ?? "") < at) latest.set(r.offer_id, at);
}

let orphan = 0;
let tooNew = 0;
const newObs = [...observations.values()].filter((o) => {
  if (!offerIds.has(o.offerId)) return (orphan += 1), false;
  const at = iso(o.observedAt);
  if (at > (latest.get(o.offerId) ?? "")) return (tooNew += 1), false;
  return !haveObs.has(`${o.offerId}|${at}`);
});
const newChecks = [...checks.values()].filter(
  (c) =>
    offerIds.has(c.offerId) &&
    iso(c.attemptedAt) <= (latest.get(c.offerId) ?? "") &&
    !haveChecks.has(`${c.offerId}|${iso(c.attemptedAt)}|${c.outcome}`)
);

const months: Record<string, number> = {};
for (const o of newObs) months[o.observedAt.slice(0, 7)] = (months[o.observedAt.slice(0, 7)] ?? 0) + 1;
console.log(`cache: ${observations.size} titik harga, ${checks.size} pemeriksaan`);
console.log(`baru: ${newObs.length} titik harga, ${newChecks.length} pemeriksaan; per bulan ${JSON.stringify(months)}`);
console.log(`dilewati: ${orphan} titik milik penawaran yang tidak ada di Supabase, ${tooNew} titik lebih baru dari harga terkini`);

if (!apply) {
  console.log("Dry-run: tidak ada yang ditulis. Tambahkan --apply untuk menulis ke produksi.");
  process.exit(0);
}

async function insert(table: string, rows: Record<string, unknown>[], onConflict: string) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from(table).upsert(rows.slice(i, i + 500), { onConflict, ignoreDuplicates: true });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

await insert(
  "price_observations",
  newObs.map((o) => ({
    // Satu batch PostgREST memakai kolom gabungan semua baris: id kosong
    // menjadi null, bukan bawaan tabel. Titik tanpa id diberi UUID baru.
    id: o.id ?? randomUUID(),
    offer_id: o.offerId,
    price_idr: o.priceIdr,
    observed_at: o.observedAt,
    origin: o.origin === "automatic" ? "automatic" : "manual",
  })),
  "offer_id,observed_at"
);
await insert(
  "price_checks",
  newChecks.map((c) => ({
    id: c.id ?? randomUUID(),
    offer_id: c.offerId,
    attempted_at: c.attemptedAt,
    outcome: c.outcome,
    error_summary: c.outcome === "failure" ? (c.errorSummary ?? "Tidak tercatat") : null,
  })),
  "offer_id,attempted_at,outcome"
);
console.log(`tertulis: ${newObs.length} titik harga, ${newChecks.length} pemeriksaan`);
