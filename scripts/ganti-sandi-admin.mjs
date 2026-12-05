/**
 * Mengatur ulang kata sandi akun staf CekHarga (PB-11).
 *
 * Sejak pindah ke Supabase (5 Desember 2026) reset lewat email dimatikan
 * (keputusan PO): Supabase gratis hanya mengirim beberapa email per jam tanpa
 * SMTP sendiri. Pengelola yang memegang secret key mengatur kata sandi baru
 * langsung lewat Admin API, lalu menyampaikannya ke pemilik akun secara
 * pribadi. Halaman /admin/login/lupa-sandi mengarahkan staf ke pengelola.
 *
 * Kata sandi diketik saat diminta (tidak tampil di layar), bukan dioper sebagai
 * argumen, supaya tidak tersimpan di riwayat terminal.
 *
 * Catatan: sesi yang sedang berjalan di perangkat lain tidak otomatis keluar.
 * Bila akun dicurigai bocor, hapus juga barisnya dari admin_users (akses
 * langsung tertutup karena requireAdmin() memeriksa tabel itu setiap request).
 *
 * Pemakaian:
 *   node --env-file=.env.local scripts/ganti-sandi-admin.mjs email@contoh.com
 */

import readline from "node:readline";
import { createClient } from "@supabase/supabase-js";

const MIN_LENGTH = 12;

const [email] = process.argv.slice(2);
if (!email) {
  console.error("Pemakaian: node --env-file=.env.local scripts/ganti-sandi-admin.mjs <email>");
  process.exit(1);
}

const URL_ = process.env.SUPABASE_URL;
const SECRET = process.env.SUPABASE_SECRET_KEY;
if (!URL_ || !SECRET) {
  console.error("SUPABASE_URL dan SUPABASE_SECRET_KEY wajib ada di .env.local.");
  process.exit(1);
}

/** Bertanya di terminal tanpa menampilkan ketikan. */
function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (text) => {
      if (text.includes(question)) rl.output.write(text);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer.trim());
    });
  });
}

const supabase = createClient(URL_, SECRET, {
  auth: { persistSession: false, autoRefreshToken: false },
});

try {
  // Hanya akun staf yang boleh diatur ulang lewat skrip ini.
  const staff = await supabase.from("admin_users").select("user_id").eq("email", email).limit(1);
  if (staff.error) throw new Error(`Daftar staf gagal dibaca: ${staff.error.message}`);
  const userId = staff.data?.[0]?.user_id;
  if (!userId) throw new Error(`${email} tidak terdaftar di admin_users.`);

  const password = await askHidden(`Kata sandi baru (minimal ${MIN_LENGTH} karakter): `);
  if (password.length < MIN_LENGTH) throw new Error(`Kata sandi minimal ${MIN_LENGTH} karakter.`);
  if ((await askHidden("Ulangi kata sandi baru: ")) !== password) throw new Error("Kedua kata sandi tidak sama.");

  const updated = await supabase.auth.admin.updateUserById(userId, { password });
  if (updated.error) throw new Error(updated.error.message);
  console.log("Kata sandi berhasil diganti. Sampaikan ke pemilik akun lewat jalur pribadi.");
} catch (error) {
  console.error("Gagal:", error instanceof Error ? error.message : error);
  process.exit(1);
}
