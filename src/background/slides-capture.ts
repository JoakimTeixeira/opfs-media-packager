import type { ExternalValue } from "../lib/security/external-values.ts";
import { collectCssUrlTokens as readCssUrlTokens } from "../lib/materials/css-url-tokens.ts";

export function collectSlideCssUrlTokens(
  filteredCss: string,
  baseUrl: string,
): ReadonlyMap<string, readonly string[]> {
  return readCssUrlTokens(filteredCss).reduce((unique, { raw, token }) => {
    const normalizedRaw = raw.trim();

    if (
      !normalizedRaw ||
      normalizedRaw.startsWith("data:") ||
      normalizedRaw.startsWith("#")
    ) {
      return unique;
    }

    const resolved = new URL(normalizedRaw, baseUrl).href;
    const tokens = unique.get(resolved) ?? [];

    tokens.push(token);
    unique.set(resolved, tokens);

    return unique;
  }, new Map<string, string[]>());
}

export async function runHeadlessSlidesCapture(): Promise<
  | { readonly ok: true; readonly frames: readonly string[] }
  | { readonly ok: false; readonly error: string }
> {
  const WIDTH = 1440;
  const HEIGHT = 810;

  const blobToDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () =>
        resolve(typeof reader.result === "string" ? reader.result : "");

      reader.onerror = () =>
        reject(reader.error ?? new Error("Could not read the slide image."));

      reader.readAsDataURL(blob);
    });

  const fetchAsDataUrl = async (url: string): Promise<string | null> => {
    try {
      const resp = await fetch(url);

      if (!resp.ok) {
        return null;
      }

      return await blobToDataUrl(await resp.blob());
    } catch {
      return null;
    }
  };

  const stripUnusedFontFaces = (css: string): string =>
    css.replace(/@font-face\s*\{[^}]*\}/g, (block) => {
      const unicodeRangeMatch = /unicode-range\s*:([^;]+)/i.exec(block);

      if (!unicodeRangeMatch) {
        return block;
      }

      return /U\+0000|U\+0020|U\+00-FF|U\+00A0/i.test(unicodeRangeMatch[1])
        ? block
        : "";
    });

  const inlineCssUrls = async (
    cssText: string,
    baseUrl: string,
  ): Promise<string> => {
    const filtered = stripUnusedFontFaces(cssText);
    const unique = collectSlideCssUrlTokens(filtered, baseUrl);

    const entries = await Promise.all(
      [...unique.entries()].map(
        async ([resolved, tokens]): Promise<
          readonly [readonly string[], string | null]
        > => [tokens, await fetchAsDataUrl(resolved)],
      ),
    );

    const rewrittenState = { css: filtered };

    for (const [tokens, dataUrl] of entries) {
      if (!dataUrl) {
        continue;
      }

      for (const token of tokens) {
        rewrittenState.css = rewrittenState.css
          .split(token)
          .join(`url("${dataUrl}")`);
      }
    }

    return rewrittenState.css;
  };

  const fetchStyleElementCss = async (
    styleElement: Element,
  ): Promise<string> => {
    if (styleElement.tagName === "STYLE") {
      return inlineCssUrls(styleElement.textContent || "", location.href);
    }

    const href = styleElement.getAttribute("href");

    if (!href) {
      return "";
    }

    try {
      const absoluteUrl = new URL(href, location.href).href;
      const resp = await fetch(absoluteUrl);

      return resp.ok ? await inlineCssUrls(await resp.text(), absoluteUrl) : "";
    } catch {
      return "";
    }
  };

  const collectCombinedCss = async (): Promise<string> => {
    const elements = Array.from(
      document.querySelectorAll('style, link[rel="stylesheet"]'),
    );

    const styleParts = await Promise.all(elements.map(fetchStyleElementCss));

    styleParts.push(
      "*, *::before, *::after { transition: none !important; animation: none !important; }",
      '#hint, .hint, #prev, #next, #tap-prev, #tap-next, .controls, .nav-controls, #progress, .progress-bar, [data-testid="slide-controls"] { opacity: 0 !important; pointer-events: none !important; }',
      `html, body { width: ${WIDTH}px !important; height: ${HEIGHT}px !important; overflow: hidden !important; }`,
    );

    return styleParts.join("\n");
  };

  const collectImageDataUrls = async (): Promise<
    Map<string, string | null>
  > => {
    const imgCache = new Map<string, string | null>();
    const imgs = Array.from(document.querySelectorAll("img"));

    const urls = Array.from(
      new Set(
        imgs
          .map((imageElement) => imageElement.currentSrc || imageElement.src)
          .filter((src) => Boolean(src) && !src.startsWith("data:")),
      ),
    );

    await Promise.all(
      urls.map(async (src) => {
        imgCache.set(src, await fetchAsDataUrl(src));
      }),
    );

    return imgCache;
  };

  const settleFrames = (): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, 40));

  const resetHomeSlide = async (
    slideEls: NodeListOf<Element>,
  ): Promise<void> => {
    if (slideEls[0].classList.contains("active")) {
      return;
    }

    (document.body || document.documentElement).dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Home",
        code: "Home",
        keyCode: 36,
        which: 36,
        bubbles: true,
      }),
    );

    await new Promise((resolve) => setTimeout(resolve, 30));

    if (!slideEls[0].classList.contains("active")) {
      for (const slide of slideEls) {
        slide.classList.toggle("active", slide === slideEls[0]);
      }
    }

    await settleFrames();
  };

  const detectDeck = async (): Promise<{
    readonly count: number;
    readonly deckType: "slide" | "reveal" | "single";
  }> => {
    const slideEls = document.querySelectorAll(".slide");

    if (slideEls.length > 0) {
      await resetHomeSlide(slideEls);

      return { count: Math.min(slideEls.length, 150), deckType: "slide" };
    }

    const revealEls = document.querySelectorAll(".reveal .slides > section");

    if (revealEls.length > 0) {
      return { count: Math.min(revealEls.length, 150), deckType: "reveal" };
    }

    return { count: 1, deckType: "single" };
  };

  const dispatchRightKey = (): void => {
    (document.body || document.documentElement).dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        code: "ArrowRight",
        keyCode: 39,
        which: 39,
        bubbles: true,
      }),
    );
  };

  const advanceSlide = async (
    targetIndex: number,
    deckType: "slide" | "reveal" | "single",
  ): Promise<void> => {
    if (targetIndex <= 0 || deckType === "single") {
      return;
    }

    if (deckType === "reveal") {
      const reveal = (
        globalThis as ExternalValue as {
          readonly Reveal?: { readonly slide?: (index: number) => void };
        }
      ).Reveal;

      if (typeof reveal?.slide === "function") {
        reveal.slide(targetIndex);
        await settleFrames();

        return;
      }

      dispatchRightKey();
      await settleFrames();

      return;
    }

    const slides = Array.from(document.querySelectorAll(".slide"));
    const nextButton = document.getElementById("next");

    if (nextButton) {
      nextButton.click();
    }

    if (!nextButton) {
      dispatchRightKey();
    }

    await new Promise((resolve) => setTimeout(resolve, 20));

    const activeIndex = slides.findIndex((slide) =>
      slide.classList.contains("active"),
    );

    if (activeIndex !== targetIndex) {
      for (const [slideIndex, slide] of slides.entries()) {
        slide.classList.toggle("active", slideIndex === targetIndex);
      }
    }

    await settleFrames();
  };

  const inlineClonedImages = (
    clone: Element,
    imgCache: Map<string, string | null>,
  ): void => {
    for (const clonedImage of clone.querySelectorAll("img")) {
      const rawSrc = clonedImage.getAttribute("src") || "";

      if (!rawSrc || rawSrc.startsWith("data:")) {
        continue;
      }

      try {
        const absoluteUrl = new URL(rawSrc, location.href).href;
        const dataUrl = imgCache.get(absoluteUrl);

        if (dataUrl) {
          clonedImage.setAttribute("src", dataUrl);
        }
      } catch {
        continue;
      }
    }
  };

  const captureSlideJpeg = async (
    combinedCss: string,
    imgCache: Map<string, string | null>,
  ): Promise<string> => {
    const clone = document.documentElement.cloneNode(true) as Element;

    for (const node of clone.querySelectorAll(
      "script, style, link[rel='stylesheet'], link[rel='preconnect']",
    )) {
      node.remove();
    }

    const styleEl = document.createElement("style");

    styleEl.textContent = combinedCss;
    (clone.querySelector("head") || clone).appendChild(styleEl);
    inlineClonedImages(clone, imgCache);
    clone.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");

    const xhtml = new XMLSerializer().serializeToString(clone);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><foreignObject width="100%" height="100%">${xhtml}</foreignObject></svg>`;
    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const imageElement = new Image();

      imageElement.onload = () => resolve(imageElement);

      imageElement.onerror = () =>
        reject(new Error("Could not rasterize slide SVG."));

      imageElement.src = svgUrl;
    });

    const canvas = document.createElement("canvas");

    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx2d = canvas.getContext("2d");

    if (!ctx2d) {
      throw new Error("Could not acquire 2D canvas for slide.");
    }

    ctx2d.fillStyle =
      getComputedStyle(document.body).backgroundColor || "#000000";

    ctx2d.fillRect(0, 0, WIDTH, HEIGHT);
    ctx2d.drawImage(image, 0, 0, WIDTH, HEIGHT);

    return canvas.toDataURL("image/jpeg", 0.92);
  };

  try {
    await document.fonts.ready.catch(() => {});

    const [combinedCss, imgCache] = await Promise.all([
      collectCombinedCss(),
      collectImageDataUrls(),
    ]);

    const deck = await detectDeck();
    const frames: string[] = [];

    for (
      const cursor = { index: 0 };
      cursor.index < deck.count;
      cursor.index += 1
    ) {
      if (cursor.index > 0) {
        await advanceSlide(cursor.index, deck.deckType);
      }

      frames.push(await captureSlideJpeg(combinedCss, imgCache));
    }

    return { ok: true, frames };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not capture slides headlessly.",
    };
  }
}
