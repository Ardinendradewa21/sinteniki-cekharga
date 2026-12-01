import { ACTIVITY_LABELS, type ACTIVITIES } from "@/lib/assistant/needs-options";

/**
 * Susunan kartu saat pengguna belum menyebut budget (VD-08, diperbaiki
 * 23 November 2026). Modul murni.
 *
 * Tanpa budget, mesin rekomendasi mengurutkan dari kecocokan saja, sehingga
 * "hp buat gaming" diawali ponsel lipat Rp44 juta (uji 17 November 2026).
 * Karena itu kartu depan disusun SATU PER KELAS HARGA dari yang terjangkau.
 *
 * Temuan PO 23 November 2026: kartu #1 dan #2 hampir selalu Redmi A7 Pro
 * 4/64 GB dan vivo T5, apa pun kebutuhannya. Kelas termurah hanya berisi HP
 * pemula, jadi juaranya HP 4/64 GB untuk kerja dan game. Aturan baru
 * (keputusan PO):
 *
 * 1. Kelayakan minimum per kegunaan (`ACTIVITY_FLOORS`), dicek dari data
 *    tercatat. Kelas harga yang tidak punya HP layak dilewati dan disebut di
 *    catatan hasil, bukan diisi HP yang kurang.
 * 2. Rentang harga wajar per kegunaan (`ACTIVITY_MAX_BAND`): media sosial dan
 *    orang tua sampai kelas ±Rp7 juta.
 * 3. Paling banyak `FRONT_LIMITS.cards` kartu dan `FRONT_LIMITS.perBrand` per
 *    merek, kecuali pengguna meminta merek tertentu saja.
 *
 * Di dalam tiap kelas, urutan mesin (kecocokan) tetap dipakai.
 */

type Activity = (typeof ACTIVITIES)[number];

/** Batas atas kelas harga, Rupiah. Kelas terakhir tanpa batas atas. */
export const PRICE_BAND_LIMITS = [2_500_000, 4_500_000, 7_000_000, 12_000_000] as const;

export function priceBand(priceIdr: number): number {
  const index = PRICE_BAND_LIMITS.findIndex((limit) => priceIdr <= limit);
  return index === -1 ? PRICE_BAND_LIMITS.length : index;
}

/**
 * Data tercatat yang dipakai menilai kelayakan. Chipset tak dikenal = null.
 * `extraLens`: ada lensa ultrawide atau telefoto (null = belum tercatat).
 */
export type CandidateProfile = {
  ramGb: number;
  storageGb: number;
  chipsetTier: number | null;
  extraLens: boolean | null;
};

/**
 * Kelayakan minimum per kegunaan. Data yang belum tercatat dianggap belum
 * layak (tidak diketahui bukan berarti cukup). `rule` ditulis tanpa angka
 * Rupiah karena catatan ikut dibaca penulis balasan dan validator harga.
 */
export const ACTIVITY_FLOORS: Partial<Record<Activity, { rule: string; check: (profile: CandidateProfile) => boolean }>> = {
  kerja: {
    rule: "RAM minimal 6 GB dan penyimpanan minimal 128 GB",
    check: (profile) => profile.ramGb >= 6 && profile.storageGb >= 128,
  },
  game: {
    // Tingkat 3 = kelas menengah ke atas, mis. Dimensity 7xxx dan Snapdragon 7.
    rule: "chipset kelas menengah ke atas",
    check: (profile) => (profile.chipsetTier ?? 0) >= 3,
  },
  foto: {
    rule: "penyimpanan minimal 128 GB",
    check: (profile) => profile.storageGb >= 128,
  },
};

/** Kelas harga tertinggi yang ditampilkan per kegunaan (indeks `PRICE_BAND_LIMITS`). */
export const ACTIVITY_MAX_BAND: Partial<Record<Activity, number>> = {
  "sosial-media": 2,
};

export const FRONT_LIMITS = { cards: 4, perBrand: 2 } as const;

export type Arranged<T> = {
  /** Kartu depan dulu, lalu sisa kandidat dengan urutan semula. */
  ordered: T[];
  /** Jumlah kartu depan; tampilan hanya menampilkan sebanyak ini. */
  frontCount: number;
  notes: string[];
  /** Merek yang punya kandidat layak, paling banyak pilihannya dulu (untuk chip). */
  brandOptions: string[];
  /**
   * Kelas harga (indeks `PRICE_BAND_LIMITS`) yang punya minimal satu kandidat
   * layak dan masih dalam rentang wajar, untuk chip budget. Chip "Budget
   * sekitar 2 juta" tidak ditawarkan bila kelas itu tidak punya HP layak.
   */
  eligibleBands: number[];
};

export function arrangeWithoutBudget<T>(
  candidates: readonly T[],
  {
    activities,
    priceOf,
    profileOf,
    brandOf,
    brandLimit = true,
    fill = false,
  }: {
    activities: readonly Activity[];
    priceOf: (candidate: T) => number | null;
    profileOf: (candidate: T) => CandidateProfile;
    brandOf: (candidate: T) => string;
    brandLimit?: boolean;
    /**
     * Isi slot kartu yang tersisa dengan kandidat layak berikutnya, mulai dari
     * kelas termurah. Dipakai bila ada batas bawah ("8 juta ke atas"): kelas di
     * atasnya tinggal sedikit, jadi satu per kelas hanya memberi 2 kartu, salah
     * satunya ponsel lipat Rp32 juta (terukur 2 Desember 2026).
     */
    fill?: boolean;
  }
): Arranged<T> {
  const floors = activities.flatMap((activity) => {
    const floor = ACTIVITY_FLOORS[activity];
    return floor ? [{ activity, ...floor }] : [];
  });
  const eligible = (candidate: T) => floors.every((floor) => floor.check(profileOf(candidate)));
  // Batas kelas hanya berlaku bila SEMUA kegunaan yang disebut punya batas:
  // "orang tua + foto" tetap boleh melihat kelas atas.
  const ceilings = activities.map((activity) => ACTIVITY_MAX_BAND[activity]);
  const maxBand =
    activities.length > 0 && ceilings.every((ceiling) => ceiling !== undefined)
      ? Math.max(...(ceilings as number[]))
      : PRICE_BAND_LIMITS.length;

  const byBand = new Map<number, T[]>();
  for (const candidate of candidates) {
    const price = priceOf(candidate);
    if (price === null) continue;
    const band = priceBand(price);
    byBand.set(band, [...(byBand.get(band) ?? []), candidate]);
  }

  const pick = (respectFloors: boolean) => {
    const front: T[] = [];
    const skipped: number[] = [];
    const perBrand = new Map<string, number>();
    const bandOf = new Map<T, number>();
    const brandFree = (candidate: T) =>
      !brandLimit || (perBrand.get(brandOf(candidate).toLowerCase()) ?? 0) < FRONT_LIMITS.perBrand;
    const take = (candidate: T, band: number) => {
      front.push(candidate);
      bandOf.set(candidate, band);
      const key = brandOf(candidate).toLowerCase();
      perBrand.set(key, (perBrand.get(key) ?? 0) + 1);
    };
    // Kandidat layak satu kelas: foto mendahulukan HP dengan lensa
    // ultrawide/telefoto tercatat; urutan mesin tetap dipakai di tiap kelompok.
    const layakIn = (band: number) => {
      const inBand = byBand.get(band) ?? [];
      const filtered = respectFloors ? inBand.filter(eligible) : inBand;
      return activities.includes("foto")
        ? [...filtered.filter((c) => profileOf(c).extraLens === true), ...filtered.filter((c) => profileOf(c).extraLens !== true)]
        : filtered;
    };
    for (let band = 0; band <= maxBand && front.length < FRONT_LIMITS.cards; band++) {
      if ((byBand.get(band) ?? []).length === 0) continue;
      const layak = layakIn(band);
      if (layak.length === 0) {
        skipped.push(band);
        continue;
      }
      const chosen = layak.find(brandFree);
      if (chosen) take(chosen, band);
    }
    if (fill) {
      for (let band = 0; band <= maxBand && front.length < FRONT_LIMITS.cards; band++) {
        for (const candidate of layakIn(band)) {
          if (front.length >= FRONT_LIMITS.cards) break;
          if (!front.includes(candidate) && brandFree(candidate)) take(candidate, band);
        }
      }
      // Setelah slot diisi, urut harga dari yang paling terjangkau.
      front.sort((a, b) => (priceOf(a) ?? 0) - (priceOf(b) ?? 0) || bandOf.get(a)! - bandOf.get(b)!);
    }
    return { front, skipped };
  };

  const notes: string[] = [];
  const needLabel = floors.map((floor) => `${ACTIVITY_LABELS[floor.activity].toLowerCase()} (${floor.rule})`).join(" serta ");
  let { front, skipped } = pick(true);
  if (front.length === 0 && floors.length > 0) {
    // Tidak ada yang layak sama sekali: tampilkan yang paling mendekati dan
    // katakan terus terang, daripada hasil kosong.
    ({ front } = pick(false));
    skipped = [];
    if (front.length > 0) {
      notes.push(`Belum ada HP di katalog yang memenuhi kebutuhan ${needLabel}, jadi yang tampil adalah yang paling mendekati.`);
    }
  }
  if (skipped.length > 0) {
    const where = skipped.length === 1 && skipped[0] === 0 ? "Di kelas harga paling terjangkau" : "Di sebagian kelas harga";
    notes.push(`${where} belum ada HP yang cukup untuk ${needLabel}, jadi kelas itu tidak ditampilkan.`);
  }
  if (maxBand < PRICE_BAND_LIMITS.length) {
    notes.push("Untuk kebutuhan ini kartu dibatasi sampai kelas menengah. Sebut budget bila ingin melihat yang lebih tinggi.");
  }

  const brandCounts = new Map<string, { name: string; count: number }>();
  const bands = new Set<number>();
  for (const candidate of candidates) {
    if (floors.length > 0 && !eligible(candidate)) continue;
    const price = priceOf(candidate);
    if (price !== null && priceBand(price) > maxBand) continue;
    if (price !== null) bands.add(priceBand(price));
    const name = brandOf(candidate);
    const entry = brandCounts.get(name.toLowerCase()) ?? { name, count: 0 };
    entry.count += 1;
    brandCounts.set(name.toLowerCase(), entry);
  }
  const brandOptions = [...brandCounts.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map((entry) => entry.name);

  return {
    ordered: [...front, ...candidates.filter((candidate) => !front.includes(candidate))],
    frontCount: front.length,
    notes,
    brandOptions,
    eligibleBands: [...bands].sort((a, b) => a - b),
  };
}
