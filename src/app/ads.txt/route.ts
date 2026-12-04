import { getInsforgePublicClient } from "@/lib/backend/insforge";
import { describeError } from "@/lib/backend/paged-read";
import { getDataSourceMode } from "@/lib/config";

/**
 * ads.txt (IAB Tech Lab): daftar penjual iklan yang sah untuk domain ini.
 * Isinya dikelola di Admin > Iklan > ads.txt. Tanpa entri, file tetap ada
 * dengan komentar saja, yang sah menurut spesifikasi.
 */

export const revalidate = 3600;

/*
  Batas tunggu RPC (5 Des 2026). RPC dikirim sebagai POST, jadi tidak ikut
  batas baca 12 detik di resilient-fetch. Saat gateway InsForge macet, satu
  percobaan menunggu 60 detik lalu 504, dan build Vercel gagal karena halaman
  statis ini melewati batas 60 detik tiga kali. Lewat batas ini, ads.txt
  terbit dengan komentar saja, sama seperti saat RPC galat.
*/
const RPC_TIMEOUT_MS = 10_000;

async function readEntries() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{ data: null; error: Error }>((resolve) => {
    timer = setTimeout(
      () => resolve({ data: null, error: new Error(`RPC ad_ads_txt tidak menjawab dalam ${RPC_TIMEOUT_MS / 1000} detik.`) }),
      RPC_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([getInsforgePublicClient().database.rpc("ad_ads_txt"), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  const lines = ["# ads.txt CekHarga"];
  if (getDataSourceMode() === "live") {
    const { data, error } = await readEntries();
    if (error) {
      console.error("[iklan] ads.txt gagal dibaca:", describeError(error));
    } else {
      for (const row of (data ?? []) as Record<string, string | null>[]) {
        lines.push(
          [row.ad_system_domain, row.publisher_id, row.relationship, row.cert_authority_id]
            .filter((part): part is string => Boolean(part))
            .join(", ")
        );
      }
    }
  }
  return new Response(`${lines.join("\n")}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
