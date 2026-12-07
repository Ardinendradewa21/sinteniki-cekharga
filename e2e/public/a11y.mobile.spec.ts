import { expect, test } from "@playwright/test";

// PRD §8 aksesibilitas di layar ponsel: target sentuh 44 px, tanpa scroll
// horizontal, fokus terlihat. Dijalankan di proyek "publik-mobile" (Pixel 7).

for (const path of ["/", "/products", "/assistant?tanya=form"]) {
  test(`TC-A11Y-01 ${path} tanpa scroll horizontal di ponsel @regression`, async ({ page }) => {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
}

test("TC-A11Y-02 tautan kartu katalog setinggi minimal 44 px @regression", async ({ page }) => {
  await page.goto("/products");
  // Kartu katalog di-stream lewat Suspense: tunggu sampai masuk ke <main>.
  const cards = page.locator('main a[href^="/products/"]');
  await expect(cards.first()).toBeVisible();
  const heights = await cards.evaluateAll((links) => links.slice(0, 12).map((link) => link.getBoundingClientRect().height));
  expect(heights.length).toBeGreaterThan(0);
  for (const height of heights) expect(height).toBeGreaterThanOrEqual(44);
});

test("TC-A11Y-03 fokus keyboard terlihat pada tautan pertama @regression", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const style = getComputedStyle(el);
    return { outline: style.outlineStyle, width: style.outlineWidth, shadow: style.boxShadow };
  });
  expect(outline).not.toBeNull();
  const visible = outline!.outline !== "none" && outline!.width !== "0px";
  expect(visible || outline!.shadow !== "none").toBe(true);
});

test("TC-A11Y-04 kolom budget Tanya AI punya indikator fokus terlihat (UX-01) @regression", async ({ page }) => {
  await page.goto("/assistant?tanya=form");
  // RupiahInput berupa type="text" inputMode="numeric" sejak 2 Des 2026 (role textbox).
  const input = page.getByRole("textbox", { name: "Budget dalam Rupiah" });
  await input.focus();
  // Kolom tanpa bingkai: indikatornya ada di kotak composer yang membungkusnya.
  // Ring composer memakai transisi 150ms; di build produksi pembacaan pertama
  // jatuh di frame awal transisi (spread < 1px), jadi tunggu sampai ring
  // penuh, dengan batas ketat 1 detik (terukur: 2px dalam ±100ms).
  const readIndicator = () =>
    input.evaluate((el) => {
      const own = getComputedStyle(el);
      const box = el.closest(".rounded-xl") as HTMLElement | null;
      const wrap = box ? getComputedStyle(box) : null;
      // Ring Tailwind = box-shadow "0 0 0 <spread>": cari spread > 0.
      const shadows = (wrap?.boxShadow ?? "none").split(/,(?![^(]*\))/);
      return {
        ownOutline: own.outlineStyle !== "none" && own.outlineWidth !== "0px",
        wrapRing: shadows.some((part) => /0px 0px 0px [1-9][\d.]*px\s*$/.test(part.trim())),
        wrapShadow: wrap?.boxShadow ?? "",
      };
    });
  await expect
    .poll(async () => {
      const indicator = await readIndicator();
      return indicator.ownOutline || indicator.wrapRing;
    }, { timeout: 1000, intervals: [50] })
    .toBe(true);
});

test("TC-A11Y-05 tautan baris bawah footer setinggi minimal 44 px (UX-06) @regression", async ({ page }) => {
  await page.goto("/");
  for (const name of ["Beriklan", "Ketentuan Layanan"]) {
    const box = await page.locator("footer").getByRole("link", { name, exact: true }).last().boundingBox();
    expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
  }
});

const KEY_PAGES = ["/", "/products", "/compare?produk=apple-iphone-17&produk=apple-iphone-16", "/assistant?tanya=form", "/how-it-works"];

for (const path of KEY_PAGES) {
  test(`TC-A11Y-06 ${path} tanpa teks di bawah 12 px (UX-05) @regression`, async ({ page }) => {
    await page.goto(path);
    const tiny = await page.evaluate(() =>
      [...document.querySelectorAll("body *")]
        .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()))
        .filter((el) => {
          const s = getComputedStyle(el);
          const hidden = s.position === "absolute" && (el as HTMLElement).offsetWidth <= 1;
          return !hidden && parseFloat(s.fontSize) < 12;
        })
        .map((el) => `${(el.textContent ?? "").trim().slice(0, 30)} (${getComputedStyle(el).fontSize})`)
    );
    expect(tiny).toEqual([]);
  });

  test(`TC-A11Y-07 ${path} heading tidak lebih besar dari tingkat di atasnya (UX-07) @regression`, async ({ page }) => {
    await page.goto(path);
    const sizes = await page.evaluate(() => {
      const visible = (el: Element) => (el as HTMLElement).offsetWidth > 1;
      const max = (tag: string) =>
        Math.max(0, ...[...document.querySelectorAll(`main ${tag}`)].filter(visible).map((el) => parseFloat(getComputedStyle(el).fontSize)));
      const min = (tag: string) => {
        const list = [...document.querySelectorAll(`main ${tag}`)].filter(visible).map((el) => parseFloat(getComputedStyle(el).fontSize));
        return list.length ? Math.min(...list) : Infinity;
      };
      return { h1: min("h1"), h2: max("h2"), h2min: min("h2"), h3: max("h3") };
    });
    // H2 terbesar tidak melebihi H1; H3 terbesar tidak melebihi H2 terbesar.
    if (sizes.h1 !== Infinity) expect(sizes.h2).toBeLessThanOrEqual(sizes.h1);
    if (sizes.h2 > 0) expect(sizes.h3).toBeLessThanOrEqual(sizes.h2);
  });
}

// Audit 004 no. 1: kolom isian setinggi 19px di beranda lolos karena hanya
// tombol yang diperiksa. Kini setiap isian teks yang terlihat ikut diukur.
for (const path of ["/", "/products", "/compare", "/assistant?tanya=form", "/iklan"]) {
  test(`TC-A11Y-08 ${path} isian teks setinggi minimal 44 px di ponsel @regression`, async ({ page }) => {
    await page.goto(path);
    const short = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("main input:not([type=hidden]):not([type=checkbox]):not([type=radio]), main select, main textarea")]
        .filter((el) => {
          const box = el.getBoundingClientRect();
          // Lewati honeypot anti-spam (di luar layar, tabindex -1, aria-hidden):
          // bukan isian yang disentuh pengguna.
          const offscreen = box.right <= 0 || box.left >= window.innerWidth;
          const decoy = el.tabIndex === -1 || el.closest("[aria-hidden=true]") !== null;
          return box.width > 1 && box.height > 1 && !offscreen && !decoy && getComputedStyle(el).visibility !== "hidden";
        })
        .filter((el) => el.getBoundingClientRect().height < 44)
        .map((el) => `${el.id || el.getAttribute("name") || el.tagName} ${Math.round(el.getBoundingClientRect().height)}px`)
    );
    expect(short).toEqual([]);
  });
}
