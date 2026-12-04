import type { Metadata } from "next";
import Link from "next/link";

import { AdSlot } from "@/components/ads/ad-slot";
import { sharedBrand } from "@/lib/ads/selection";
import { ComparePicker } from "@/components/compare/compare-picker";
import { CompareSummary } from "@/components/compare/compare-summary";
import { ReviewDigestSection } from "@/components/compare/review-digest-section";
import { CompareTable } from "@/components/compare/compare-table";
import { DataErrorBoundary, DataUnavailable } from "@/components/data-error";
import { loadOrNull } from "@/lib/catalog/load";
import { DemoNotice } from "@/components/demo-marker";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { Container } from "@/components/layout/container";
import { Button } from "@/components/ui/button";
import { getComparison, isDemoData } from "@/lib/catalog/queries";
import { pairPath } from "@/lib/catalog/compare-pair-rules";
import { listComparePairs } from "@/lib/catalog/compare-pairs";
import { buildCompareHref, MIN_COMPARE_ITEMS } from "@/lib/catalog/compare-href";
import { CompareSelectionSync } from "@/components/compare/compare-selection-sync";
import { parseCompareSelections } from "@/lib/catalog/compare-params";

export const metadata: Metadata = {
  title: "Bandingkan",
  description:
    "Sandingkan 2-3 smartphone beserta variannya untuk melihat perbedaan, harga sebanding, dan komprominya.",
};

/**
 * Perbandingan (PRD FR-04).
 *
 * Halaman ini sengaja tidak pernah menyimpulkan. Tidak ada skor, tidak ada
 * peringkat, dan tidak ada penanda pemenang; yang ditampilkan hanya nilainya,
 * di mana nilainya berbeda, dan apa yang belum diketahui.
 *
 * Tanpa `<Suspense>` (VD-07): bagian yang dialirkan belakangan disisipkan oleh
 * skrip, jadi tanpa JavaScript halaman ini dulu hanya berisi 2 skeleton dan 0
 * kartu (temuan VD-05). Rutenya sudah dinamis (cookie tema di layout publik),
 * jadi tidak ada shell statis yang hilang.
 */

/** Pasangan pilihan admin (PB-28), sebagai contoh siap buka. Tanpa klaim "populer". */
async function PairExamples() {
  const pairs = (await loadOrNull(() => listComparePairs())) ?? [];
  if (pairs.length === 0) return null;
  return (
    <section aria-labelledby="contoh-perbandingan" className="mt-10">
      <h2 id="contoh-perbandingan" className="heading-section text-foreground">
        Contoh perbandingan
      </h2>
      <ul className="mt-4 flex flex-wrap gap-2">
        {pairs.map((pair) => (
          <li key={pair.id}>
            <Link
              href={pairPath(pair)}
              className="inline-flex min-h-11 items-center rounded-pill border border-border bg-card px-4 text-sm text-foreground hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring"
            >
              {pair.nameA} vs {pair.nameB}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function CompareView({
  searchParams,
}: Pick<PageProps<"/compare">, "searchParams">) {
  const selections = parseCompareSelections(await searchParams);
  const now = new Date();
  const result = await loadOrNull(() => getComparison(now, selections));
  if (!result) return <DataUnavailable area="Perbandingan" />;
  const isDemo = isDemoData();

  const hasEnough = result.items.length >= MIN_COMPARE_ITEMS;

  return (
    <>
      {isDemo && result.items.length > 0 ? (
        <DemoNotice className="mb-6">
          Produk, harga, dan ringkasan review di halaman ini berasal dari fixture
          demo. Merek dan modelnya fiktif karena dataset asli belum tersedia.
        </DemoNotice>
      ) : null}

      <CompareSelectionSync
        items={result.items.map((item) => ({
          slug: item.slug,
          name: item.name,
          image: item.image.isGenericIllustration ? null : item.image.src,
        }))}
        href={
          result.items.length > 0
            ? buildCompareHref(result.items.map((item) => ({ slug: item.slug, variantKey: item.variantKey })))
            : null
        }
      />
      <ComparePicker result={result} />

      {!hasEnough ? (
        <div role="status" className="mt-5 rounded-xl border border-border bg-muted/40 p-4 sm:p-5">
          <h2 className="heading-label text-foreground">
            {result.items.length === 0
              ? "Mulai dengan memilih produk pertama"
              : "Perlu satu kandidat lagi"}
          </h2>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
            {result.items.length === 0
              ? "Cari produk pada daftar di atas. Pilihan akan tersimpan di alamat halaman."
              : "Satu produk belum cukup untuk dibandingkan. Cari satu produk lagi di atas."}
          </p>
        </div>
      ) : null}

      {result.items.length > 0 ? (
        <section aria-labelledby="hasil-bandingkan" className="mt-10">
          <div className="mb-5">
            <p className="text-sm font-semibold text-brand-text">Langkah 2 dari 3</p>
            <h2 id="hasil-bandingkan" className="mt-1 heading-section text-foreground">
              {hasEnough ? "Lihat perbedaan" : "Produk yang dipilih"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {hasEnough
                ? "Nilai spesifikasi disandingkan tanpa skor atau penanda pemenang."
                : "Detail produk pertama muncul di sini; tambahkan satu lagi untuk melihat perbedaannya."}
            </p>
          </div>
          <CompareTable result={result} now={now} isDemo={isDemo} />
        </section>
      ) : null}

      {hasEnough ? (
        <section aria-labelledby="konteks-bandingkan" className="mt-10">
          <p className="text-sm font-semibold text-brand-text">Langkah 3 dari 3</p>
          <h2 id="konteks-bandingkan" className="mt-1 heading-section text-foreground">
            Baca konteksnya
          </h2>
          <p className="mt-1 mb-5 text-sm text-muted-foreground">
            Selisih harga dan catatan reviewer memberi konteks, bukan keputusan akhir.
          </p>
          <CompareSummary result={result} />
          <ReviewDigestSection result={result} />
        </section>
      ) : null}

      {result.items.length === 0 ? <PairExamples /> : null}

      {result.items.length > 0 ? (
        // T3: iklan bertarget merek ikut tayang bila semua produk satu merek.
        <AdSlot code="compare_bottom" brand={sharedBrand(result.items.map((item) => item.brand))} className="mt-12" />
      ) : null}
    </>
  );
}

export default function ComparePage(props: PageProps<"/compare">) {
  return (
    <Container className="py-8 md:py-12">
      <Breadcrumbs items={[{ label: "Beranda", href: "/" }, { label: "Bandingkan" }]} className="mb-4" />
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="heading-page text-foreground">
            Bandingkan produk
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Cari dua sampai tiga smartphone, lalu lihat spesifikasi dan harga secara berdampingan.
            Tidak ada skor atau penanda pemenang.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/products">Lihat katalog</Link>
        </Button>
      </header>

      <DataErrorBoundary area="Perbandingan">
        <CompareView searchParams={props.searchParams} />
      </DataErrorBoundary>
    </Container>
  );
}
