import { describe, expect, test, vi } from "vitest";
import { createOriginRequestService } from "../../../page-track-probe/origin-requests.ts";

describe("page-origin request pacing", () => {
  test("should return successful responses from the observed page origin", async () => {
    const fetchRequest = vi.fn(async () => new Response("lesson data"));

    const service = createOriginRequestService({
      nativeFetch: fetchRequest,
      decodeApiTrackEnvelope: vi.fn(),
    });

    const outcome = await service.fetchOriginResponseWithBackoff(
      "https://academy.example.test/internal_api/lesson/42",
      { credentials: "same-origin" },
    );

    expect(outcome).toMatchObject({ status: 200, rateLimited: false });
    expect(await outcome.response?.text()).toBe("lesson data");
    expect(fetchRequest).toHaveBeenCalledOnce();
  });

  test("should stop requests when the origin circuit breaker is tripped", async () => {
    const fetchRequest = vi.fn();

    const service = createOriginRequestService({
      nativeFetch: fetchRequest,
      decodeApiTrackEnvelope: vi.fn(),
    });

    service.originRateLimiter.tripped = true;

    await expect(
      service.fetchOriginResponseWithBackoff(
        "https://academy.example.test/internal_api/lesson/42",
        {},
      ),
    ).resolves.toMatchObject({
      response: null,
      status: 429,
      rateLimited: true,
    });

    expect(fetchRequest).not.toHaveBeenCalled();
  });
});

describe("page-origin request recovery", () => {
  test("honors Retry-After and trips after repeated throttling", async () => {
    vi.useFakeTimers();

    try {
      const fetchRequest = vi
        .fn()
        .mockResolvedValueOnce(
          new Response("", { status: 429, headers: { "retry-after": "2" } }),
        )
        .mockResolvedValueOnce(new Response("", { status: 503 }));

      const service = createOriginRequestService({
        nativeFetch: fetchRequest,
        decodeApiTrackEnvelope: vi.fn(),
      });

      const pending = service.fetchOriginResponseWithBackoff(
        "https://academy.example/api",
        {},
      );

      await vi.runAllTimersAsync();

      expect(await pending).toMatchObject({
        status: 503,
        rateLimited: true,
        response: null,
      });

      expect(service.originRateLimiter.tripped).toBe(true);
      expect(fetchRequest).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test("returns network and envelope decoding failures without retrying", async () => {
    const network = createOriginRequestService({
      nativeFetch: vi.fn().mockRejectedValue(new Error("Offline")),
      decodeApiTrackEnvelope: vi.fn(),
    });

    expect(
      await network.fetchApiTrackWithBackoff(
        "https://academy.example/api",
        "same-origin",
        {},
        "topic",
      ),
    ).toMatchObject({ ok: false, status: 0, rateLimited: false });

    const decoding = createOriginRequestService({
      nativeFetch: vi.fn(async () => new Response("invalid")),
      decodeApiTrackEnvelope: vi
        .fn()
        .mockRejectedValue(new Error("Invalid envelope")),
    });

    expect(
      await decoding.fetchApiTrackWithBackoff(
        "https://academy.example/api",
        "same-origin",
        {},
        "topic",
      ),
    ).toMatchObject({ ok: false, status: 0, stream: null });
  });

  test("handles unsuccessful HTTP responses and invalid envelopes", async () => {
    const failure = createOriginRequestService({
      nativeFetch: vi.fn(async () => new Response("", { status: 404 })),
      decodeApiTrackEnvelope: vi.fn(),
    });

    expect(
      await failure.fetchApiTrackWithBackoff(
        "https://academy.example/api",
        "same-origin",
        {},
        "topic",
      ),
    ).toMatchObject({ ok: false, status: 404, stream: null });

    const invalid = createOriginRequestService({
      nativeFetch: vi.fn(async () => new Response("invalid")),
      decodeApiTrackEnvelope: vi
        .fn()
        .mockResolvedValue({ validEnvelope: false, stream: null }),
    });

    expect(
      await invalid.fetchApiTrackWithBackoff(
        "https://academy.example/api",
        "same-origin",
        {},
        "topic",
      ),
    ).toMatchObject({ ok: false, status: 200, stream: null });
  });
});
