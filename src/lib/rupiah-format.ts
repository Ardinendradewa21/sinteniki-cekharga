/**
 * Format angka Rupiah saat diketik (keputusan PO 2 Desember 2026): pemisah
 * ribuan titik, sama dengan tampilan harga di situs ("5.000.000"). Modul
 * murni, dipakai `RupiahInput` dan diuji di scripts/tests/catalog.test.ts.
 *
 * Yang dikirim ke server tetap angka bulat tanpa pemisah, jadi URL filter dan
 * parser server tidak berubah.
 */

/** Batas digit supaya tetap aman sebagai bilangan bulat JavaScript. */
export const RUPIAH_MAX_DIGITS = 15;

/** Hanya digit, tanpa nol di depan. "Rp 05.000" -> "5000"; kosong tetap kosong. */
export function rupiahDigits(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return "";
  const digits = String(raw).replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return digits === "0" ? "0" : digits.slice(0, RUPIAH_MAX_DIGITS);
}

/** "5000000" -> "5.000.000". */
export function formatRupiahDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * Posisi kursor setelah teks diformat ulang: tetap di belakang digit yang
 * sama, jadi titik yang muncul atau hilang tidak membuat kursor melompat.
 */
export function caretAfterFormat(formatted: string, digitsBeforeCaret: number): number {
  if (digitsBeforeCaret <= 0) return 0;
  let seen = 0;
  for (let index = 0; index < formatted.length; index++) {
    if (/\d/.test(formatted[index]!)) seen++;
    if (seen === digitsBeforeCaret) return index + 1;
  }
  return formatted.length;
}
