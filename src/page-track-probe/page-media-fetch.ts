import type { PageMediaResponse } from "./types.ts";

interface PageMediaFetchDependencies {
  readonly nativeFetch: typeof fetch | null;
  readonly getPageUrl: () => string;
  readonly getPageOrigin: () => string;
}

export function createPageMediaFetcher({
  nativeFetch,
  getPageUrl,
  getPageOrigin,
}: PageMediaFetchDependencies) {
  function isAllowedPageMediaPath(pathname: string): boolean {
    return (
      /\.m3u8?$/i.test(pathname) ||
      /\.(?:vtt|srt|ttml|dfxp)$/i.test(pathname) ||
      /^(?:\/internal_api)?\/media_transcripts\/\d+(?:\.vtt)?$/i.test(pathname)
    );
  }

  function toBase64(bytes: Uint8Array): string {
    const chunkSize = 0x8000;
    const chunkCount = Math.ceil(bytes.length / chunkSize);

    const chunks = Array.from({ length: chunkCount }, (_, chunkIndex) => {
      const start = chunkIndex * chunkSize;

      return String.fromCodePoint(...bytes.subarray(start, start + chunkSize));
    });

    return btoa(chunks.join(""));
  }

  async function fetchMediaFromPage(
    url: string,
    responseType: "text" | "bytes",
  ): Promise<PageMediaResponse> {
    try {
      const remote = new URL(url);

      if (
        remote.protocol !== "https:" ||
        remote.username ||
        remote.password ||
        !isAllowedPageMediaPath(remote.pathname)
      ) {
        return Object.freeze({ status: 0, body: "" });
      }

      const externalInit: RequestInit = {
        cache: "no-store",
        credentials: "omit",
        referrer: getPageUrl(),
        referrerPolicy: "unsafe-url",
      };

      const fetchInit: RequestInit =
        remote.origin === getPageOrigin()
          ? { ...externalInit, credentials: "include" }
          : externalInit;

      const result = await (nativeFetch || fetch)(remote.href, fetchInit);

      const body =
        responseType === "text"
          ? await result.text()
          : toBase64(new Uint8Array(await result.arrayBuffer()));

      return Object.freeze({ status: result.status, body });
    } catch {
      return Object.freeze({ status: 0, body: "" });
    }
  }

  return Object.freeze({ fetchMediaFromPage });
}
