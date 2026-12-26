// @vitest-environment node

import { createApiTrackDecoder } from "../../../page-track-probe/api-track-decoder.ts";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

beforeEach(() => {
  vi.stubGlobal("location", new URL("https://extension.example"));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function compressedEnvelope(payload: unknown): Promise<string> {
  const compressed = await new Response(
    new Blob([JSON.stringify(payload)])
      .stream()
      .pipeThrough(new CompressionStream("deflate")),
  ).arrayBuffer();

  const binary = String.fromCharCode(...new Uint8Array(compressed));

  return JSON.stringify({ content: btoa(binary) });
}

test("should cache a recognized video stream decoded from a Track response", async () => {
  const cachedStreamsById = new Map();
  const { decodeApiTrackEnvelope } = createApiTrackDecoder(cachedStreamsById);

  const response = await compressedEnvelope({
    url: "https://media.example/lesson",
    tipo: 7,
  });

  const result = await decodeApiTrackEnvelope(response, "topic-42");

  expect(result.validEnvelope).toBe(true);
  expect(result.stream?.url).toBe("https://media.example/lesson");
  expect(cachedStreamsById.get("topic-42")).toEqual(result.stream);
});

test("should ignore an unrelated URL in a decoded Track response", async () => {
  const { decodeApiTrackEnvelope } = createApiTrackDecoder(new Map());

  const response = await compressedEnvelope({
    url: "https://content.example/article",
    tipo: 3,
  });

  const result = await decodeApiTrackEnvelope(response);

  expect(result).toEqual({ validEnvelope: true, stream: null });
});

test("should retain documents from a decoded Track topic without video", async () => {
  const cachedStreamsById = new Map();
  const { decodeApiTrackEnvelope } = createApiTrackDecoder(cachedStreamsById);

  const response = await compressedEnvelope({
    nome: "Reading notes",
    body_html: "<p>Example Topic notes.</p>",
  });

  const result = await decodeApiTrackEnvelope(response, "42");

  expect(result.validEnvelope).toBe(true);
  expect(result.stream?.documents?.markdown).toContain("Example Topic notes.");
  expect(cachedStreamsById.get("42")).toEqual(result.stream);
});

test("should reject a malformed compressed Track response", async () => {
  const { decodeApiTrackEnvelope } = createApiTrackDecoder(new Map());

  await expect(decodeApiTrackEnvelope("not-json")).resolves.toEqual({
    validEnvelope: false,
    stream: null,
  });
});
