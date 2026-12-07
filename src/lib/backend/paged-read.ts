import "server-only";

import { getAdminClient } from "@/lib/backend/supabase";

/**
 * Pembacaan admin yang tidak pernah terpotong diam-diam.
 *
 * `.limit(n)` saja tidak cukup: PostgREST membatasi jumlah baris per respons
 * (`max-rows`) terlepas dari angka yang diminta, dan kelebihannya dibuang tanpa
 * error. Halaman admin lalu menampilkan jumlah penawaran atau varian yang salah
 * seolah-olah benar. Fungsi di sini memecah filter `.in()` per kelompok dan
 * membaca per halaman sampai habis.
 */

type Row = Record<string, unknown>;

/**
 * Anggaran panjang nilai `.in()` per permintaan, dalam karakter URL.
 *
 * Seluruh nilai `.in()` masuk ke URL, dan gateway bisa menolak URL yang
 * terlalu panjang. Angkanya dari gateway InsForge (backend sebelum 5 Des 2026,
 * terukur 2026-09-22): 80 UUID (≈3 KB) lolos, 100 UUID (≈3,8 KB) 502. Batas
 * Supabase belum diukur, jadi angka aman ini dipertahankan. Kelompok dipecah
 * menurut PANJANG, bukan jumlah, karena nilai non-UUID (mis. `source_key`)
 * bisa jauh lebih panjang setelah di-URL-encode. 1.800 karakter menyisakan
 * ruang untuk nama kolom, filter lain, urutan, dan paginasi.
 */
const MAX_IN_URL_CHARS = 1800;
/** Batas jumlah tambahan supaya daftar nilai yang sangat pendek tetap wajar. */
const MAX_IN_VALUES = 80;
const PAGE_SIZE = 1000;

function chunkForUrl(values: readonly string[]): string[][] {
  const groups: string[][] = [];
  let current: string[] = [];
  let length = 0;

  for (const value of values) {
    // +3 untuk koma pemisah dan kemungkinan tanda kutip dari postgrest-js.
    const size = encodeURIComponent(value).length + 3;
    if (
      current.length > 0 &&
      (length + size > MAX_IN_URL_CHARS || current.length >= MAX_IN_VALUES)
    ) {
      groups.push(current);
      current = [];
      length = 0;
    }
    current.push(value);
    length += size;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

/**
 * Ringkasan error yang benar-benar terbaca di log. Objek error SDK tercetak
 * `{}` oleh console, sehingga penyebab seperti 502 dari gateway tersembunyi.
 */
export function describeError(error: unknown): { message: string; status?: unknown; code?: unknown } {
  const record = (error ?? {}) as Record<string, unknown>;
  return {
    // Halaman galat HTML dari gateway ("<html>...504 Gateway Time-out") jadi teks pendek.
    message: String(record.message ?? error)
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200),
    status: record.status ?? record.statusCode,
    code: record.code,
  };
}

type OrderBy = { column: string; ascending: boolean };

/**
 * Kolom penanda hapus lunak per tabel (aturan system design 8, migrasi
 * soft-delete). Pembacaan lewat helper di berkas ini otomatis mengabaikan
 * baris yang terhapus/dibatalkan; pemanggil yang memang butuh baris itu
 * (mis. impor yang memulihkan produk terhapus) meminta `includeDeleted`.
 */
const SOFT_DELETE_COLUMN: Readonly<Record<string, "deleted_at" | "voided_at">> = {
  products: "deleted_at",
  offers: "deleted_at",
  stores: "deleted_at",
  insertion_orders: "deleted_at",
  price_observations: "voided_at",
  price_checks: "voided_at",
};

/**
 * Semua baris yang `column` bernilai salah satu `values`. Urutan selalu diakhiri
 * kolom unik (`id`, atau `uniqueKey` untuk tabel berkunci gabungan tanpa `id`)
 * supaya paginasi deterministik. Melempar error bila backend gagal.
 */
export async function selectWhereIn(
  table: string,
  columns: string,
  column: string,
  values: readonly string[],
  options: {
    /** Rentang inklusif pada kolom lain, mis. waktu pengamatan dalam berkas. */
    range?: { column: string; gte: string; lte: string };
    order?: OrderBy[];
    /**
     * Kolom yang bersama-sama unik, pengganti `id` untuk tabel berkunci
     * gabungan (mis. scrape_results, ad_stats_daily). Tanpa ini, query ke
     * tabel tanpa kolom `id` selalu gagal.
     */
    uniqueKey?: string[];
    /** Ikut membaca baris yang dihapus lunak / dibatalkan. */
    includeDeleted?: boolean;
  } = {}
): Promise<Row[]> {
  const softColumn = options.includeDeleted ? undefined : SOFT_DELETE_COLUMN[table];
  const db = getAdminClient();
  const order = [
    ...(options.order ?? []),
    ...(options.uniqueKey ?? ["id"]).map((column) => ({ column, ascending: true })),
  ];
  const rows: Row[] = [];

  for (const group of chunkForUrl([...new Set(values)])) {
    for (let from = 0; ; from += PAGE_SIZE) {
      let query = db.from(table).select(columns).in(column, group);
      if (softColumn) query = query.is(softColumn, null);
      if (options.range) {
        query = query
          .gte(options.range.column, options.range.gte)
          .lte(options.range.column, options.range.lte);
      }
      for (const o of order) query = query.order(o.column, { ascending: o.ascending });

      const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
      if (error) {
        console.error(`[baca] gagal membaca "${table}":`, describeError(error));
        throw new Error(`Gagal membaca "${table}".`);
      }
      const page = (data ?? []) as unknown as Row[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
  }

  return rows;
}

/** Semua baris satu tabel, tanpa batas diam-diam. */
export async function selectAll(
  table: string,
  columns: string,
  options: { includeDeleted?: boolean } = {}
): Promise<Row[]> {
  const db = getAdminClient();
  const softColumn = options.includeDeleted ? undefined : SOFT_DELETE_COLUMN[table];
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = db.from(table).select(columns);
    if (softColumn) query = query.is(softColumn, null);
    const { data, error } = await query
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      console.error(`[baca] gagal membaca "${table}":`, describeError(error));
      throw new Error(`Gagal membaca "${table}".`);
    }
    const page = (data ?? []) as unknown as Row[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}
