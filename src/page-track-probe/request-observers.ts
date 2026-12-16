import type { ApiTrackTemplate, TrackedXMLHttpRequest } from "./types.ts";
import { tryParseUrl } from "./link-extraction.ts";

const HTTP_SUCCESS_STATUS_MINIMUM = 200;
const HTTP_SUCCESS_STATUS_EXCLUSIVE_MAXIMUM = 300;

interface RequestObserverDependencies {
  readonly apiContentPath: RegExp;
  readonly observedState: { apiTrackTemplate: ApiTrackTemplate | null };
  readonly copyHeaders: (
    source: HeadersInit | undefined,
  ) => Readonly<Record<string, string>>;
  readonly inspectApiTrackResponse: (
    text: string,
    topicId?: string,
  ) => Promise<void>;
  readonly inspectGenericJsonResponse: (
    requestUrl: string,
    text: string,
    headers: Readonly<Record<string, string>>,
    withCredentials?: boolean,
  ) => void;
}

async function inspectResponseBody(
  response: Response,
  inspect: (text: string) => void | Promise<void>,
): Promise<void> {
  try {
    await inspect(await response.clone().text());
  } catch {
    // Unreadable response bodies do not affect request observation.
  }
}

export function installPageRequestObservers(
  dependencies: RequestObserverDependencies,
): void {
  const {
    apiContentPath,
    observedState,
    copyHeaders,
    inspectApiTrackResponse,
    inspectGenericJsonResponse,
  } = dependencies;

  const { open, setRequestHeader, send } = XMLHttpRequest.prototype;

  class TrackedRequestObserver extends XMLHttpRequest {
    override open(
      this: TrackedXMLHttpRequest,
      method: string,
      url: string | URL,
      ...rest: [
        async?: boolean,
        username?: string | null,
        password?: string | null,
      ]
    ): void {
      this.__hlsDirectSaverUrl = String(url);
      this.__hlsDirectSaverHeaders = {};
      Reflect.apply(open, this, [method, url, ...rest]);
    }

    override setRequestHeader(
      this: TrackedXMLHttpRequest,
      name: string,
      value: string,
    ): void {
      if (this.__hlsDirectSaverHeaders && typeof name === "string") {
        this.__hlsDirectSaverHeaders[name] = String(value);
      }

      setRequestHeader.call(this, name, value);
    }

    override send(
      this: TrackedXMLHttpRequest,
      ...args: Parameters<typeof send>
    ): void {
      this.addEventListener(
        "loadend",
        () => {
          try {
            const requestUrl = this.__hlsDirectSaverUrl || "";

            const headers = Object.freeze({ ...this.__hlsDirectSaverHeaders });

            if (typeof this.responseText !== "string") {
              return;
            }

            const apiMatch = apiContentPath.exec(requestUrl);

            if (apiMatch) {
              const parsed = tryParseUrl(requestUrl);

              if (parsed) {
                observedState.apiTrackTemplate = Object.freeze({
                  url: parsed.href,
                  headers,
                  withCredentials: Boolean(this.withCredentials),
                });
              }

              inspectApiTrackResponse(this.responseText, apiMatch[1]).catch(
                () => {},
              );

              return;
            }

            if (
              this.status >= HTTP_SUCCESS_STATUS_MINIMUM &&
              this.status < HTTP_SUCCESS_STATUS_EXCLUSIVE_MAXIMUM
            ) {
              inspectGenericJsonResponse(
                requestUrl,
                this.responseText,
                headers,
                Boolean(this.withCredentials),
              );
            }
          } catch {
            // Binary responses deliberately expose no responseText.
          }
        },
        { once: true },
      );

      send.apply(this, args);
    }
  }

  XMLHttpRequest.prototype.open = TrackedRequestObserver.prototype.open;

  XMLHttpRequest.prototype.setRequestHeader =
    TrackedRequestObserver.prototype.setRequestHeader;

  XMLHttpRequest.prototype.send = TrackedRequestObserver.prototype.send;

  const fetchInputUrl = (input: RequestInfo | URL): string => {
    if (typeof input === "string") {
      return input;
    }

    if (input instanceof URL) {
      return input.href;
    }

    if (typeof Request !== "undefined" && input instanceof Request) {
      return input.url;
    }

    return "";
  };

  const originalFetch = globalThis.fetch;

  if (typeof originalFetch === "function") {
    globalThis.fetch = function (
      this: typeof globalThis,
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> {
      const requestUrl = fetchInputUrl(input);

      const requestHeaders =
        typeof Request !== "undefined" && input instanceof Request
          ? input.headers
          : undefined;

      const headers = copyHeaders(init?.headers || requestHeaders);
      const pending = originalFetch.call(this, input, init);

      pending
        .then((response) => {
          if (!response?.ok) {
            return;
          }

          const contentType = response.headers?.get("content-type") || "";
          const apiMatch = apiContentPath.exec(requestUrl);

          if (apiMatch) {
            const parsed = tryParseUrl(requestUrl);

            if (parsed) {
              observedState.apiTrackTemplate = Object.freeze({
                url: parsed.href,
                headers,
                withCredentials: true,
              });
            }

            void inspectResponseBody(response, (text) =>
              inspectApiTrackResponse(text, apiMatch[1]),
            );

            return;
          }

          if (contentType.includes("json")) {
            void inspectResponseBody(response, (text) =>
              inspectGenericJsonResponse(requestUrl, text, headers),
            );
          }
        })
        .catch(() => {});

      return pending;
    };
  }
}
