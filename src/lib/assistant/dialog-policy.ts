import type { Collected } from "@/lib/assistant/ai/chat-state";
import { formatIdr } from "@/lib/catalog/pricing";

/**
 * Kebijakan dialog Tanya AI (rancangan §3.2, dirombak VD-08). Modul murni,
 * diputuskan KODE, bukan model, supaya konsisten dan bisa diuji.
 *
 * VD-08 (17 November 2026): uji langsung menunjukkan setiap pertanyaan
 * terbuka ("hp buat gaming yang bagus apa?", "AMOLED vs IPS?", "Redmi Note 17
 * vs A6 Pro?") dijawab dengan "budget berapa?". Penyebabnya: semua pesan
 * dipaksa masuk alur pengumpulan kebutuhan dan budget selalu ditanya dulu.
 * Sekarang setiap pesan dikenali maksudnya (router, pola "routing" dari
 * Anthropic "Building effective agents"), dan:
 *
 * - Pertanyaan tentang produk yang disebut dijawab dari data katalog.
 * - Pertanyaan umum dijawab langsung, tanpa ditutup pertanyaan budget.
 * - Pencarian langsung menampilkan hasil begitu ada SATU sinyal kebutuhan
 *   apa pun (kegunaan, prioritas, merek, syarat, atau budget). Budget tidak
 *   wajib: tanpa budget, mesin mengurutkan dari kecocokan, lalu budget
 *   ditawarkan sebagai pilihan cepat untuk mempersempit. Bertanya hanya bila
 *   pesannya benar-benar kosong sinyal, paling banyak sekali.
 * - Budget yang tidak dinyatakan tegas dianggap kisaran (±15%). Pertanyaan
 *   "batas keras atau tidak" dan "ada syarat wajib?" tidak lagi diajukan;
 *   syarat wajib ditawarkan sebagai pilihan cepat setelah hasil tampil.
 * - Setelah hasil tampil, setiap pesan menyempurnakan pencarian.
 */

/**
 * Permintaan membandingkan dua kandidat bernomor ("bandingkan 1 dan 3",
 * "#2 vs #4", "nomor 1 sama 2"). Dibaca kode supaya tautan perbandingan
 * tidak bergantung pada model. Mengembalikan null bila bukan permintaan itu.
 */
export function compareRequest(text: string, available: number): [number, number] | null {
  const t = text.toLowerCase();
  if (!/\b(bandingk\w*|compare|vs|versus|beda(nya)?|bedain)\b/.test(t)) return null;
  const numbers = [...t.matchAll(/(?:#|nomor |no\.? ?)?\b(\d{1,2})\b/g)]
    .map((match) => Number(match[1]))
    .filter((n) => n >= 1 && n <= available);
  const unique = [...new Set(numbers)];
  return unique.length >= 2 ? [unique[0]!, unique[1]!] : null;
}

/** Pesan yang menyebut nomor kartu, tetapi meminta pencarian baru ("yang mirip #2 tapi lebih murah"). */
const NEW_SEARCH = /\b(mirip|kayak|kaya|seperti|sejenis|selain|cari\w*|lebih (murah|mahal))\b/;
/** Pertanyaan soal urutan atau pilihan, dijawab dari dasar urutan kartu. */
const RANKING = /\b(kenapa|mengapa|kok|alasan\w*|urutan\w*|di ?atas|di ?bawah)\b/;
const PICK_ONE = /\b(pilih (satu|salah satu|yang mana|mana)|(mending|bagusan|saranin|sarankan|rekomen\w*) (yang )?mana|yang mana (yang )?(kamu|lo|lu)?\s?(saranin|sarankan|rekomendasikan|pilih))\b/;

export type CardQuestion = { kind: "urutan" } | { kind: "produk"; numbers: number[] };

/**
 * Pertanyaan tentang kartu yang SEDANG tampil ("yang nomor 2 ada NFC?",
 * "kenapa #1 di atas #2?", "kalau pilih satu yang mana?"). Dibaca kode, karena
 * model pemahaman tidak melihat kartunya: uji produksi 22 Desember 2026
 * menjawab "aku belum punya detail kandidat nomor 1 dan 2", dan menyebut NFC
 * "belum tercatat" padahal katalog mencatatnya.
 *
 * - `produk`: dijawab dari fakta lengkap produk di kartu bernomor itu.
 * - `urutan`: dijawab penulis hasil, yang menerima dasar urutan kartu.
 * - `null`: bukan pertanyaan tentang kartu; alur biasa.
 */
export function cardQuestion(text: string, available: number): CardQuestion | null {
  if (available === 0) return null;
  const t = text.toLowerCase();
  if (NEW_SEARCH.test(t)) return null;
  const explicit = [...t.matchAll(/(?:#\s?|\b(?:nomor|nomer|no\.?|kartu|ke-?)\s?)(\d{1,2})\b(?!\s*(?:juta|jt|ribu|rb|gb|tb))/g)].map((match) =>
    Number(match[1])
  );
  const numbers = [...new Set([...explicit, ...(compareRequest(text, available) ?? [])])]
    .filter((n) => n >= 1 && n <= available)
    .slice(0, 3);
  if (numbers.length === 0) return PICK_ONE.test(t) ? { kind: "urutan" } : null;
  return RANKING.test(t) ? { kind: "urutan" } : { kind: "produk", numbers };
}

/**
 * Fokus untuk model pemahaman: "terbuka" = belum ada hasil, model boleh
 * bertanya SATU hal yang paling membantu (bukan otomatis budget);
 * "penyempurnaan" = hasil sudah tampil, pesan berikutnya mengubah pencarian.
 */
export type Focus = "terbuka" | "penyempurnaan";

export function nextFocus(_collected: Collected, hasResult: boolean): Focus {
  return hasResult ? "penyempurnaan" : "terbuka";
}

/** Maksud pesan, dikenali model pemahaman. */
export const INTENTS = ["cari", "produk", "bandingkan", "umum", "lainnya"] as const;
export type Intent = (typeof INTENTS)[number];

/**
 * Tindakan giliran ini:
 * - `ask`: bertanya satu hal (pesan tanpa sinyal kebutuhan sama sekali).
 * - `search`: jalankan mesin rekomendasi dan tampilkan kandidat.
 * - `product`: jawab dari data produk yang disebut (satu produk atau perbandingan).
 * - `missing-product`: produk yang ditanyakan tidak ada di katalog.
 * - `general`: jawab pertanyaan umum seputar HP, tanpa mencari.
 * - `chat`: sapaan atau di luar topik; jawab singkat dan sebutkan kemampuan.
 */
export type TurnAction = "ask" | "search" | "product" | "missing-product" | "general" | "chat";

export function hasNeedSignal(collected: Collected): boolean {
  return (
    collected.budgetIdr !== null ||
    collected.budgetMinIdr !== null ||
    collected.activities.length > 0 ||
    collected.priorities.length > 0 ||
    collected.brands.length > 0 ||
    collected.requirements.length > 0
  );
}

export function decideTurn({
  intent,
  mentions,
  namedProducts,
  collected,
  hasResult,
  userTurns,
  modelEnough,
}: {
  intent: Intent;
  /** Produk katalog yang dikenali kode dari pesan ini. */
  mentions: number;
  /** Nama produk yang menurut model disebut pengguna (bisa di luar katalog). */
  namedProducts: number;
  collected: Collected;
  hasResult: boolean;
  /** Jumlah pesan pengguna, termasuk pesan ini. */
  userTurns: number;
  modelEnough: boolean;
}): TurnAction {
  // Dua produk atau lebih yang disebut = pertanyaan perbandingan, kecuali
  // pengguna jelas minta dicarikan ("yang mirip X dan Y tapi lebih murah").
  if (mentions >= 2 && intent !== "cari") return "product";
  if (mentions === 1 && (intent === "produk" || intent === "bandingkan")) return "product";
  if ((intent === "produk" || intent === "bandingkan") && mentions === 0 && namedProducts > 0) return "missing-product";
  if (intent === "umum") return "general";
  if (intent === "lainnya") return "chat";
  if (hasResult || modelEnough) return "search";
  if (hasNeedSignal(collected) || mentions > 0) return "search";
  // Sudah sekali bertanya dan masih kosong sinyal: tampilkan saja, jangan menginterogasi.
  return userTurns >= 2 ? "search" : "ask";
}

/** Teks chip merek. Dibaca kembali oleh `brandChipRequest`, bukan ditebak model. */
export function brandChipText(brand: string): string {
  return `Harus merek ${brand}`;
}

/** Merek dari chip "Harus merek X" (persis teks chip); null bila bukan chip merek. */
export function brandChipRequest(text: string): string | null {
  const match = /^harus merek\s+(.{2,40})$/i.exec(text.trim());
  return match ? match[1]!.trim() : null;
}

/** Chip merek paling banyak dua, supaya chip budget tetap ada. */
const BRAND_CHIPS = 2;

/** Dibaca `compareRequest`. */
export const COMPARE_CHIP = "Bandingkan #1 dan #2";
/** Dibaca `cheaperRequest`. */
export const CHEAPER_CHIP = "Yang lebih murah";

/** "Yang lebih murah" (chip atau ketikan singkat), dibaca kode. */
export function cheaperRequest(text: string): boolean {
  return /^(yang |yg |cari yang |ada yang )?lebih murah( lagi| dong| dikit)?\??$/i.test(text.trim());
}

/**
 * Budget setelah "lebih murah": batas atas turun 20% (dibulatkan ke Rp100
 * ribu). Dengan batas bawah saja, batas bawah dilepas dan menjadi batas atas
 * kisaran, karena yang dicari kini di bawahnya.
 */
export function cheaperBudget(collected: Collected): Pick<Collected, "budgetIdr" | "budgetMinIdr" | "budgetIsHard"> {
  const round = (value: number) => Math.max(100_000, Math.round(value / 100_000) * 100_000);
  if (collected.budgetIdr !== null) {
    const budgetIdr = round(collected.budgetIdr * 0.8);
    const budgetMinIdr = collected.budgetMinIdr !== null && collected.budgetMinIdr < budgetIdr * 0.9 ? collected.budgetMinIdr : null;
    return { budgetIdr, budgetMinIdr, budgetIsHard: collected.budgetIsHard };
  }
  if (collected.budgetMinIdr !== null) {
    return { budgetIdr: collected.budgetMinIdr, budgetMinIdr: null, budgetIsHard: false };
  }
  return { budgetIdr: collected.budgetIdr, budgetMinIdr: collected.budgetMinIdr, budgetIsHard: collected.budgetIsHard };
}

/** Chip budget per kelas harga (indeks `PRICE_BAND_LIMITS` di price-bands.ts). */
const BUDGET_CHIPS = [
  { band: 0, text: "Budget sekitar 2 juta" },
  { band: 1, text: "Budget sekitar 3,5 juta" },
  { band: 2, text: "Budget sekitar 6 juta" },
] as const;

/**
 * Pilihan cepat setelah hasil tampil: penyempurnaan yang paling sering
 * dibutuhkan dan belum dipakai. Ditulis sebagai ucapan pengguna karena chip
 * terkirim sebagai pesannya.
 *
 * `brandOptions`: merek yang punya kandidat layak (paling banyak pilihan
 * dulu). Bila pengguna belum menyebut merek, dua di antaranya ditawarkan
 * sebagai chip "Harus merek …" (keputusan PO 23 November 2026).
 *
 * `eligibleBands`: kelas harga yang punya HP layak (`arrangeWithoutBudget`).
 * Bila diisi, chip budget hanya untuk kelas itu, jadi "Budget sekitar 2 juta"
 * tidak ditawarkan untuk kerja atau game yang kelas termurahnya tidak layak.
 *
 * Sejak 2 Desember 2026 SEMUA chip hasil dibuat kode, dan setiap chip dibaca
 * kode lagi saat diklik (perbandingan, merek, budget, "lebih murah"). Chip
 * karangan penulis ("Yang harganya mulai Rp5 juta apa saja?") pernah dibaca
 * model sebagai "maksimal 5 juta", sehingga hasilnya berlawanan.
 */
export function refinementSuggestions(
  collected: Collected,
  brandOptions: readonly string[] = [],
  eligibleBands?: readonly number[],
  /** Jumlah kartu bernomor yang tampil; dua atau lebih menawarkan perbandingan. */
  shownCount = 0
): string[] {
  const out: string[] = [];
  if (shownCount >= 2) out.push(COMPARE_CHIP);
  const brandChips = collected.brands.length === 0 ? brandOptions.slice(0, BRAND_CHIPS).map(brandChipText) : [];
  out.push(...brandChips);
  // Tanpa budget sama sekali, budget ditawarkan, bukan ditanyakan. Dengan
  // batas bawah saja, kelas harga di bawahnya tidak ada di `eligibleBands`.
  if (collected.budgetIdr === null) {
    out.push(
      ...BUDGET_CHIPS.filter((chip) => eligibleBands === undefined || eligibleBands.includes(chip.band)).map(
        (chip) => chip.text
      )
    );
  }
  if (collected.budgetIdr !== null || collected.budgetMinIdr !== null) out.push(CHEAPER_CHIP);
  if (collected.budgetIdr !== null && collected.budgetIsHard !== true) {
    out.push(`Maksimal ${formatIdr(collected.budgetIdr)}, jangan lewat`);
  }
  if (!collected.requirements.includes("garansi-resmi")) out.push("Wajib garansi resmi");
  if (!collected.requirements.includes("nfc")) out.push("Harus ada NFC");
  if (!collected.priorities.includes("baterai")) out.push("Utamakan baterai awet");
  if (!collected.priorities.includes("kamera")) out.push("Utamakan kamera");
  return out.slice(0, 4);
}
