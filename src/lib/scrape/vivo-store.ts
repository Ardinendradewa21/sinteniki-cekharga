/**
 * Harga vivo dan iQOO dari toko resminya, `shop.vivo.com/id` (24 Desember 2026).
 *
 * Sejak 22 Desember 2026 API daftar produk vivo.com dan iqoo.com mengosongkan
 * semua harga, dan harganya pindah ke toko. Halaman produk resmi tetap memuat
 * tautan ke halaman tokonya, jadi pasangan model dan toko diambil dari tautan
 * itu, bukan ditebak dari nama (nama di toko memuat teks promosi, dan sitemap
 * toko tidak memuat semua model).
 *
 * Halaman toko (Nuxt) menyimpan datanya sebagai pemanggilan fungsi:
 *   window.__NUXT__=(function(a,b){b[0]={skuId:1,ramName:a};return {...}}("8GB",Array(1)))
 * Isinya TIDAK dijalankan (kode dari situs lain tidak boleh berjalan di server
 * kami). `readNuxtState` hanya membaca literal dan penugasan sederhana; bentuk
 * lain ditolak sebagai perubahan format.
 *
 * Murni (tanpa jaringan) supaya bisa diuji; pengambilan ada di sources.ts.
 */

export const VIVO_STORE_HOST = "shop.vivo.com";

/** Nilai pengisi toko untuk warna yang tidak dijual (999999999), dan harga yang mustahil. */
const MIN_PRICE_IDR = 500_000;
const MAX_PRICE_IDR = 100_000_000;

/** Halaman toko yang ditautkan halaman produk resmi, atau null bila tidak ada tautan produk. */
export function vivoStoreUrlFrom(officialHtml: string): string | null {
  const ids = new Set(
    [...officialHtml.matchAll(/https:\/\/shop\.vivo\.com\/id\/product\/(\d{1,9})(?!\d)/g)].map((match) => match[1])
  );
  // Lebih dari satu produk berarti halamannya memuat tautan model lain juga.
  return ids.size === 1 ? `https://${VIVO_STORE_HOST}/id/product/${[...ids][0]}` : null;
}

/* ------------------------------------------------ pembaca data halaman */

export class StoreFormatError extends Error {}

type Scope = Map<string, unknown>;

class LiteralReader {
  private at = 0;
  private readonly source: string;
  private readonly scope: Scope;

  constructor(source: string, scope: Scope) {
    this.source = source;
    this.scope = scope;
  }

  private fail(expected: string): never {
    throw new StoreFormatError(`Data halaman toko tidak bisa dibaca: ${expected} diharapkan di posisi ${this.at}.`);
  }

  private match(pattern: RegExp): string | null {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.source);
    if (!found) return null;
    this.at = pattern.lastIndex;
    return found[0];
  }

  skip(token: string): boolean {
    this.match(/\s+/y);
    if (!this.source.startsWith(token, this.at)) return false;
    this.at += token.length;
    return true;
  }

  expect(token: string): void {
    if (!this.skip(token)) this.fail(`"${token}"`);
  }

  identifier(): string {
    this.match(/\s+/y);
    return this.match(/[A-Za-z_$][\w$]*/y) ?? this.fail("nama");
  }

  private text(): string {
    const raw = this.match(/"(?:[^"\\]|\\.)*"/y);
    if (raw === null) return this.fail("teks");
    try {
      return JSON.parse(raw) as string;
    } catch {
      return this.fail("teks yang sah");
    }
  }

  private key(): string {
    this.match(/\s+/y);
    return this.source[this.at] === '"' ? this.text() : (this.match(/\d+/y) ?? this.identifier());
  }

  list(close: string): unknown[] {
    const values: unknown[] = [];
    if (this.skip(close)) return values;
    do values.push(this.value());
    while (this.skip(","));
    this.expect(close);
    return values;
  }

  value(): unknown {
    this.match(/\s+/y);
    if (this.source[this.at] === '"') return this.text();
    const number = this.match(/-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y);
    if (number !== null) return Number(number);
    if (this.skip("[")) return this.list("]");
    if (this.skip("{")) {
      const object = Object.create(null) as Record<string, unknown>;
      if (this.skip("}")) return object;
      do {
        const key = this.key();
        this.expect(":");
        object[key] = this.value();
      } while (this.skip(","));
      this.expect("}");
      return object;
    }
    const name = this.identifier();
    if (name === "true") return true;
    if (name === "false") return false;
    if (name === "null") return null;
    if (name === "void") {
      this.expect("0");
      return undefined;
    }
    if (name === "Array") {
      this.expect("(");
      const size = this.value();
      this.expect(")");
      // Isinya menyusul lewat penugasan `a[0]=...`; ukurannya tidak dipesan.
      return typeof size === "number" ? [] : this.fail("ukuran larik");
    }
    if (!this.scope.has(name)) this.fail(`nilai "${name}"`);
    return this.scope.get(name);
  }

  /** `a[0]=nilai` atau `a.nama=nilai`. */
  assignment(name: string): void {
    const target = this.scope.get(name);
    if (typeof target !== "object" || target === null) this.fail(`objek "${name}"`);
    let key: string;
    if (this.skip("[")) {
      key = this.key();
      this.expect("]");
    } else {
      this.expect(".");
      key = this.identifier();
    }
    this.expect("=");
    const value = this.value();
    if (Array.isArray(target)) {
      if (!/^\d{1,4}$/.test(key)) this.fail("indeks larik");
      target[Number(key)] = value;
    } else {
      (target as Record<string, unknown>)[key] = value;
    }
  }
}

/** Data `window.__NUXT__` sebuah halaman, dibaca tanpa menjalankan skripnya. */
export function readNuxtState(html: string): unknown {
  const start = html.indexOf("window.__NUXT__=");
  const end = start < 0 ? -1 : html.indexOf("</script>", start);
  if (end < 0) throw new StoreFormatError("Halaman toko tidak memuat data produk.");
  const script = html.slice(start + "window.__NUXT__=".length, end).trim().replace(/;$/, "");

  const head = /^\(function\(([\w$,\s]*)\)\{/.exec(script);
  if (!head) return new LiteralReader(script, new Map()).value();
  const names = head[1].split(",").map((name) => name.trim()).filter(Boolean);

  // Argumen ditulis setelah badan fungsi: `...}}(arg,arg))`. Posisinya baru
  // pasti setelah badan dibaca, sedangkan badan memakai nilainya. Karena itu
  // setiap calon posisi dicoba dari belakang sampai jumlahnya pas.
  const scope: Scope = new Map();
  let bodyEnd = script.length;
  for (;;) {
    bodyEnd = script.lastIndexOf("}(", bodyEnd - 1);
    if (bodyEnd < 0) throw new StoreFormatError("Argumen data halaman toko tidak ditemukan.");
    try {
      const args = new LiteralReader(script.slice(bodyEnd + 2), new Map()).list(")");
      if (args.length !== names.length) continue;
      names.forEach((name, index) => scope.set(name, args[index]));
      break;
    } catch (error) {
      if (!(error instanceof StoreFormatError)) throw error;
    }
  }

  const body = new LiteralReader(script.slice(head[0].length, bodyEnd), scope);
  for (;;) {
    if (body.skip(";")) continue;
    const name = body.identifier();
    if (name === "return") return body.value();
    body.assignment(name);
  }
}

/* ------------------------------------------------------ harga per varian */

export type StorePrices = {
  prices: { ramGb: number; storageGb: number; priceIdr: number; isPromotion: boolean; inStock: boolean }[];
  issues: string[];
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function gigabytes(value: unknown): number | null {
  const found = typeof value === "string" ? /^\s*(\d{1,4})\s*(GB|TB)\s*$/i.exec(value) : null;
  if (!found) return null;
  return Number(found[1]) * (found[2].toUpperCase() === "TB" ? 1024 : 1);
}

function validPrice(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= MIN_PRICE_IDR && value <= MAX_PRICE_IDR ? value : null;
}

const REFURBISHED = /refurbish|rekondisi|\bbekas\b/i;

/**
 * Harga tiap varian memori dari halaman produk toko. Toko mencatat harga per
 * SKU (varian x warna); warna tidak membentuk varian di CekHarga, jadi diambil
 * yang tersedia dulu, lalu yang termurah. SKU yang tidak dipasarkan lagi
 * (`marketable` 0) membawa harga lama dan dilewati. Barang rekondisi ditolak
 * seluruhnya: harga di CekHarga hanya untuk barang baru (PRD §7).
 */
export function parseVivoStorePage(html: string, storeUrl: string): StorePrices {
  const spu = record(record(record(record(readNuxtState(html)).state).productDetail).spuInfo);
  const requested = /\/product\/(\d+)/.exec(storeUrl)?.[1];
  if (!Array.isArray(spu.skuList) || String(spu.spuId) !== requested) {
    throw new StoreFormatError("Daftar varian di halaman toko tidak ditemukan.");
  }
  const skus = spu.skuList.map(record);
  if ([spu.titleName, ...skus.map((sku) => sku.skuName)].some((name) => REFURBISHED.test(String(name ?? "")))) {
    return { prices: [], issues: ["Halaman toko berisi barang rekondisi; harganya tidak dipakai."] };
  }

  const variants = new Map<string, StorePrices["prices"][number]>();
  for (const sku of skus) {
    if (sku.marketable !== 1) continue;
    const ramGb = gigabytes(sku.ramName);
    const storageGb = gigabytes(sku.romName);
    const normal = validPrice(sku.salePrice);
    const promotion = validPrice(sku.proPrice);
    const priceIdr = normal !== null && promotion !== null ? Math.min(normal, promotion) : (normal ?? promotion);
    if (ramGb === null || storageGb === null || priceIdr === null) continue;

    const next = {
      ramGb,
      storageGb,
      priceIdr,
      isPromotion: normal !== null && priceIdr < normal,
      inStock: typeof sku.stock === "number" && sku.stock > 0,
    };
    const key = `${ramGb}+${storageGb}`;
    const known = variants.get(key);
    const better = !known || (next.inStock !== known.inStock ? next.inStock : next.priceIdr < known.priceIdr);
    if (better) variants.set(key, next);
  }
  return {
    prices: [...variants.values()],
    issues: variants.size === 0 ? ["Halaman toko tidak mencantumkan varian yang dijual."] : [],
  };
}
