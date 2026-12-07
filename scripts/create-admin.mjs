/**
 * Membuat akun staf CekHarga (PRD FR-07, peran ADS-CONTEXT §7).
 *
 * Dipisah menjadi skrip, bukan halaman pendaftaran, dengan alasan sederhana:
 * halaman "daftar jadi admin" yang bisa diakses publik adalah pintu belakang.
 * Pemberian akses harus dilakukan orang yang sudah memegang kunci server.
 *
 * Skrip ini melakukan dua hal terpisah yang sama pentingnya:
 *   1. Membuat akun di Supabase Auth (langsung terverifikasi).
 *   2. Mendaftarkannya ke tabel admin_users dengan perannya.
 * Akun tanpa langkah kedua tetap tidak punya akses apa pun.
 *
 * Pemakaian:
 *   node --env-file=.env.local scripts/create-admin.mjs email@contoh.com [peran]
 *   peran: admin (bawaan), sales, adops, finance, legal
 *
 * Kata sandi diketik saat diminta (tidak tampil di layar), bukan dioper sebagai
 * argumen, supaya tidak tersimpan di riwayat terminal maupun berkas mana pun.
 * Akun yang sudah ada tidak diubah kata sandinya (pakai ganti-sandi-admin.mjs).
 */

import readline from "node:readline";
import { createClient } from "@supabase/supabase-js";

const MIN_LENGTH = 12;
const ROLES = ["admin", "sales", "adops", "finance", "legal"];

const [email, role = "admin", ...rest] = process.argv.slice(2);

if (!email || rest.length > 0 || !ROLES.includes(role)) {
  console.error("Pemakaian: node --env-file=.env.local scripts/create-admin.mjs <email> [peran]");
  console.error(`Peran: ${ROLES.join(", ")}. Kata sandi diketik saat diminta.`);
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

/** Cari pengguna menurut email (per halaman; jumlah staf kecil). */
async function findUser(target) {
  const wanted = target.toLowerCase();
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Daftar akun gagal dibaca: ${error.message}`);
    const hit = data.users.find((user) => user.email?.toLowerCase() === wanted);
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

let user = await findUser(email);
if (user) {
  console.log("Akun sudah ada, lanjut memberi akses.");
} else {
  const password = await askHidden(`Kata sandi untuk ${email} (minimal ${MIN_LENGTH} karakter): `);
  if (password.length < MIN_LENGTH) {
    console.error(`Kata sandi minimal ${MIN_LENGTH} karakter.`);
    process.exit(1);
  }
  if ((await askHidden("Ulangi kata sandi: ")) !== password) {
    console.error("Kedua kata sandi tidak sama.");
    process.exit(1);
  }
  // email_confirm melewati verifikasi email, dan itu hanya boleh karena
  // pemanggilnya memegang secret key proyek.
  const created = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) {
    console.error("Gagal membuat akun:", created.error?.message ?? "tanpa data pengguna");
    process.exit(1);
  }
  user = created.data.user;
  console.log("Akun dibuat.");
}

// Upsert: menjalankan ulang dengan peran lain mengubah perannya.
const granted = await supabase
  .from("admin_users")
  .upsert([{ user_id: user.id, email, role, note: "dibuat lewat scripts/create-admin.mjs" }], {
    onConflict: "user_id",
  });
if (granted.error) {
  console.error("Gagal memberi akses:", granted.error.message);
  process.exit(1);
}

console.log(`${email} sekarang staf dengan peran ${role}. Masuk lewat /admin/login`);
