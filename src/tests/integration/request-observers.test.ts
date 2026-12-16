// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { installPageRequestObservers } from "../../page-track-probe/request-observers.ts";

class FakeRequest extends EventTarget {
  responseText = '{"title":"Lesson"}';
  status = 200;
  withCredentials = true;
  open(_method: string, _url: string) {}
  setRequestHeader(_name: string, _value: string) {}
  send() {
    this.dispatchEvent(new Event("loadend"));
  }
}

afterEach(() => vi.unstubAllGlobals());

describe("page request observation", () => {
  it("observes API fetches without consuming the caller's response", async () => {
    vi.stubGlobal("XMLHttpRequest", class extends FakeRequest {});
    vi.stubGlobal("fetch", async () => Response.json({ title: "Lesson" }));
    const observedState = { apiTrackTemplate: null };
    const inspectApiTrackResponse = vi.fn(async () => {});
    const inspectGenericJsonResponse = vi.fn();

    installPageRequestObservers({
      apiContentPath: /\/api\/lessons\/(\d+)/u,
      observedState,
      copyHeaders: () => ({ Accept: "application/json" }),
      inspectApiTrackResponse,
      inspectGenericJsonResponse,
    });

    const response = await fetch("https://training.example/api/lessons/12");

    expect(await response.json()).toEqual({ title: "Lesson" });

    await vi.waitFor(() =>
      expect(inspectApiTrackResponse).toHaveBeenCalledWith(
        '{"title":"Lesson"}',
        "12",
      ),
    );

    expect(observedState).toMatchObject({
      apiTrackTemplate: {
        url: "https://training.example/api/lessons/12",
        withCredentials: true,
      },
    });

    expect(inspectGenericJsonResponse).not.toHaveBeenCalled();
  });

  it("captures XMLHttpRequest headers and forwards generic JSON responses", () => {
    vi.stubGlobal("XMLHttpRequest", class extends FakeRequest {});
    vi.stubGlobal("fetch", undefined);
    const inspectGenericJsonResponse = vi.fn();

    installPageRequestObservers({
      apiContentPath: /\/api\/lessons\/(\d+)/u,
      observedState: { apiTrackTemplate: null },
      copyHeaders: () => ({}),
      inspectApiTrackResponse: vi.fn(async () => {}),
      inspectGenericJsonResponse,
    });

    const request = new XMLHttpRequest();

    request.open("GET", "https://training.example/api/posts");
    request.setRequestHeader("Accept", "application/json");
    request.send();

    expect(inspectGenericJsonResponse).toHaveBeenCalledWith(
      "https://training.example/api/posts",
      '{"title":"Lesson"}',
      { Accept: "application/json" },
      true,
    );
  });
});
