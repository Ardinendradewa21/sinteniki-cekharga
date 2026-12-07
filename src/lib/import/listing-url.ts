/**
 * Tautan penawaran selalu disimpan sebagai https. Salinan dari aplikasi
 * marketplace kadang memakai http, padahal halaman tokonya sama; tanpa ini
 * listing yang sama juga bisa tercatat dua kali (http dan https).
 */
export function toHttpsUrl(value: string): string {
  return value.trim().replace(/^http:\/\//i, "https://");
}
