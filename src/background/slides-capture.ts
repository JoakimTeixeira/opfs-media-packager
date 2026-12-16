export { collectSlideCssUrlTokens } from "./slides-capture-css.ts";

type SlidesCaptureResult =
  | { readonly ok: true; readonly frames: readonly string[] }
  | { readonly ok: false; readonly error: string };

type SlidesCapturePageHelper = {
  readonly capture: () => Promise<SlidesCaptureResult>;
  readonly version: number;
};

export function runHeadlessSlidesCapture(): Promise<SlidesCaptureResult | null> {

  const helperKey = "__opfsMediaPackagerSlidesCaptureV1";

  const helperDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    helperKey,
  );

  if (!helperDescriptor) {
    return Promise.resolve(null);
  }

  if (
    helperDescriptor.configurable ||
    helperDescriptor.enumerable ||
    helperDescriptor.writable
  ) {
    return Promise.resolve(null);
  }

  if (
    typeof helperDescriptor.value !== "object" ||
    helperDescriptor.value === null
  ) {
    return Promise.resolve(null);
  }

  const helperValue =
    helperDescriptor.value as Partial<SlidesCapturePageHelper>;

  if (helperValue.version !== 1 || typeof helperValue.capture !== "function") {
    return Promise.resolve(null);
  }

  return helperValue.capture();
}
