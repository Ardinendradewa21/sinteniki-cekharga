// Uji deterministik mesin rekomendasi asisten (PRD FR-06).
// Jalankan: pnpm test:assistant
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildNeedsHref, parseNeeds, type UserNeeds } from "@/lib/assistant/needs";
import { recommendFromCatalog } from "@/lib/assistant/recommend";
import { RESULT_LIMITS, toResultView } from "@/lib/assistant/results";
import { chipsetShortName, chipsetTier } from "@/lib/assistant/chipset-tiers";
import type { CatalogDataset, ProductSpecs } from "@/lib/catalog/schema";

const NOW = new Date("2026-10-02T05:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

const BASE_SPECS: ProductSpecs = {
  displayInches: 6.7,
  displayTechnology: "AMOLED",
  refreshRateHz: 120,
  chipset: "Chip Uji",
  batteryMah: 5000,
  chargingWatt: 45,
  mainCameraMp: 50,
  cameraLensCount: 3,
  cameraHasUltrawide: true,
  cameraHasTelephoto: false,
  cameraOpticalZoomX: null,
  weightGrams: 190,
  releaseYear: 2026,
  is5G: true,
  hasNfc: true,
  ipRating: "IP68",
  has35mmJack: false,
  osVersion: "Android 16",
  colorOptions: null,
};

type Spec = {
  brand: string;
  model: string;
  specs?: Partial<ProductSpecs>;
  region?: string | null;
  ramGb?: number;
  storageGb?: number;
  /** Harga dan umur pengamatan dalam jam; null = tanpa penawaran. */
  price: { idr: number; ageHours: number } | null;
};

function catalog(items: Spec[]): CatalogDataset {
  const provenance = { source: "Uji", url: null, retrievedAt: hoursAgo(1) };
  const data: CatalogDataset = {
    products: [],
    variants: [],
    assets: [],
    reviews: [],
    offers: [],
    priceObservations: [],
    priceChecks: [],
    stores: [],
    slugRedirects: [],
  };
  items.forEach((item, index) => {
    const id = `p${index}`;
    data.products.push({
      id,
      slug: `${item.brand}-${item.model}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      brand: item.brand,
      model: item.model,
      specs: { ...BASE_SPECS, ...item.specs },
      specsProvenance: provenance,
      status: "published",
    });
    data.variants.push({
      id: `${id}-v`,
      productId: id,
      ramGb: item.ramGb ?? 8,
      storageGb: item.storageGb ?? 256,
      region: item.region === undefined ? "Garansi resmi Indonesia" : item.region,
    });
    if (item.price) {
      data.offers.push({
        id: `${id}-o`,
        variantId: `${id}-v`,
        marketplace: "Uji",
        sellerName: "Toko Uji",
        url: "https://example.com/produk",
        condition: "new",
        warranty: null,
        listingStatus: "active",
        sellerVerified: false,
        storeId: null,
      });
      data.priceObservations.push({
        id: `${id}-obs`,
        offerId: `${id}-o`,
        priceIdr: item.price.idr,
        observedAt: hoursAgo(item.price.ageHours),
        origin: "manual",
      });
    }
  });
  return data;
}

function needs(overrides: Partial<UserNeeds> = {}): UserNeeds {
  const priority = overrides.priority ?? overrides.priorities?.[0] ?? null;
  return {
    priorities: priority ? [priority] : [],
    budgetIdr: null,
    budgetMinIdr: null,
    budgetIsHard: null,
    activities: [],
    requirements: [],
    requirementsAnswered: true,
    brands: [],
    brandsOnly: false,
    avoidBrands: [],
    ...overrides,
    priority,
  };
}

const names = (list: { name: string }[]) => list.map((entry) => entry.name);

const TRIO = catalog([
  { brand: "Alpha", model: "Segar", price: { idr: 2_800_000, ageHours: 2 } },
  { brand: "Beta", model: "Lama", specs: { hasNfc: false, is5G: null }, region: null, price: { idr: 2_500_000, ageHours: 5 * 24 } },
  { brand: "Gamma", model: "Usang", specs: { hasNfc: null }, price: { idr: 2_000_000, ageHours: 20 * 24 } },
]);

test("budget keras: harga segar memenuhi syarat, harga lama dipisah, harga usang dikecualikan", () => {
  const result = recommendFromCatalog(TRIO, NOW, needs({ budgetIdr: 3_000_000, budgetIsHard: true }));
  assert.deepEqual(names(result.matches), ["Alpha Segar"]);
  assert.deepEqual(names(result.staleMatches), ["Beta Lama"]);
  assert.deepEqual(names(result.exclusions), ["Gamma Usang"]);
  assert.match(result.exclusions[0].reason, /terlalu lama/);
});

test("budget keras: kelebihan harga masuk alternatif berlabel, bukan memenuhi syarat", () => {
  const result = recommendFromCatalog(TRIO, NOW, needs({ budgetIdr: 2_600_000, budgetIsHard: true }));
  assert.deepEqual(names(result.matches), []);
  assert.deepEqual(names(result.overBudget), ["Alpha Segar"]);
  assert.equal(result.overBudget[0].overBudgetByIdr, 200_000);
  assert.deepEqual(names(result.staleMatches), ["Beta Lama"]);
});

test("budget perkiraan: harga lama tetap tampil dengan kompromi yang jujur", () => {
  const result = recommendFromCatalog(TRIO, NOW, needs({ budgetIdr: 3_000_000, budgetIsHard: false }));
  assert.equal(result.matches.length, 3);
  const beta = result.matches.find((candidate) => candidate.brand === "Beta");
  assert.ok(beta?.tradeOffs.some((tradeOff) => /perlu dicek ulang/.test(tradeOff.text)));
});

test("budget perkiraan: harga di atas 14 hari tidak disebut masuk budget dan tidak di urutan depan", () => {
  const data = catalog([
    { brand: "Alpha", model: "Usang", price: { idr: 2_900_000, ageHours: 15 * 24 } },
    { brand: "Beta", model: "Lama", price: { idr: 2_900_000, ageHours: 13 * 24 } },
    { brand: "Gamma", model: "Segar", price: { idr: 2_900_000, ageHours: 2 } },
    { brand: "Delta", model: "Usang Lewat", price: { idr: 3_600_000, ageHours: 15 * 24 } },
    { brand: "Epsilon", model: "Usang Mahal", price: { idr: 9_000_000, ageHours: 15 * 24 } },
  ]);
  const result = recommendFromCatalog(data, NOW, needs({ budgetIdr: 3_000_000, budgetIsHard: false }));
  const of = (name: string) => result.matches.find((candidate) => candidate.name === name)!;
  const says = (name: string, pattern: RegExp) =>
    [...of(name).reasons, ...of(name).tradeOffs].some((entry) => pattern.test(entry.text));
  assert.ok(says("Gamma Segar", /, masuk budget/));
  assert.ok(says("Beta Lama", /, masuk budget/));
  for (const name of ["Alpha Usang", "Delta Usang Lewat"]) {
    assert.ok(!says(name, /, masuk budget|kisaran budget|Melewati budget/), name);
    assert.ok(says(name, /terlalu lama untuk memastikan masuk budgetmu/), name);
  }
  assert.deepEqual(names(result.matches).slice(0, 2), ["Gamma Segar", "Beta Lama"]);
  assert.deepEqual(names(result.overBudget), ["Epsilon Usang Mahal"]);
});

test("harga lama antarvarian: dipakai catatan terbaru, bukan yang termurah", () => {
  const data = catalog([{ brand: "Alpha", model: "Dua", price: { idr: 2_000_000, ageHours: 90 * 24 } }]);
  data.variants.push({ ...data.variants[0]!, id: "p0-v2", storageGb: 512 });
  data.offers.push({ ...data.offers[0]!, id: "p0-o2", variantId: "p0-v2" });
  data.priceObservations.push({ ...data.priceObservations[0]!, id: "p0-obs2", offerId: "p0-o2", priceIdr: 3_500_000, observedAt: hoursAgo(5 * 24) });
  const [candidate] = recommendFromCatalog(data, NOW, needs()).matches;
  assert.equal(candidate!.price.status === "stale" && candidate!.price.priceIdr, 3_500_000);
});

test("syarat spesifikasi: tidak terpenuhi dan belum tercatat sama-sama dikecualikan", () => {
  const result = recommendFromCatalog(TRIO, NOW, needs({ requirements: ["nfc"] }));
  assert.deepEqual(names(result.matches), ["Alpha Segar"]);
  const reasons = Object.fromEntries(result.exclusions.map((entry) => [entry.name, entry.reason]));
  assert.match(reasons["Beta Lama"], /Tidak memenuhi/);
  assert.match(reasons["Gamma Usang"], /belum tercatat/);
  assert.ok(result.matches[0].reasons.some((reason) => reason.text === "NFC tercatat ada"));
  assert.ok(result.appliedHardRules.includes("Harus ada NFC"));
});

test("syarat varian: garansi resmi menyaring varian tanpa region", () => {
  const result = recommendFromCatalog(TRIO, NOW, needs({ requirements: ["garansi-resmi"] }));
  assert.ok(!names(result.matches).includes("Beta Lama"));
  assert.ok(names(result.exclusions).includes("Beta Lama"));
});

test("tahan air dan pengisian cepat dibaca dari spesifikasi", () => {
  const data = catalog([
    { brand: "A", model: "IP68", price: { idr: 1, ageHours: 1 } },
    { brand: "B", model: "IP54", specs: { ipRating: "IP54" }, price: { idr: 1, ageHours: 1 } },
    { brand: "C", model: "Lambat", specs: { chargingWatt: 18 }, price: { idr: 1, ageHours: 1 } },
  ]);
  assert.deepEqual(names(recommendFromCatalog(data, NOW, needs({ requirements: ["tahan-air"] })).matches), ["A IP68", "C Lambat"]);
  assert.deepEqual(names(recommendFromCatalog(data, NOW, needs({ requirements: ["charging-cepat"] })).matches), ["A IP68", "B IP54"]);
});

test("merek: hindari, hanya, dan preferensi", () => {
  const avoid = recommendFromCatalog(TRIO, NOW, needs({ avoidBrands: ["alpha"] }));
  assert.ok(!names(avoid.matches).includes("Alpha Segar"));
  assert.ok(avoid.appliedHardRules.some((rule) => rule.startsWith("Bukan merek")));

  const only = recommendFromCatalog(TRIO, NOW, needs({ brands: ["BETA"], brandsOnly: true }));
  assert.deepEqual(names(only.matches), ["Beta Lama"]);

  const prefer = recommendFromCatalog(TRIO, NOW, needs({ brands: ["Gamma", "Zeta"] }));
  assert.equal(prefer.matches[0].brand, "Gamma", "merek yang disukai didahulukan");
  assert.equal(prefer.matches.length, 3, "preferensi tidak membuang merek lain");
  assert.deepEqual(prefer.notes, ["Merek Zeta belum ada di katalog CekHarga."]);
});

test("tampilan dibatasi dan sisanya diarahkan ke katalog dengan filter setara", () => {
  const many = catalog(
    Array.from({ length: 8 }, (_, index) => ({ brand: "Alpha", model: `M${index}`, price: { idr: 1_000_000 + index, ageHours: 1 } }))
  );
  const userNeeds = needs({ budgetIdr: 2_000_000, budgetIsHard: true, brands: ["Alpha"], brandsOnly: true });
  const view = toResultView(recommendFromCatalog(many, NOW, userNeeds), userNeeds);
  assert.equal(view.matches.length, RESULT_LIMITS.matches);
  assert.equal(view.totals.matches, 8);
  assert.equal(view.catalogHref, "/products?harga_max=2000000&merek=Alpha");
  assert.ok(view.shareHref.startsWith("/assistant?tanya=form&"));
});

test("budget sekitar: lebih dari +30% pindah ke alternatif berlabel, +15–30% turun dan dicatat", () => {
  const data = catalog([
    { brand: "Mahal", model: "Lipat", price: { idr: 32_500_000, ageHours: 2 } },
    { brand: "Pas", model: "Satu", price: { idr: 2_900_000, ageHours: 2 } },
    { brand: "Lebih", model: "Dikit", price: { idr: 3_600_000, ageHours: 2 } },
  ]);
  const result = recommendFromCatalog(data, NOW, needs({ budgetIdr: 3_000_000, budgetIsHard: false }));
  assert.deepEqual(names(result.matches), ["Pas Satu", "Lebih Dikit"]);
  assert.deepEqual(names(result.overBudget), ["Mahal Lipat"]);
  assert.ok(result.matches[1].tradeOffs.some((tradeOff) => /Melewati budget .*\(20%\)/.test(tradeOff.text)));
  assert.ok(result.matches[0].reasons.some((reason) => /masuk budget/.test(reason.text)));
});

test("kegunaan ikut menentukan urutan: game mendahulukan chipset kelas lebih tinggi", () => {
  const data = catalog([
    { brand: "Entry", model: "G81", specs: { chipset: "Mediatek Helio G81 Ultra (12 nm)" }, price: { idr: 2_500_000, ageHours: 2 } },
    { brand: "Mid", model: "7s", specs: { chipset: "Qualcomm SM7635 Snapdragon 7s Gen 3 (4 nm)" }, price: { idr: 2_900_000, ageHours: 2 } },
  ]);
  const result = recommendFromCatalog(data, NOW, needs({ budgetIdr: 3_000_000, budgetIsHard: false, activities: ["game"] }));
  assert.deepEqual(names(result.matches), ["Mid 7s", "Entry G81"]);
  assert.ok(result.matches[0].reasons.some((reason) => /perkiraan kelas menengah/.test(reason.text)));
});

test("keragaman: satu seri dan paling banyak dua merek yang sama di tiga teratas", () => {
  const data = catalog([
    { brand: "Xiaomi", model: "Redmi Note 17 Pro Max", price: { idr: 1_000_000, ageHours: 2 } },
    { brand: "Xiaomi", model: "Redmi Note 17 Pro", price: { idr: 1_100_000, ageHours: 2 } },
    { brand: "Xiaomi", model: "Redmi 17", price: { idr: 1_200_000, ageHours: 2 } },
    { brand: "Xiaomi", model: "Poco X8", price: { idr: 1_300_000, ageHours: 2 } },
    { brand: "Samsung", model: "Galaxy A17", price: { idr: 1_400_000, ageHours: 2 } },
  ]);
  const top = names(recommendFromCatalog(data, NOW, needs({ priority: "harga" })).matches).slice(0, 3);
  assert.deepEqual(top, ["Xiaomi Redmi Note 17 Pro Max", "Xiaomi Redmi 17", "Samsung Galaxy A17"]);
});

test("kelas chipset: aturan seri dan chipset ganda per wilayah", () => {
  assert.equal(chipsetTier("Qualcomm SM8850-AC Snapdragon 8 Elite Gen 5 (3 nm)"), 5);
  assert.equal(chipsetTier("Mediatek Dimensity 8400 Ultra (4 nm)"), 4);
  assert.equal(chipsetTier("Mediatek Dimensity 7300 Energy (4 nm)"), 3);
  assert.equal(chipsetTier("Mediatek Dimensity 6300 (6 nm)"), 2);
  assert.equal(chipsetTier("Unisoc Tiger T612 (12 nm)"), 1);
  assert.equal(chipsetTier("Qualcomm SM8850-1-AD Snapdragon 8 Elite Gen 5 (3 nm) - US/CA/CN Exynos 2600 (2 nm) - ROW"), 5);
  assert.equal(chipsetTier("Chip Uji"), null);
  assert.equal(chipsetShortName("Qualcomm SM7635-AC Snapdragon 7s Gen 4 (4 nm)"), "Snapdragon 7s Gen 4");
});

test("tautan kebutuhan bolak-balik tanpa kehilangan data", () => {
  const original = needs({
    budgetIdr: 3_500_000,
    budgetIsHard: true,
    activities: ["game", "foto"],
    requirements: ["nfc", "5g"],
    priority: "ringan",
    brands: ["Samsung", "Nothing Phone"],
    brandsOnly: true,
    avoidBrands: ["Infinix"],
  });
  const href = buildNeedsHref(original);
  const params = new URLSearchParams(href.split("?")[1]);
  const raw: Record<string, string[]> = {};
  for (const [key, value] of params) (raw[key] ??= []).push(value);
  assert.deepEqual(parseNeeds(raw), original);
});

test("URL rusak tidak menggagalkan halaman", () => {
  const parsed = parseNeeds({ budget: "abc", wajib: ["nfc", "palsu"], prioritas: "x", merek: ["  ", "A".repeat(80)] });
  assert.equal(parsed.budgetIdr, null);
  assert.deepEqual(parsed.requirements, ["nfc"], "nilai tak dikenal dibuang, bukan diganti");
  assert.equal(parsed.priority, null);
  assert.equal(parsed.brands[0].length, 30);
});

// Kuota harian AI (PB-21): IP tidak pernah tersimpan mentah, dan pesan
// penolakan selalu menunjuk jalur form yang tidak memanggil model.
import { quotaMessage, quotaSubject } from "@/lib/assistant/ai/quota";
import { AI_LIMITS } from "@/lib/assistant/ai/client";

test("kuota AI: subjek adalah HMAC IP yang stabil, bukan IP mentah", () => {
  const a = quotaSubject("203.0.113.7", "rahasia-1");
  assert.equal(a, quotaSubject("203.0.113.7", "rahasia-1"));
  assert.notEqual(a, quotaSubject("203.0.113.8", "rahasia-1"));
  assert.notEqual(a, quotaSubject("203.0.113.7", "rahasia-2"));
  assert.ok(!a.includes("203"), "subjek tidak boleh memuat IP");
  assert.match(a, /^[0-9a-f]{40}$/);
});

test("kuota AI: penolakan menyarankan form, dan batas retry tetap terbatas", () => {
  for (const reason of ["client", "global", "unavailable"] as const) {
    assert.match(quotaMessage(reason), /form/);
  }
  assert.ok(AI_LIMITS.maxRetries >= 1 && AI_LIMITS.maxRetries <= 2);
  assert.ok(AI_LIMITS.dailyPerClient < AI_LIMITS.dailyGlobal);
});

import { guardPriceFocus, mergeHints, readBudget, readHints } from "@/lib/assistant/hints";
import {
  cheaperBudget,
  cheaperRequest,
  COMPARE_CHIP,
  decideTurn,
  nextFocus,
  refinementSuggestions,
} from "@/lib/assistant/dialog-policy";
import { findProductMentions } from "@/lib/assistant/product-mentions";
import { EMPTY_COLLECTED, type Collected } from "@/lib/assistant/ai/chat-state";

test("kamus sinonim: bahasa sehari-hari menjadi kebutuhan, penyangkalan diabaikan", () => {
  const ojol = readHints("buat ojol, budget 2jtan");
  assert.deepEqual(ojol.activities.sort(), ["baterai", "sosial-media"]);
  assert.deepEqual(ojol.priorities, ["baterai"]);
  assert.equal(ojol.budgetIdr, 2_000_000);
  assert.equal(ojol.budgetIsHard, false);

  const genshin = readHints("gue mau main genshin rata kanan, maksimal 8 juta");
  assert.ok(genshin.activities.includes("game"));
  assert.deepEqual(genshin.priorities, ["performa"]);
  assert.equal(genshin.budgetIdr, 8_000_000);
  assert.equal(genshin.budgetIsHard, true);

  assert.deepEqual(readHints("ga main game, cuma wa").activities, ["sosial-media"]);
  assert.deepEqual(readHints("ada nfc lebih bagus").requirements, [], "tanpa kata keharusan bukan syarat wajib");
  assert.deepEqual(readHints("pokoknya harus ada NFC").requirements, ["nfc"]);
  assert.deepEqual(readHints("tanpa nfc juga gpp").requirements, []);
});

test("kamus sinonim: bentuk budget", () => {
  assert.equal(readBudget("1,5 jt")?.maxIdr, 1_500_000);
  assert.equal(readBudget("Rp3.500.000")?.maxIdr, 3_500_000);
  assert.equal(readBudget("dua setengah juta")?.maxIdr, 2_500_000);
  assert.deepEqual(readBudget("2-3 juta"), { minIdr: 2_000_000, maxIdr: 3_000_000, kind: "range", isHard: false });
  assert.equal(readBudget("800rb")?.maxIdr, 800_000);
  assert.equal(readBudget("main game 120 fps"), null);
});

test("budget minimal (temuan PO 2 Desember 2026): batas bawah tidak terbaca sebagai batas atas", () => {
  const min = (text: string) => readBudget(text);
  for (const text of [
    "Carikan HP dengan budget minimal 5 juta ke atas",
    "Yang harganya mulai Rp5 juta apa saja?",
    "hp di atas 5 juta",
    "budget 5 juta ke atas",
    "lebih dari 5jt",
  ]) {
    assert.deepEqual(min(text), { minIdr: 5_000_000, maxIdr: null, kind: "min", isHard: null }, text);
  }
  assert.deepEqual(min("Cari HP buat main game, budget 8 juta ke atas")?.minIdr, 8_000_000);
  assert.deepEqual(min("minimal 5 juta, maksimal 7 juta"), { minIdr: 5_000_000, maxIdr: 7_000_000, kind: "range", isHard: true });
  assert.deepEqual(min("antara 5 dan 7 juta"), { minIdr: 5_000_000, maxIdr: 7_000_000, kind: "range", isHard: false });
  assert.deepEqual(min("3 juta ke bawah")?.kind, "max");
  assert.deepEqual(min("minimal ada NFC, budget 3 juta")?.kind, "around", "\"minimal ada\" bukan batas harga");

  // Model salah tangkap "mulai Rp5 juta" sebagai maksimal + prioritas harga.
  const model: Collected = { ...EMPTY_COLLECTED, budgetIdr: 5_000_000, budgetIsHard: true, priorities: ["harga"] };
  const hints = readHints("Yang harganya mulai Rp5 juta apa saja?");
  const merged = guardPriceFocus([], mergeHints(model, hints), hints);
  assert.equal(merged.budgetMinIdr, 5_000_000);
  assert.equal(merged.budgetIdr, null, "angka yang sama tidak menjadi batas atas");
  assert.deepEqual(merged.priorities, [], "prioritas harga karangan dibuang");
  // Batas atas lama yang memang di atas batas bawah tetap dipakai.
  const keep = mergeHints({ ...EMPTY_COLLECTED, budgetIdr: 10_000_000 }, readHints("minimal 5 juta"));
  assert.deepEqual([keep.budgetMinIdr, keep.budgetIdr], [5_000_000, 10_000_000]);
});

test("budget di pesan dibaca kode, kamus lain hanya menambah", () => {
  const model: Collected = { ...EMPTY_COLLECTED, budgetIdr: 4_000_000, priorities: ["kamera"] };
  const merged = mergeHints(model, readHints("budget 3jt, baterai awet"));
  assert.equal(merged.budgetIdr, 3_000_000, "angka budget yang tertulis menang atas tebakan model");
  assert.deepEqual(merged.priorities, ["kamera", "baterai"]);
  const noBudget = mergeHints(model, readHints("baterai awet"));
  assert.equal(noBudget.budgetIdr, 4_000_000, "tanpa angka di pesan, nilai model dipakai");
});

test("chip lanjutan dibuat dan dibaca kode: lebih murah, perbandingan", () => {
  assert.ok(cheaperRequest("Yang lebih murah"));
  assert.ok(!cheaperRequest("yang lebih murah dari samsung a56 apa"));
  assert.deepEqual(cheaperBudget({ ...EMPTY_COLLECTED, budgetIdr: 5_000_000, budgetIsHard: false }), {
    budgetIdr: 4_000_000,
    budgetMinIdr: null,
    budgetIsHard: false,
  });
  assert.deepEqual(cheaperBudget({ ...EMPTY_COLLECTED, budgetMinIdr: 8_000_000 }), {
    budgetIdr: 8_000_000,
    budgetMinIdr: null,
    budgetIsHard: false,
  });
  const chips = refinementSuggestions({ ...EMPTY_COLLECTED, budgetMinIdr: 5_000_000 }, ["Xiaomi", "vivo"], [2, 3, 4], 3);
  assert.equal(chips[0], COMPARE_CHIP);
  assert.ok(!chips.some((chip) => /2 juta|3,5 juta/.test(chip)), "chip budget di bawah batas bawah tidak ditawarkan");
  assert.ok(refinementSuggestions(EMPTY_COLLECTED, [], undefined, 1)[0] !== COMPARE_CHIP, "satu kartu tidak bisa dibandingkan");
});

test("kebijakan dialog VD-08: tampilkan dulu, budget tidak wajib, pertanyaan produk dan umum tidak dibelokkan ke budget", () => {
  const empty = EMPTY_COLLECTED;
  const gaming: Collected = { ...empty, activities: ["game"] };
  const base = { mentions: 0, namedProducts: 0, hasResult: false, userTurns: 1, modelEnough: false };

  assert.equal(nextFocus(empty, false), "terbuka");
  assert.equal(nextFocus(gaming, true), "penyempurnaan");

  // "hp buat gaming yang bagus apa ya": langsung cari, tanpa menanyakan budget.
  assert.equal(decideTurn({ ...base, intent: "cari", collected: gaming }), "search");
  // "bantu cari hp dong": belum ada sinyal, tanya sekali; pesan kedua tetap kosong -> tampilkan.
  assert.equal(decideTurn({ ...base, intent: "cari", collected: empty }), "ask");
  assert.equal(decideTurn({ ...base, intent: "cari", collected: empty, userTurns: 2 }), "search");
  // "redmi note 17 sama a6 pro mending mana": perbandingan dari data katalog.
  assert.equal(decideTurn({ ...base, intent: "bandingkan", collected: empty, mentions: 2, namedProducts: 2 }), "product");
  assert.equal(decideTurn({ ...base, intent: "umum", collected: empty, mentions: 2, namedProducts: 2 }), "product");
  assert.equal(decideTurn({ ...base, intent: "produk", collected: empty, mentions: 1, namedProducts: 1 }), "product");
  // Produk yang tidak ada di katalog dinyatakan terus terang.
  assert.equal(decideTurn({ ...base, intent: "produk", collected: empty, namedProducts: 1 }), "missing-product");
  // "amoled sama ips bedanya apa": dijawab, bukan mencari, bahkan setelah hasil tampil.
  assert.equal(decideTurn({ ...base, intent: "umum", collected: empty }), "general");
  assert.equal(decideTurn({ ...base, intent: "umum", collected: gaming, hasResult: true }), "general");
  assert.equal(decideTurn({ ...base, intent: "lainnya", collected: empty }), "chat");
  // Setelah hasil, pesan cari menyempurnakan.
  assert.equal(decideTurn({ ...base, intent: "cari", collected: empty, hasResult: true }), "search");
  // "yang mirip redmi note 17 tapi lebih murah": dicarikan, bukan dijawab sebagai satu produk.
  assert.equal(decideTurn({ ...base, intent: "cari", collected: empty, mentions: 1, namedProducts: 1 }), "search");

  // Tanpa budget, budget ditawarkan sebagai pilihan cepat.
  const chips = refinementSuggestions(gaming);
  assert.ok(chips.some((chip) => chip.startsWith("Budget sekitar")));
});

test("nama produk di pesan dikenali dari katalog, bukan ditebak model", () => {
  const catalog = [
    { slug: "xiaomi-redmi-note-17", brand: "Xiaomi", model: "Redmi Note 17" },
    { slug: "xiaomi-redmi-note-17-pro", brand: "Xiaomi", model: "Redmi Note 17 Pro" },
    { slug: "xiaomi-redmi-17", brand: "Xiaomi", model: "Redmi 17" },
    { slug: "oppo-a6-pro", brand: "OPPO", model: "A6 Pro" },
    { slug: "oppo-a6", brand: "OPPO", model: "A6" },
    { slug: "apple-iphone-17", brand: "Apple", model: "iPhone 17" },
    { slug: "xiaomi-15t", brand: "Xiaomi", model: "15T" },
    { slug: "samsung-galaxy-a57", brand: "Samsung", model: "Galaxy A57" },
  ];
  const find = (text: string) => findProductMentions(text, catalog);
  assert.deepEqual(find("redmi note 17 sama oppo a6 pro mending mana buat foto?"), ["xiaomi-redmi-note-17", "oppo-a6-pro"]);
  assert.deepEqual(find("Redmi Note 17 Pro vs A6"), ["xiaomi-redmi-note-17-pro"], "A6 tanpa merek terlalu pendek");
  assert.deepEqual(find("oppo a6 atau redmi 17?"), ["oppo-a6", "xiaomi-redmi-17"]);
  assert.deepEqual(find("harga iphone 17 berapa"), ["apple-iphone-17"]);
  assert.deepEqual(find("xiaomi 15t bagus ga"), ["xiaomi-15t"]);
  assert.deepEqual(find("budget 15 juta ada yang 17 gb?"), [], "angka biasa tidak dianggap model");
  assert.deepEqual(find("galaxy a57 5g"), ["samsung-galaxy-a57"]);
  assert.deepEqual(find("samsung a57 bagus buat foto malam ga?"), ["samsung-galaxy-a57"], "nama seri Galaxy boleh dilewati");
  assert.deepEqual(find("xiaomi 17 bagus ga"), [], "Xiaomi punya beberapa seri, jadi tidak ditebak");
  assert.deepEqual(find("bantu cari hp buat ibu"), []);
});

test("kebijakan dialog: pilihan penyempurnaan tidak menawarkan yang sudah dipakai", () => {
  const chips = refinementSuggestions({ ...EMPTY_COLLECTED, budgetIdr: 3_000_000, requirements: ["nfc"] });
  assert.ok(chips.includes("Yang lebih murah"));
  assert.ok(chips.some((chip) => chip.startsWith("Maksimal Rp3.000.000")));
  assert.ok(!chips.includes("Harus ada NFC"));
  assert.ok(chips.length <= 4);
});

test("prioritas berperingkat bolak-balik lewat URL, jalur formulir mengganti satu prioritas", () => {
  const parsed = parseNeeds({ prioritas: ["kamera", "baterai", "kamera", "palsu"] });
  assert.deepEqual(parsed.priorities, ["kamera", "baterai"]);
  assert.equal(parsed.priority, "kamera");
  assert.match(buildNeedsHref(parsed), /prioritas=kamera&prioritas=baterai/);
  assert.match(buildNeedsHref(parsed, { priority: "layar" }), /prioritas=layar(?!&prioritas)/);
});

import { tidyReply } from "@/lib/assistant/ai/chat";

test("balasan: pembuka templat dibuang, sisa kalimat utuh", () => {
  assert.equal(tidyReply("Oke, siap. Wajib ada NFC buat e-money ya."), "Wajib ada NFC buat e-money ya.");
  assert.equal(tidyReply("Sip, buat main ML sambil TikTok masih realistis."), "Buat main ML sambil TikTok masih realistis.");
  assert.equal(tidyReply("Oke deh"), "Oke deh", "balasan yang hanya pembuka tidak dikosongkan");
  assert.equal(tidyReply("Okelah kalau begitu"), "Okelah kalau begitu");
  // Istilah sistem yang lolos dari model diganti padanan sehari-hari (set emas 18 Nov 2026).
  assert.equal(
    tidyReply("Aku carikan HP sekitar 3 juta; NFC jadi nilai tambah, bukan syarat wajib."),
    "Aku carikan HP sekitar 3 juta; NFC jadi nilai tambah, bukan keharusan."
  );
  assert.equal(tidyReply("Budget itu batas keras ya."), "Budget itu batas pasti ya.");
});

import { checkReply, readAmounts } from "@/lib/assistant/reply-validator";
import { cardQuestion, compareRequest } from "@/lib/assistant/dialog-policy";
import { numberCandidates } from "@/lib/assistant/result-numbering";

test("validator: produk dan harga hanya dari hasil, tanpa superlatif", () => {
  const base = {
    allowedNames: ["Xiaomi Redmi 17", "Redmi 17", "Samsung Galaxy A17", "Galaxy A17"],
    catalogNames: ["Xiaomi Redmi 17", "Redmi 17", "Samsung Galaxy A17", "Galaxy A17", "Xiaomi Redmi Note 17 Pro", "Redmi Note 17 Pro"],
    allowedAmounts: [2_899_000, 3_000_000],
  };
  assert.deepEqual(
    checkReply({ ...base, reply: "#1 Redmi 17 harga terakhir tercatat Rp2.899.000, masih di bawah 3 juta. Baterainya 7.500 mAh." }),
    { ok: true }
  );
  const invented = checkReply({ ...base, reply: "Coba juga Redmi Note 17 Pro, cuma 4,5 juta." });
  assert.equal(invented.ok, false);
  if (!invented.ok) {
    assert.ok(invented.problems.some((problem) => problem.includes("redmi note 17 pro")));
    assert.ok(invented.problems.some((problem) => problem.includes("4500000")));
  }
  assert.equal(checkReply({ ...base, reply: "Galaxy A17 pilihan terbaik di kelasnya." }).ok, false);
  assert.equal(checkReply({ ...base, reply: "Harganya sekitar 2,9 juta." }).ok, true, "pembulatan juta masih diterima");
});

test("validator: angka bertitik tanpa Rp bukan harga", () => {
  assert.deepEqual(readAmounts("baterai 5.000 mAh dan layar 120 Hz"), []);
  assert.deepEqual(readAmounts("Rp1.849.000 atau 2 juta"), [1_849_000, 2_000_000]);
});

test("validator: jumlah pilihan mengikuti hasil, bukan hitungan model (produksi 22 Des 2026)", () => {
  const base = { allowedNames: ["Redmi 17"], catalogNames: ["Redmi 17"], allowedAmounts: [], counts: { shown: 5, totals: [8, 1, 42, 30] } };
  const wrong = checkReply({ ...base, reply: "Ada 6 pilihan yang tercatat masuk budget." });
  assert.deepEqual(wrong, { ok: false, problems: ["jumlah kandidat keliru: 6, yang memenuhi syarat 8"] });
  assert.equal(checkReply({ ...base, reply: "Untuk foto, ada enam kandidat." }).ok, false);
  for (const reply of [
    "Ada 8 pilihan yang masuk budget.",
    "Ada delapan pilihan.",
    "Ada 5 pilihan di bawah.",
    "Ada 2 pilihan yang menonjol.",
    "Ada 42 HP di luar budget.",
    "Redmi 17 pilihan yang pas kalau baterai lebih utama.",
  ]) {
    assert.deepEqual(checkReply({ ...base, reply }), { ok: true }, reply);
  }
});

test("permintaan bandingkan dibaca kode", () => {
  assert.deepEqual(compareRequest("bandingkan 1 dan 3 dong", 5), [1, 3]);
  assert.deepEqual(compareRequest("#2 vs #4", 5), [2, 4]);
  assert.deepEqual(compareRequest("bedanya nomor 1 sama 2 apa?", 5), [1, 2]);
  assert.equal(compareRequest("bandingkan 1 dan 9", 5), null, "nomor di luar hasil diabaikan");
  assert.equal(compareRequest("yang nomor 2 kenapa?", 5), null);
});

test("pertanyaan tentang kartu yang tampil dibaca kode, bukan diserahkan ke model", () => {
  assert.deepEqual(cardQuestion("yang nomor 2 ada NFC nggak?", 5), { kind: "produk", numbers: [2] });
  assert.deepEqual(cardQuestion("#3 tahan air ga", 5), { kind: "produk", numbers: [3] });
  assert.deepEqual(cardQuestion("bedanya nomor 1 sama 3 apa?", 5), { kind: "produk", numbers: [1, 3] });
  assert.deepEqual(cardQuestion("Bandingkan #1 dan #2", 5), { kind: "produk", numbers: [1, 2] });
  assert.deepEqual(cardQuestion("kenapa nomor 1 di atas nomor 2?", 5), { kind: "urutan" });
  assert.deepEqual(cardQuestion("kalau harus pilih satu, kamu saranin yang mana dan kenapa?", 5), { kind: "urutan" });
  // Bukan pertanyaan tentang kartu: alur biasa.
  assert.equal(cardQuestion("cari yang mirip nomor 2 tapi lebih murah", 5), null);
  assert.equal(cardQuestion("naikin ke 5 juta", 5), null);
  assert.equal(cardQuestion("yang baterainya besar", 5), null);
  assert.equal(cardQuestion("nomor 9 gimana?", 5), null, "nomor di luar kartu diabaikan");
  assert.equal(cardQuestion("nomor 2 ada NFC?", 0), null, "belum ada kartu");
});

test("nomor kandidat berurutan lintas grup", () => {
  const data = catalog([
    { brand: "A", model: "Segar", price: { idr: 2_000_000, ageHours: 2 } },
    { brand: "B", model: "Mahal", price: { idr: 9_000_000, ageHours: 2 } },
  ]);
  const userNeeds = needs({ budgetIdr: 3_000_000, budgetIsHard: true });
  const numbered = numberCandidates(toResultView(recommendFromCatalog(data, NOW, userNeeds), userNeeds));
  assert.deepEqual(
    numbered.map((entry) => [entry.number, entry.group, entry.candidate.name]),
    [
      [1, "cocok", "A Segar"],
      [2, "luar-budget", "B Mahal"],
    ]
  );
});

import { catalogStats } from "@/lib/catalog/stats";

test("statistik katalog (PB-30): harga segar dihitung per produk, tanpa angka pengguna", () => {
  const data = catalog([
    { brand: "Alpha", model: "Segar", price: { idr: 2_000_000, ageHours: 2 } },
    { brand: "Alpha", model: "Lama", price: { idr: 2_500_000, ageHours: 5 * 24 } },
    { brand: "Beta", model: "Tanpa", price: null },
  ]);
  const stats = catalogStats(data, NOW);
  assert.deepEqual(
    { products: stats.products, brands: stats.brands, activeOffers: stats.activeOffers, stores: stats.stores, freshProducts: stats.freshProducts },
    { products: 3, brands: 2, activeOffers: 2, stores: 1, freshProducts: 1 }
  );
  assert.equal(stats.latestCheckAt, hoursAgo(2));
});

import { arrangeWithoutBudget, priceBand, type CandidateProfile } from "@/lib/assistant/price-bands";
import { brandChipRequest, brandChipText } from "@/lib/assistant/dialog-policy";

type Card = { name: string; brand: string; price: number | null; profile: CandidateProfile };
const card = (
  name: string,
  brand: string,
  price: number | null,
  ramGb: number,
  storageGb: number,
  chipsetTier: number | null,
  extraLens: boolean | null = null
): Card => ({ name, brand, price, profile: { ramGb, storageGb, chipsetTier, extraLens } });
// Urutan skor mesin (kecocokan), meniru katalog produksi 23 November 2026.
const BY_SCORE: Card[] = [
  card("Z Fold8 Ultra", "Samsung", 32_499_000, 12, 256, 5),
  card("Redmi A7 Pro", "Xiaomi", 2_099_000, 4, 64, 2),
  card("Poco C81 Pro", "Xiaomi", 1_849_000, 4, 64, 1),
  card("vivo T5", "vivo", 4_399_000, 6, 128, 3),
  card("OPPO A6x", "OPPO", 2_899_000, 4, 128, 2),
  card("Poco X8 Pro", "Xiaomi", 6_799_000, 8, 256, 4),
  card("Poco X8 Pro Max", "Xiaomi", 8_499_000, 12, 256, 5),
  card("iQOO 15R", "iQOO", 9_999_000, 8, 256, 5),
  card("Reno15 Pro Max", "OPPO", 13_199_000, 12, 512, 5),
  card("Tanpa harga", "Apple", null, 8, 256, 5),
];
const arrange = (activities: Parameters<typeof arrangeWithoutBudget>[1]["activities"], list = BY_SCORE, brandLimit = true) =>
  arrangeWithoutBudget(list, {
    activities,
    priceOf: (c) => c.price,
    profileOf: (c) => c.profile,
    brandOf: (c) => c.brand,
    brandLimit,
  });
const front = (result: ReturnType<typeof arrange>) => result.ordered.slice(0, result.frontCount).map((c) => c.name);

test("tanpa budget: kelas harga termurah dulu, maksimal 4 kartu", () => {
  assert.equal(priceBand(1_849_000), 0);
  assert.equal(priceBand(4_500_000), 1);
  assert.equal(priceBand(44_499_000), 4);
  const result = arrange(["baterai"]);
  assert.deepEqual(front(result), ["Redmi A7 Pro", "vivo T5", "Poco X8 Pro", "iQOO 15R"]);
  assert.equal(result.ordered.length, BY_SCORE.length, "kandidat lain tidak dibuang");
  assert.deepEqual(result.notes, []);
});

test("tanpa budget: kerja dan game melewati kelas yang tidak layak, dengan catatan", () => {
  const kerja = arrange(["kerja"]);
  assert.ok(!front(kerja).includes("Redmi A7 Pro"), "HP 4/64 GB tidak tampil untuk kerja");
  assert.equal(front(kerja)[0], "vivo T5");
  assert.match(kerja.notes[0]!, /kelas harga paling terjangkau.*RAM minimal 6 GB/);
  assert.doesNotMatch(kerja.notes.join(" "), /Rp|juta/, "catatan tanpa angka Rupiah (validator penulis)");
  const game = arrange(["game"]);
  assert.ok(front(game).every((name) => !["Redmi A7 Pro", "Poco C81 Pro", "OPPO A6x"].includes(name)));
});

test("tanpa budget: media sosial dibatasi sampai kelas menengah", () => {
  const result = arrange(["sosial-media"]);
  assert.deepEqual(front(result), ["Redmi A7 Pro", "vivo T5", "Poco X8 Pro"]);
  assert.ok(result.notes.some((note) => note.includes("dibatasi sampai kelas menengah")));
  // Gabungan dengan kegunaan tanpa batas tetap boleh melihat kelas atas.
  assert.equal(arrange(["sosial-media", "foto"]).frontCount, 4);
});

test("tanpa budget: maksimal 2 kartu per merek, kecuali merek tertentu saja", () => {
  const xiaomi = BY_SCORE.filter((c) => c.brand === "Xiaomi");
  const limited = arrange(["kerja"], [...xiaomi, card("iQOO Z11", "iQOO", 5_899_000, 8, 128, 3)]);
  assert.ok(front(limited).filter((name) => xiaomi.some((c) => c.name === name)).length <= 2);
  const only = arrange(["game"], xiaomi, false);
  assert.deepEqual(front(only), ["Poco X8 Pro", "Poco X8 Pro Max"]);
});

test("tanpa budget: foto mendahulukan lensa ultrawide/telefoto di tiap kelas", () => {
  const list = [
    card("Tanpa lensa", "vivo", 4_399_000, 6, 128, 3, false),
    card("Belum tercatat", "OPPO", 4_299_000, 6, 128, 2, null),
    card("Ada ultrawide", "Samsung", 3_999_000, 6, 128, 2, true),
  ];
  assert.deepEqual(front(arrange(["foto"], list)), ["Ada ultrawide"]);
  assert.deepEqual(front(arrange(["game"], list)), ["Tanpa lensa"], "kegunaan lain tidak terpengaruh");
});

test("tanpa budget: tidak ada yang layak, tampilkan yang paling mendekati dan katakan", () => {
  const result = arrange(["game"], [card("Redmi A7 Pro", "Xiaomi", 2_099_000, 4, 64, 2)]);
  assert.deepEqual(front(result), ["Redmi A7 Pro"]);
  assert.match(result.notes[0]!, /paling mendekati/);
});

test("batas bawah: slot kartu diisi dari kelas terdekat, tetap termurah dulu", () => {
  // "Main game, 8 juta ke atas": tinggal kelas 7-12 juta dan di atas 12 juta.
  const atas = BY_SCORE.filter((c) => c.price !== null && c.price >= 8_000_000);
  const once = arrangeWithoutBudget(atas, { activities: ["game"], priceOf: (c) => c.price, profileOf: (c) => c.profile, brandOf: (c) => c.brand });
  assert.equal(once.frontCount, 2, "tanpa pengisian hanya dua kartu");
  const filled = arrangeWithoutBudget(atas, {
    activities: ["game"],
    priceOf: (c) => c.price,
    profileOf: (c) => c.profile,
    brandOf: (c) => c.brand,
    fill: true,
  });
  const names = filled.ordered.slice(0, filled.frontCount).map((c) => c.name);
  assert.equal(names.length, 4);
  assert.deepEqual(names.slice(0, 2), ["Poco X8 Pro Max", "iQOO 15R"], "kelas 7-12 juta dulu");
  assert.deepEqual(names.slice(2).sort(), ["Reno15 Pro Max", "Z Fold8 Ultra"], "kelas di atas 12 juta di belakang");
});

test("chip merek: dari merek kandidat layak, dibaca kembali oleh kode", () => {
  const result = arrange(["kerja"]);
  assert.equal(result.brandOptions[0], "Xiaomi", "merek dengan pilihan layak terbanyak dulu");
  const chips = refinementSuggestions(EMPTY_COLLECTED, result.brandOptions, result.eligibleBands);
  assert.deepEqual(chips.slice(0, 2), [brandChipText("Xiaomi"), brandChipText(result.brandOptions[1]!)]);
  assert.ok(chips.includes("Budget sekitar 3,5 juta"));
  assert.ok(!chips.includes("Budget sekitar 2 juta"));
  assert.equal(brandChipRequest("Harus merek Samsung"), "Samsung");
  assert.equal(brandChipRequest("harus merek  vivo "), "vivo");
  assert.equal(brandChipRequest("hp samsung harus merek bagus ga"), null);
  // Merek sudah disebut: chip merek tidak ditawarkan lagi.
  assert.ok(!refinementSuggestions({ ...EMPTY_COLLECTED, brands: ["Samsung"] }, ["Xiaomi"]).some((chip) => brandChipRequest(chip)));
});

test("chip budget: hanya kelas harga yang punya HP layak, juga setelah memilih merek", () => {
  assert.deepEqual(arrange(["kerja"]).eligibleBands, [1, 2, 3, 4]);
  assert.deepEqual(arrange(["sosial-media"]).eligibleBands, [0, 1, 2], "rentang wajar ikut membatasi");
  // Temuan 23 November 2026: setelah chip "Harus merek Samsung", chip
  // "Budget sekitar 2 juta" muncul lagi untuk kerja.
  const samsung = { ...EMPTY_COLLECTED, activities: ["kerja" as const], brands: ["Samsung"], brandsOnly: true };
  const chips = refinementSuggestions(samsung, [], [1, 2]);
  assert.ok(!chips.includes("Budget sekitar 2 juta"));
  assert.ok(chips.includes("Budget sekitar 3,5 juta") && chips.includes("Budget sekitar 6 juta"));
  // Tanpa data kelas (jalur budget atau prioritas harga): ketiga chip tetap ada.
  assert.ok(refinementSuggestions(EMPTY_COLLECTED).includes("Budget sekitar 2 juta"));
});

test("garansi resmi: dari varian bertanda, penawaran situs resmi, atau kolom garansi", () => {
  const data = catalog([
    { brand: "Resmi", model: "Situs", region: null, price: { idr: 3_000_000, ageHours: 1 } },
    { brand: "Kolom", model: "Garansi", region: null, price: { idr: 3_000_000, ageHours: 1 } },
    { brand: "Inter", model: "Saja", region: null, price: { idr: 2_000_000, ageHours: 1 } },
    { brand: "Bertanda", model: "Varian", price: { idr: 3_000_000, ageHours: 1 } },
  ]);
  data.stores.push({ id: "s-resmi", slug: "situs-resmi", name: "Situs resmi Resmi", kind: "official" });
  data.offers[0]!.storeId = "s-resmi";
  data.offers[1]!.warranty = "Garansi Resmi Indonesia";
  data.offers[2]!.warranty = "Tanpa garansi resmi (internasional)";
  // Situs resmi lebih mahal dari penjual inter di varian yang sama: harga
  // yang dipakai harus dari penawaran resmi.
  data.offers.push({ ...data.offers[0]!, id: "p0-inter", storeId: null, warranty: null, url: "https://example.com/inter" });
  data.priceObservations.push({ id: "p0-inter-obs", offerId: "p0-inter", priceIdr: 2_500_000, observedAt: hoursAgo(1), origin: "manual" });

  const result = recommendFromCatalog(data, NOW, needs({ requirements: ["garansi-resmi"] }));
  assert.deepEqual(names(result.matches).sort(), ["Bertanda Varian", "Kolom Garansi", "Resmi Situs"]);
  assert.ok(names(result.exclusions).includes("Inter Saja"), "\"Tanpa garansi resmi\" bukan garansi resmi");
  const situs = result.matches.find((candidate) => candidate.brand === "Resmi")!;
  assert.equal(situs.price.status === "available" ? situs.price.priceIdr : null, 3_000_000);
  assert.ok(situs.reasons.some((reason) => /bergaransi resmi/.test(reason.text)));

  const tanpaSyarat = recommendFromCatalog(data, NOW, needs()).matches.find((candidate) => candidate.brand === "Resmi")!;
  assert.equal(tanpaSyarat.price.status === "available" ? tanpaSyarat.price.priceIdr : null, 2_500_000, "tanpa syarat tetap harga terendah");
});

import { buildScoreContext, featureScores } from "@/lib/assistant/scoring";

test("skor memori (kerja): RAM dan penyimpanan, bukan RAM saja", () => {
  const input = (storageGb: number) => ({ specs: BASE_SPECS, ramGb: 8, storageGb, priceIdr: 5_000_000, hasCameraReview: false });
  const inputs = [input(128), input(512)];
  const context = buildScoreContext(inputs);
  const [kecil, besar] = inputs.map((entry) => featureScores(entry, context).memori);
  assert.ok(besar! > kecil!, "RAM sama, penyimpanan lebih besar bernilai lebih tinggi");
});

import { hashNeeds, signWriteTicket, verifyWriteTicket, WRITE_TICKET_TTL_MS } from "@/lib/assistant/ai/write-ticket";

test("tiket tahap tulis: hanya sah dari server, sebelum kedaluwarsa, dan tidak bisa diubah", () => {
  const secret = "rahasia-uji";
  const now = Date.parse("2026-11-17T03:00:00Z");
  const needsHash = hashNeeds({ budgetIdr: 3_000_000, activities: ["game"] });
  const token = signWriteTicket({ kind: "hasil", slugs: [], text: "hp buat gaming", needsHash }, secret, now);
  const ok = verifyWriteTicket(token, secret, now + 1000);
  assert.ok(ok);
  assert.equal(ok.text, "hp buat gaming");
  assert.equal(ok.needsHash, needsHash);
  assert.equal(verifyWriteTicket(token, "rahasia-lain", now), null, "rahasia lain ditolak");
  assert.equal(verifyWriteTicket(token, secret, now + WRITE_TICKET_TTL_MS + 1), null, "kedaluwarsa ditolak");
  const [body, mac] = token.split(".");
  const tampered = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, "base64url").toString()), kind: "produk", slugs: ["x"] })).toString("base64url");
  assert.equal(verifyWriteTicket(`${tampered}.${mac}`, secret, now), null, "isi diubah ditolak");
  assert.equal(verifyWriteTicket("sampah", secret, now), null);
  assert.notEqual(hashNeeds({ budgetIdr: 3_000_000 }), hashNeeds({ budgetIdr: 4_000_000 }));
});

import { guideAnswer, matchSpecGuides } from "@/lib/catalog/spec-guide";
import { specQuestionFallback } from "@/lib/assistant/spec-fallback";

test("Tanya AI: pertanyaan umum dicocokkan ke bank materi spesifikasi (maks 2)", () => {
  assert.deepEqual(matchSpecGuides("amoled sama ips bedanya apa sih").map((e) => e.label), ["Layar"]);
  assert.deepEqual(matchSpecGuides("NFC itu buat apa?").map((e) => e.label), ["NFC"]);
  assert.deepEqual(matchSpecGuides("120hz kerasa ga").map((e) => e.label), ["Refresh rate"]);
  assert.deepEqual(matchSpecGuides("IP68 aman buat berenang?").map((e) => e.label), ["Ketahanan (IP rating)"]);
  assert.deepEqual(matchSpecGuides("ram 8 gb sama 12 gb kerasa?").map((e) => e.label), ["RAM"]);
  assert.equal(matchSpecGuides("snapdragon vs dimensity, baterai 6000 mah awet ga, fast charging 67w").length, 2, "maksimal 2 atribut");
  assert.deepEqual(matchSpecGuides("halo kak"), []);
  assert.match(guideAnswer(matchSpecGuides("nfc?"))!, /^NFC: /);
});

test("Tanya AI: cadangan bank materi hanya untuk pertanyaan umum yang jelas", () => {
  assert.match(specQuestionFallback("NFC itu buat apa?", false)!, /panduan spesifikasi CekHarga/);
  assert.equal(specQuestionFallback("NFC itu buat apa?", true), null, "menyebut produk katalog");
  assert.equal(specQuestionFallback("carikan hp nfc 3 juta", false), null, "permintaan mencari");
  assert.equal(specQuestionFallback("nfc", false), null, "tanpa kata tanya, maksud tidak jelas");
  assert.equal(specQuestionFallback("bedanya apa ya?", false), null, "tidak cocok atribut mana pun");
});

test("mesin: batas bawah disaring keras dan tertulis sebagai aturan", () => {
  const result = recommendFromCatalog(TRIO, NOW, needs({ budgetMinIdr: 2_600_000 }));
  assert.deepEqual(names([...result.matches, ...result.staleMatches]), ["Alpha Segar"]);
  assert.ok(result.appliedHardRules.includes("Harga mulai Rp2.600.000"));
  assert.ok(!result.matches[0]!.reasons.some((reason) => /batas mulai/.test(reason.text)), "harga tidak diulang sebagai alasan");
  const range = recommendFromCatalog(TRIO, NOW, needs({ budgetMinIdr: 2_400_000, budgetIdr: 2_900_000, budgetIsHard: false }));
  assert.ok(!names(range.matches).includes("Gamma Usang"), "di bawah batas bawah tidak tampil");
  assert.ok(names(range.matches).includes("Alpha Segar"));
});

import { candidateLabels } from "@/lib/assistant/candidate-labels";

test("label fakta pembeda: fakta relatif, pemenang tunggal, urut menurut kebutuhan", () => {
  const data = catalog([
    { brand: "A", model: "Hemat", price: { idr: 2_000_000, ageHours: 1 }, specs: { batteryMah: 5000, refreshRateHz: 90 } },
    { brand: "B", model: "Awet", price: { idr: 3_000_000, ageHours: 1 }, specs: { batteryMah: 7000, refreshRateHz: 120 } },
    { brand: "C", model: "Halus", price: { idr: 4_000_000, ageHours: 1 }, specs: { batteryMah: 6000, refreshRateHz: 144 } },
  ]);
  const shown = recommendFromCatalog(data, NOW, needs()).matches;
  const bySlug = (labels: Record<string, string>) =>
    Object.fromEntries(shown.map((candidate) => [candidate.model, labels[candidate.slug] ?? null]));
  const baterai = bySlug(candidateLabels(shown, { priorities: ["baterai"], activities: [] }));
  assert.equal(baterai.Awet, "Baterai terbesar di hasil ini (7.000 mAh)");
  assert.equal(baterai.Hemat, "Harga terendah di hasil ini");
  assert.equal(baterai.Halus, "Layar paling halus di hasil ini (144 Hz)");
  for (const label of Object.values(baterai)) assert.doesNotMatch(label ?? "", /terbaik|termurah|juara/i);
  // Seri tidak memberi label; satu kartu tidak dibandingkan.
  assert.deepEqual(candidateLabels(shown.slice(0, 1), { priorities: [], activities: [] }), {});
});
