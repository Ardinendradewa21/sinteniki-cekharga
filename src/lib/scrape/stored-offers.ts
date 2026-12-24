import type { ModelKey } from "@/lib/scrape/parsers";
import type { LineupItem } from "@/lib/scrape/types";

/** Bagian penawaran tersimpan yang dipakai untuk mengenali modelnya. */
export type StoredOffer = { url: string; modelName: string };

function pathOf(url: string | null): string | null {
  try {
    return url ? new URL(url).pathname.replace(/\/+$/, "").toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * ID model di daftar resmi yang penawarannya sudah tersimpan, lewat URL atau
 * nama dasar model (URL situs resmi bisa berganti). Label jaringan sengaja
 * diabaikan: kelebihan satu model hanya menambah dua permintaan, sedangkan
 * yang terlewat membuat harganya menua. Pencocokan harga ke varian tetap
 * diputuskan `planPriceRefresh`.
 */
export function modelsOfOffers(
  items: readonly LineupItem[],
  offers: readonly StoredOffer[],
  keyOf: (name: string) => ModelKey
): Set<string> {
  const paths = new Set(offers.map((offer) => pathOf(offer.url)));
  const names = new Set(offers.map((offer) => keyOf(offer.modelName).base));
  return new Set(
    items
      .filter((item) => item.officialUrl && (paths.has(pathOf(item.officialUrl)) || names.has(keyOf(item.officialName).base)))
      .map((item) => item.officialId)
  );
}
