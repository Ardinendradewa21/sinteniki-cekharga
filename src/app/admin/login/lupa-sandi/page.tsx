import type { Metadata } from "next";
import Link from "next/link";

import { Container } from "@/components/layout/container";

export const metadata: Metadata = {
  title: "Lupa Kata Sandi Admin",
  robots: { index: false, follow: false },
};

/**
 * Lupa kata sandi admin. Reset lewat email (PB-48) dimatikan sejak pindah ke
 * Supabase (keputusan PO 5 Desember 2026): Supabase gratis hanya mengirim
 * beberapa email per jam tanpa SMTP sendiri. Kata sandi diatur ulang oleh
 * pengelola lewat `scripts/ganti-sandi-admin.mjs`.
 */
export default function AdminForgotPasswordPage() {
  return (
    <main id="konten-utama" className="admin-theme flex min-h-svh flex-1 items-center bg-background text-foreground">
      <Container className="flex justify-center py-12">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <p className="mb-6 text-sm font-bold tracking-tight text-brand">CekHarga · Admin workspace</p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Lupa kata sandi</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Kata sandi admin diatur ulang oleh pengelola CekHarga. Hubungi pengelola, sebutkan email akunmu, lalu masuk
            dengan kata sandi baru yang mereka berikan.
          </p>
          <p className="mt-6 text-sm">
            <Link href="/admin/login" className="inline-flex min-h-11 items-center font-semibold text-brand underline underline-offset-4">
              Kembali ke halaman masuk
            </Link>
          </p>
        </div>
      </Container>
    </main>
  );
}
