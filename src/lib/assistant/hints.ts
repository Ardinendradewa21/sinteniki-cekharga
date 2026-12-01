import {
  MAX_PRIORITIES,
  type ACTIVITIES,
  type PRIORITIES,
  type Requirement,
} from "@/lib/assistant/needs";

/**
 * Kamus sinonim kebutuhan (rancangan Tanya AI §3.3). Modul murni.
 *
 * Model bahasa kadang melewatkan kata sehari-hari ("buat ojol", "Genshin rata
 * kanan", "ortu"). Kamus ini membaca pesan TERAKHIR pengguna dan hanya
 * MENAMBAH kebutuhan yang belum tertangkap, tidak pernah menghapus atau
 * mengganti hasil model. Menambah kosakata cukup di sini, tanpa mengubah prompt.
 *
 * Kata yang didahului penyangkalan ("ga main game", "tanpa NFC") diabaikan.
 * Syarat wajib hanya dibaca bila disertai kata keharusan ("harus NFC", "wajib
 * 5G"), karena syarat wajib membuang kandidat dan tidak boleh ditebak.
 */

type Activity = (typeof ACTIVITIES)[number];
type Priority = (typeof PRIORITIES)[number];

type Hints = {
  /** Batas atas atau budget kisaran. */
  budgetIdr: number | null;
  /** Batas bawah ("minimal 5 juta", "8 juta ke atas", "5-7 juta"). */
  budgetMinIdr: number | null;
  budgetIsHard: boolean | null;
  /** Jenis budget yang DISEBUT di pesan ini; null bila tidak ada angka budget. */
  budgetKind: BudgetKind | null;
  activities: Activity[];
  priorities: Priority[];
  requirements: Requirement[];
};

type Rule = { pattern: RegExp; activities?: Activity[]; priorities?: Priority[] };

const RULES: readonly Rule[] = [
  {
    pattern: /\b(genshin|honkai|hsr|zenless|zzz|wuthering|pubg|codm|call of duty|game berat|rata kanan|grafik (tinggi|ultra|max))\b/,
    activities: ["game"],
    priorities: ["performa"],
  },
  { pattern: /\b(ml|mlbb|mobile legends?|free ?fire|ff|roblox|main game|nge-?game|gaming|game)\b/, activities: ["game"] },
  {
    pattern: /\b(ojol|ojek online|driver|grab|gojek|maxim|kurir|gmaps|navigasi)\b/,
    activities: ["baterai", "sosial-media"],
    priorities: ["baterai"],
  },
  { pattern: /\b(tiktok(an)?|konten|vlog|ngevlog|live ?streaming|content creator|selfie|motret|fotografi|foto|kamera)\b/, activities: ["foto"] },
  { pattern: /\bkamera(nya)? (bagus|jernih|oke|mantap|kece|terbaik)\b/, priorities: ["kamera"] },
  { pattern: /\b(orang ?tua|ortu|ibu|bapak|mama|papa|nenek|kakek|lansia|anak|sekolah|pelajar|siswa)\b/, activities: ["sosial-media"] },
  { pattern: /\b(wa|whatsapp|chatting|sosmed|media sosial|instagram|ig|facebook|fb|youtube)\b/, activities: ["sosial-media"] },
  { pattern: /\b(kerja|kantor|meeting|zoom|excel|dokumen|email|multitasking|jualan online)\b/, activities: ["kerja"] },
  {
    pattern: /\b(baterai(nya)? (awet|besar|gede|tahan lama|kuat)|awet|tahan lama|seharian|irit baterai)\b/,
    activities: ["baterai"],
    priorities: ["baterai"],
  },
  { pattern: /\b(ringan|enteng|compact|satu tangan|mungil|ga berat)\b/, priorities: ["ringan"] },
  { pattern: /\b(layar (besar|lebar|gede|mulus|amoled)|nonton|netflix|drakor|film)\b/, priorities: ["layar"] },
  { pattern: /\b(murah|hemat|terjangkau|semurah|paling murah|budget tipis)\b/, priorities: ["harga"] },
];

const MUST = String.raw`(harus|wajib|mesti|pokoknya|perlu|butuh|kudu)( ada| pakai| support| bisa)?`;

const REQUIREMENT_RULES: readonly [RegExp, Requirement][] = [
  [new RegExp(`${MUST} nfc\\b`), "nfc"],
  [new RegExp(`${MUST} (5g|sinyal 5g)\\b`), "5g"],
  [new RegExp(`${MUST} (tahan air|anti air|ip6[78])\\b`), "tahan-air"],
  [new RegExp(`${MUST} (jack|colokan (headset|earphone|audio))\\b`), "jack-audio"],
  [new RegExp(`${MUST} (telefoto|telephoto|zoom optik)\\b`), "telefoto"],
  [new RegExp(`${MUST} (fast charging|ngecas cepat|charging cepat|pengisian cepat)\\b`), "charging-cepat"],
  [/\b(garansi resmi|resmi indonesia|bukan inter|jangan inter)\b/, "garansi-resmi"],
];

const NEGATION = /\b(ga|gak|nggak|enggak|tidak|tak|bukan|tanpa|jarang|ngga|ndak)\s+(\S+\s+)?$/;

/** Cocokkan pola, abaikan kemunculan yang didahului penyangkalan. */
function affirmed(text: string, pattern: RegExp): boolean {
  const global = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
  for (const match of text.matchAll(global)) {
    const before = text.slice(Math.max(0, (match.index ?? 0) - 24), match.index);
    if (!NEGATION.test(before)) return true;
  }
  return false;
}

const WORD_NUMBERS: Record<string, number> = {
  satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10,
  sejuta: 1,
};

/**
 * Jenis budget (keputusan PO 2 Desember 2026): "minimal 5 juta ke atas"
 * dulu terbaca "sekitar 5 juta" atau bahkan "maksimal 5 juta", sehingga
 * yang muncul HP di bawah 5 juta.
 * - min    "minimal 5 juta", "mulai 5 juta", "di atas 5 juta", "8 juta ke atas"
 * - max    "maksimal 3 juta", "di bawah 3 juta", "3 juta ke bawah"
 * - range  "5-7 juta", "antara 5 dan 7 juta"
 * - around "3 jutaan", "sekitar 3 juta", "budget 3 juta"
 */
export type BudgetKind = "min" | "max" | "range" | "around";
export type BudgetRead = { minIdr: number | null; maxIdr: number | null; kind: BudgetKind; isHard: boolean | null };

const MIN_BEFORE = /\b(minimal|minimum|min\.?|mulai( dari)?|setidaknya|sekurang-?kurangnya|di ?atas|lebih dari)\s*(budget\s*)?$/;
const MIN_AFTER = /^\s*(ke ?atas|keatas|\+|lebih\b)/;
const MAX_BEFORE = /\b(maks(imal|imum)?|max|paling mahal|di ?bawah|kurang dari|under|(ga|gak|tidak|jangan|nggak) boleh lebih( dari)?|(tidak|jangan) lebih( dari)?|mentok)\s*(budget\s*)?$/;
const MAX_AFTER = /^\s*(ke ?bawah|kebawah)/;
const MAX_ANYWHERE = /\b(maks|max|maksimal|maksimum|paling mahal|ga boleh lebih|gak boleh lebih|tidak lebih|jangan lebih|di ?bawah|kurang dari|under)\b/;
const AROUND = /\b(sekitar|kisaran|kurang lebih|kurleb|range|an)\b|jtan|jutaan|-an\b/;

const toNumber = (value: string) => Number(value.replace(",", "."));

type Amount = { idr: number; index: number; end: number };

/** Semua angka Rupiah di teks beserta posisinya, urut dari depan. */
function amounts(t: string): Amount[] {
  const found: Amount[] = [];
  const scan = (pattern: RegExp, value: (match: RegExpMatchArray) => number | null) => {
    for (const match of t.matchAll(pattern)) {
      const idr = value(match);
      if (idr !== null && match.index !== undefined) found.push({ idr, index: match.index, end: match.index + match[0].length });
    }
  };
  scan(/(\d+(?:[.,]\d+)?)\s*(jt|juta|jtan|jutaan)\b/g, (match) => Math.round(toNumber(match[1]!) * 1_000_000));
  scan(/(\d{3,})\s*(rb|ribu|k)\b/g, (match) => Number(match[1]) * 1_000);
  scan(/\b(\d{1,3}(?:[.,]\d{3}){2,})\b/g, (match) => Number(match[1]!.replace(/[.,]/g, "")));
  scan(/\b(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sejuta)( setengah)?( juta)?\b/g, (match) =>
    match[3] || match[1] === "sejuta" ? Math.round((WORD_NUMBERS[match[1]!]! + (match[2] ? 0.5 : 0)) * 1_000_000) : null
  );
  return found.sort((a, b) => a.index - b.index);
}

function sideOf(t: string, amount: Amount): "min" | "max" | null {
  const before = t.slice(Math.max(0, amount.index - 30), amount.index);
  const after = t.slice(amount.end, amount.end + 15);
  if (MIN_BEFORE.test(before) || MIN_AFTER.test(after)) return "min";
  if (MAX_BEFORE.test(before) || MAX_AFTER.test(after)) return "max";
  return null;
}

/** Budget dari teks; null bila tidak ada angka Rupiah yang jelas. */
export function readBudget(text: string): BudgetRead | null {
  const t = text.toLowerCase().replace(/rp\.?\s*/g, "");
  const range =
    t.match(/antara\s*(\d+(?:[.,]\d+)?)\s*(?:jt|juta)?\s*(?:dan|-|–|sampai|hingga)\s*(\d+(?:[.,]\d+)?)\s*(jt|juta|jtan|jutaan)\b/) ??
    t.match(/(\d+(?:[.,]\d+)?)\s*(?:jt|juta)?\s*(?:-|–|sampai|s\/d|hingga|ke)\s*(\d+(?:[.,]\d+)?)\s*(jt|juta|jtan|jutaan)\b/);
  if (range) {
    const [low, high] = [toNumber(range[1]!), toNumber(range[2]!)].sort((a, b) => a - b) as [number, number];
    return { minIdr: Math.round(low * 1_000_000), maxIdr: Math.round(high * 1_000_000), kind: "range", isHard: false };
  }
  const found = amounts(t);
  const amount = found[0];
  if (!amount) return null;
  const side = sideOf(t, amount);
  // "minimal 5 juta, maksimal 7 juta" (atau sebaliknya): dua angka, dua sisi.
  const second = found[1];
  const secondSide = second ? sideOf(t, second) : null;
  if (second && side && secondSide && side !== secondSide) {
    const [low, high] = [amount.idr, second.idr].sort((a, b) => a - b) as [number, number];
    return { minIdr: low, maxIdr: high, kind: "range", isHard: true };
  }
  if (side === "min") return { minIdr: amount.idr, maxIdr: null, kind: "min", isHard: null };
  if (side === "max" || MAX_ANYWHERE.test(t)) return { minIdr: null, maxIdr: amount.idr, kind: "max", isHard: true };
  return { minIdr: null, maxIdr: amount.idr, kind: "around", isHard: AROUND.test(t) ? false : null };
}

export function readHints(text: string): Hints {
  const t = ` ${text.toLowerCase()} `;
  const activities = new Set<Activity>();
  const priorities: Priority[] = [];
  for (const rule of RULES) {
    if (!affirmed(t, rule.pattern)) continue;
    for (const activity of rule.activities ?? []) activities.add(activity);
    for (const priority of rule.priorities ?? []) if (!priorities.includes(priority)) priorities.push(priority);
  }
  const requirements = REQUIREMENT_RULES.filter(([pattern]) => affirmed(t, pattern)).map(([, requirement]) => requirement);

  const budget = readBudget(text);

  return {
    budgetIdr: budget?.maxIdr ?? null,
    budgetMinIdr: budget?.minIdr ?? null,
    budgetIsHard: budget?.isHard ?? null,
    budgetKind: budget?.kind ?? null,
    activities: [...activities],
    priorities: priorities.slice(0, MAX_PRIORITIES),
    requirements,
  };
}

type Mergeable = {
  budgetIdr: number | null;
  budgetMinIdr: number | null;
  budgetIsHard: boolean | null;
  activities: Activity[];
  priorities: Priority[];
  requirements: Requirement[];
};

const MUST_WORD = /(harus|wajib|mesti|pokoknya|perlu|butuh|kudu|minimal ada)/;

/**
 * Syarat wajib membuang kandidat, jadi syarat BARU dari model hanya diterima
 * bila pesan terakhir memang berisi kata keharusan atau kamus mengenalinya.
 * "Kalau ada NFC bagus sih" pernah dijadikan syarat wajib oleh model.
 */
export function guardRequirements<T extends { requirements: Requirement[] }>(
  previous: readonly Requirement[],
  collected: T,
  text: string
): T {
  const lower = text.toLowerCase();
  const hinted = new Set(readHints(text).requirements);
  const requirements = collected.requirements.filter(
    (requirement) => previous.includes(requirement) || hinted.has(requirement) || MUST_WORD.test(lower)
  );
  return { ...collected, requirements };
}

/**
 * Budget akhir. Bila pesan terakhir menyebut angka budget, bacaan KODE yang
 * dipakai, bukan tebakan model: "mulai Rp5 juta" pernah dicatat model sebagai
 * "maksimal Rp5.000.000" (produksi, 2 Desember 2026). Tanpa angka di pesan,
 * nilai model dipakai (mis. "yang lebih murah" menurunkan budget 20%).
 */
export function mergeBudget(
  collected: Pick<Mergeable, "budgetIdr" | "budgetMinIdr" | "budgetIsHard">,
  hints: Hints
): Pick<Mergeable, "budgetIdr" | "budgetMinIdr" | "budgetIsHard"> {
  let { budgetIdr, budgetMinIdr, budgetIsHard } = collected;
  if (hints.budgetKind === "min" && hints.budgetMinIdr !== null) {
    budgetMinIdr = hints.budgetMinIdr;
    // Batas atas lama dipertahankan hanya bila memang di atas batas bawah baru.
    if (budgetIdr !== null && budgetIdr <= budgetMinIdr * 1.1) {
      budgetIdr = null;
      budgetIsHard = null;
    }
  } else if (hints.budgetKind === "range") {
    budgetMinIdr = hints.budgetMinIdr;
    budgetIdr = hints.budgetIdr;
    // "5-7 juta" = kisaran; "minimal 5, maksimal 7 juta" = batas tegas.
    budgetIsHard = hints.budgetIsHard ?? false;
  } else if (hints.budgetKind !== null && hints.budgetIdr !== null) {
    budgetIdr = hints.budgetIdr;
    // Penanda tegas/kisaran yang tertulis lebih bisa dipercaya daripada
    // tebakan model ("2jtan aja" pernah terbaca sebagai batas keras).
    budgetIsHard = hints.budgetIsHard ?? budgetIsHard;
    if (budgetMinIdr !== null && budgetMinIdr >= budgetIdr * 0.9) budgetMinIdr = null;
  }
  if (budgetMinIdr !== null && budgetIdr !== null && budgetMinIdr >= budgetIdr) budgetMinIdr = null;
  return { budgetIdr, budgetMinIdr, budgetIsHard };
}

/** Menambah petunjuk ke kebutuhan hasil model tanpa menimpa yang sudah terisi. */
export function mergeHints<T extends Mergeable>(collected: T, hints: Hints): T {
  const priorities = [...collected.priorities];
  for (const priority of hints.priorities) {
    if (priorities.length < MAX_PRIORITIES && !priorities.includes(priority)) priorities.push(priority);
  }
  return {
    ...collected,
    ...mergeBudget(collected, hints),
    activities: [...new Set([...collected.activities, ...hints.activities])],
    priorities,
    requirements: [...new Set([...collected.requirements, ...hints.requirements])],
  };
}

/**
 * "Mulai 5 juta" bukan permintaan HP murah. Model pernah menambah prioritas
 * "harga" dari kalimat batas bawah; prioritas itu dibuang bila tidak ada di
 * giliran sebelumnya dan pesan ini tidak menyebut kata murah.
 */
export function guardPriceFocus<T extends Mergeable>(previous: readonly Priority[], collected: T, hints: Hints): T {
  if (hints.budgetKind !== "min" || previous.includes("harga") || hints.priorities.includes("harga")) return collected;
  return { ...collected, priorities: collected.priorities.filter((priority) => priority !== "harga") };
}
