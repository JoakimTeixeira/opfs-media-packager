// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import type { TopicFileAsset } from "../../../lib/materials/topic-assets.ts";
import { fetchDocumentFile } from "../../../app/document-fetch.ts";

afterEach(() => vi.unstubAllGlobals());

test("should reject an HTML error page returned for a PDF document", async () => {
  const fetchRequest = vi.fn(
    async () =>
      new Response("<!doctype html><title>Unavailable</title>", {
        headers: { "content-type": "application/pdf" },
      }),
  );

  vi.stubGlobal("fetch", fetchRequest);

  await expect(
    fetchDocumentFile(
      {
        kind: "pdf",
        url: "https://materials.example.test/handout.pdf",
        filename: "handout.pdf",
      },
      new AbortController().signal,
    ),
  ).rejects.toThrow("Invalid pdf document payload.");

  expect(fetchRequest).toHaveBeenCalledTimes(1);
});

test("should try a fallback document after the primary response fails validation", async () => {
  const fetchRequest = vi
    .fn()
    .mockResolvedValueOnce(
      new Response("<!doctype html><title>Unavailable</title>", {
        headers: { "content-type": "text/html" },
      }),
    )
    .mockResolvedValueOnce(
      new Response("%PDF-1.7\ncontent", {
        headers: { "content-type": "application/pdf" },
      }),
    );

  vi.stubGlobal("fetch", fetchRequest);

  const asset: TopicFileAsset = {
    kind: "pdf",
    url: "https://materials.example.test/primary.pdf",
    fallbackUrl: "https://backup.example.test/handout.pdf",
    filename: "handout.pdf",
  };

  const documentFile = await fetchDocumentFile(
    asset,
    new AbortController().signal,
  );

  expect(Array.from(documentFile.bytes)).toEqual(
    Array.from(new TextEncoder().encode("%PDF-1.7\ncontent")),
  );

  expect(documentFile.contentType).toBe("application/pdf");

  expect(fetchRequest).toHaveBeenCalledTimes(2);
  expect(fetchRequest.mock.calls[0]?.[0]).toBe(asset.url);
  expect(fetchRequest.mock.calls[1]?.[0]).toBe(asset.fallbackUrl);
});

test("should refuse unsafe document addresses before making a request", async () => {
  const fetchRequest = vi.fn();

  vi.stubGlobal("fetch", fetchRequest);

  await expect(
    fetchDocumentFile(
      {
        kind: "image",
        url: "javascript:alert(1)",
        filename: "diagram.png",
      },
      new AbortController().signal,
    ),
  ).rejects.toThrow("Unsafe document URL.");

  expect(fetchRequest).not.toHaveBeenCalled();
});
