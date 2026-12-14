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
