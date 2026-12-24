import "server-only";

import { getAdminClient } from "@/lib/backend/supabase";
import { selectWhereIn } from "@/lib/backend/paged-read";
import type { RefreshOffer } from "@/lib/import/price-refresh-rules";

/** Penawaran tersimpan yang tautannya mengarah ke host situs resmi merek itu. */
export async function officialOffers(host: string): Promise<RefreshOffer[]> {
  const offers: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await getAdminClient()
      .from("offers")
      .select("id, variant_id, url, warranty, seller_verified")
      .like("url", `https://${host}/%`)
      .is("deleted_at", null)
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(`Penawaran ${host} gagal dibaca.`);
    const page = (data ?? []) as Record<string, unknown>[];
    offers.push(...page);
    if (page.length < 1000) break;
  }
  if (offers.length === 0) return [];

  const variants = await selectWhereIn(
    "variants",
    "id, product_id, ram_gb, storage_gb",
    "id",
    offers.map((row) => String(row.variant_id))
  );
  const products = await selectWhereIn("products", "id, slug, brand, model", "id", variants.map((row) => String(row.product_id)));
  const productOf = new Map(products.map((row) => [String(row.id), row]));
  const variantOf = new Map(variants.map((row) => [String(row.id), row]));

  return offers.flatMap((row) => {
    const variant = variantOf.get(String(row.variant_id));
    const product = variant ? productOf.get(String(variant.product_id)) : undefined;
    if (!variant || !product) return [];
    return [
      {
        offerId: String(row.id),
        url: String(row.url),
        slug: String(product.slug),
        modelName: `${product.brand} ${product.model}`,
        ramGb: Number(variant.ram_gb),
        storageGb: Number(variant.storage_gb),
        warranty: (row.warranty as string | null) ?? null,
        sellerVerified: row.seller_verified === true,
      },
    ];
  });
}
