"use client";

import { useEffect, useRef, type ComponentProps } from "react";

import { Input } from "@/components/ui/input";
import { caretAfterFormat, formatRupiahDigits, rupiahDigits } from "@/lib/rupiah-format";

/**
 * Kolom Rupiah yang memberi titik ribuan saat diketik ("5.000.000"),
 * keputusan PO 2 Desember 2026. Dipakai di filter harga katalog, budget Tanya
 * AI, harga penawaran admin, dan nominal iklan.
 *
 * Kolom yang terlihat tidak punya `name`; nilai yang dikirim ada di input
 * tersembunyi berupa angka bulat tanpa titik, jadi URL filter (`harga_min=5000000`)
 * dan parser server tidak berubah. Kolom tetap tidak terkendali (uncontrolled)
 * supaya reset form setelah server action ikut mengembalikan nilainya.
 */
type RupiahInputProps = Omit<
  ComponentProps<"input">,
  "type" | "name" | "defaultValue" | "value" | "onChange" | "inputMode"
> & {
  name: string;
  defaultValue?: string | number | null;
};

export function RupiahInput({ name, defaultValue, onInput, ...props }: RupiahInputProps) {
  const initial = rupiahDigits(defaultValue);
  const visibleRef = useRef<HTMLInputElement>(null);
  const hiddenRef = useRef<HTMLInputElement>(null);

  // Reset form (termasuk reset otomatis React setelah server action) hanya
  // mengembalikan kolom yang terlihat; nilai tersembunyi disamakan sesudahnya.
  useEffect(() => {
    const form = visibleRef.current?.form;
    if (!form) return;
    const sync = () =>
      requestAnimationFrame(() => {
        if (visibleRef.current && hiddenRef.current) hiddenRef.current.value = rupiahDigits(visibleRef.current.value);
      });
    form.addEventListener("reset", sync);
    return () => form.removeEventListener("reset", sync);
  }, []);

  return (
    <>
      <Input
        {...props}
        ref={visibleRef}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        defaultValue={formatRupiahDigits(initial)}
        onInput={(event) => {
          const field = event.currentTarget;
          const caret = field.selectionStart ?? field.value.length;
          const rawDigits = field.value.replace(/\D/g, "");
          const digits = rupiahDigits(field.value);
          // Nol di depan yang dibuang ikut mengurangi posisi kursor.
          const stripped = rawDigits.length - digits.length;
          const before = Math.max(0, field.value.slice(0, caret).replace(/\D/g, "").length - stripped);
          const formatted = formatRupiahDigits(digits);
          if (field.value !== formatted) {
            field.value = formatted;
            const position = caretAfterFormat(formatted, Math.min(before, digits.length));
            field.setSelectionRange(position, position);
          }
          if (hiddenRef.current) hiddenRef.current.value = digits;
          onInput?.(event);
        }}
      />
      <input ref={hiddenRef} type="hidden" name={name} defaultValue={initial} />
    </>
  );
}
