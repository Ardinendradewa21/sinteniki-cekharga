import type { ACTIVITIES, PRIORITIES } from "@/lib/assistant/needs-options";
import type { Candidate } from "@/lib/assistant/recommend";

/**
 * Label fakta pembeda di kartu Tanya AI (keputusan PO 2 Desember 2026,
 * bentuk jawaban "ringkas + kartu berlabel"). Modul murni.
 *
 * Setiap label adalah FAKTA relatif terhadap kartu yang sedang tampil
 * ("Baterai terbesar di hasil ini (7.050 mAh)"), bukan penilaian kualitas:
 * PRD §3 melarang skor, peringkat, dan "terbaik". Label hanya diberikan bila
 * pemenangnya tunggal dan minimal dua kartu punya datanya; data yang belum
 * tercatat tidak pernah menang.
 *
 * Urutan jenis label mengikuti kebutuhan pengguna (prioritas, lalu kegunaan),
 * jadi orang yang mencari HP gaming melihat pembeda chipset lebih dulu. Satu
 * kartu paling banyak satu label, satu jenis label paling banyak satu kartu.
 */

type Priority = (typeof PRIORITIES)[number];
type Activity = (typeof ACTIVITIES)[number];
type Kind = "harga" | "baterai" | "performa" | "layar" | "kamera" | "ringan" | "memori";

const DEFAULT_ORDER: readonly Kind[] = ["harga", "baterai", "performa", "layar", "kamera", "ringan", "memori"];

const ACTIVITY_KINDS: Record<Activity, Kind[]> = {
  game: ["performa", "layar"],
  foto: ["kamera"],
  baterai: ["baterai"],
  kerja: ["memori", "performa"],
  "sosial-media": ["harga", "baterai"],
};

const number = (value: number) => value.toLocaleString("id-ID");

const priceOf = (candidate: Candidate) => (candidate.price.status === "unavailable" ? null : candidate.price.priceIdr);

/** Pemenang tunggal menurut nilai; null bila seri, kurang data, atau semua sama. */
function uniqueBest(
  candidates: readonly Candidate[],
  valueOf: (candidate: Candidate) => number | null,
  direction: "max" | "min"
): Candidate | null {
  const known = candidates.filter((candidate) => valueOf(candidate) !== null);
  if (known.length < 2) return null;
  const values = known.map((candidate) => valueOf(candidate)!);
  const best = direction === "max" ? Math.max(...values) : Math.min(...values);
  const winners = known.filter((candidate) => valueOf(candidate) === best);
  if (winners.length !== 1 || values.every((value) => value === best)) return null;
  return winners[0]!;
}

const LABELERS: Record<Kind, (candidates: readonly Candidate[]) => { winner: Candidate; text: string } | null> = {
  harga: (list) => {
    const winner = uniqueBest(list, priceOf, "min");
    return winner ? { winner, text: "Harga terendah di hasil ini" } : null;
  },
  baterai: (list) => {
    const winner = uniqueBest(list, (c) => c.facts.batteryMah, "max");
    return winner ? { winner, text: `Baterai terbesar di hasil ini (${number(winner.facts.batteryMah!)} mAh)` } : null;
  },
  performa: (list) => {
    const winner = uniqueBest(list, (c) => c.profile.chipsetTier, "max");
    return winner ? { winner, text: "Kelas chipset tertinggi di hasil ini" } : null;
  },
  layar: (list) => {
    const winner = uniqueBest(list, (c) => c.facts.refreshRateHz, "max");
    return winner ? { winner, text: `Layar paling halus di hasil ini (${winner.facts.refreshRateHz} Hz)` } : null;
  },
  kamera: (list) => {
    const known = list.filter((c) => c.facts.hasTelephoto !== null);
    const withTele = known.filter((c) => c.facts.hasTelephoto === true);
    return known.length >= 2 && withTele.length === 1
      ? { winner: withTele[0]!, text: "Satu-satunya dengan lensa telefoto di hasil ini" }
      : null;
  },
  ringan: (list) => {
    const winner = uniqueBest(list, (c) => c.facts.weightGrams, "min");
    return winner ? { winner, text: `Paling ringan di hasil ini (${winner.facts.weightGrams} gram)` } : null;
  },
  memori: (list) => {
    const winner = uniqueBest(list, (c) => c.profile.storageGb * 100 + c.profile.ramGb, "max");
    return winner
      ? { winner, text: `Memori terbesar di hasil ini (${winner.profile.ramGb}/${winner.profile.storageGb} GB)` }
      : null;
  },
};

/** Label per slug kandidat. Kosong bila kartu kurang dari dua. */
export function candidateLabels(
  candidates: readonly Candidate[],
  needs: { priorities: readonly Priority[]; activities: readonly Activity[] }
): Record<string, string> {
  const order: Kind[] = [];
  const add = (kind: Kind) => {
    if (!order.includes(kind)) order.push(kind);
  };
  needs.priorities.forEach((priority) => add(priority));
  needs.activities.forEach((activity) => ACTIVITY_KINDS[activity].forEach(add));
  DEFAULT_ORDER.forEach(add);

  const labels: Record<string, string> = {};
  for (const kind of order) {
    const found = LABELERS[kind](candidates);
    if (found && !(found.winner.slug in labels)) labels[found.winner.slug] = found.text;
  }
  return labels;
}
