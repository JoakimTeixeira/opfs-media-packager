import { test } from "vitest";
import assert from "node:assert/strict";
import {
  collectOtherTopicStreamKeys,
  isDuplicateDocumentsForOtherTopic,
  isDuplicateStreamForOtherTopic,
  isMismatchedTopicMarkdownTitle,
  type DiscoveredTopicIdentity,
} from "../../../../lib/track/track-uniqueness.ts";

test("collectOtherTopicStreamKeys collects playable primary and extra keys from other topics only", () => {
  const discovered: readonly DiscoveredTopicIdentity[] = [
    {
      topicIndex: 0,
      key: "hls-topic-1-1",
      url: "https://cdn.example.test/topic-1-1/master.m3u8",
      extraVideos: [
        {
          key: "hls-topic-1-1-extra",
          url: "https://cdn.example.test/topic-1-1-extra/master.m3u8",
        },
        { key: "extra-no-url", url: "" },
        { key: "", url: "https://cdn.example.test/missing-key.m3u8" },
      ],
    },
    {
      topicIndex: 1,
      key: "docs:1",
      url: "",
    },
    {
      topicIndex: 2,
      key: "",
      url: "https://cdn.example.test/missing-primary-key.m3u8",
    },
    {
      topicIndex: 4,
      key: "hls-topic-2-3",
      url: "https://cdn.example.test/topic-2-3/master.m3u8",
    },
  ];

  const excludedForTarget = collectOtherTopicStreamKeys(discovered, 4);

  assert.equal(excludedForTarget.has("hls-topic-1-1"), true);
  assert.equal(excludedForTarget.has("hls-topic-1-1-extra"), true);
  assert.equal(excludedForTarget.has("hls-topic-2-3"), false);
  assert.equal(excludedForTarget.has("docs:1"), false);
  assert.equal(excludedForTarget.has("extra-no-url"), false);
  assert.equal(excludedForTarget.has(""), false);
  assert.equal(excludedForTarget.size, 2);
});

test("isDuplicateStreamForOtherTopic rejects streams owned by another topic but allows own or empty streams", () => {
  const discovered: readonly DiscoveredTopicIdentity[] = [
    {
      topicIndex: 0,
      key: "hls-topic-1-1",
      url: "https://cdn.example.test/topic-1-1/master.m3u8",
    },
    {
      topicIndex: 4,
      key: "hls-topic-2-3",
      url: "https://cdn.example.test/topic-2-3/master.m3u8",
    },
  ];

  assert.equal(
    isDuplicateStreamForOtherTopic(discovered, 4, {
      key: "hls-topic-1-1",
      url: "https://cdn.example.test/topic-1-1/master.m3u8",
    }),
    true,
  );

  assert.equal(
    isDuplicateStreamForOtherTopic(discovered, 4, {
      key: "hls-topic-2-3",
      url: "https://cdn.example.test/topic-2-3/master.m3u8",
    }),
    false,
  );

  assert.equal(
    isDuplicateStreamForOtherTopic(discovered, 4, {
      key: "hls-topic-1-1",
      url: "",
    }),
    false,
  );

  assert.equal(
    isDuplicateStreamForOtherTopic(discovered, 4, {
      key: "",
      url: "https://cdn.example.test/unnamed.m3u8",
    }),
    false,
  );
});

test("isDuplicateDocumentsForOtherTopic detects duplicate non-trivial markdown while ignoring short or own notes", () => {
  const exactThirtyNine = "A".repeat(39);
  const exactForty = "B".repeat(40);
  const longNote = "Detailed workshop architecture notes and references.";

  const discovered: readonly DiscoveredTopicIdentity[] = [
    {
      topicIndex: 0,
      key: "hls-topic-1-1",
      url: "https://cdn.example.test/topic-1-1/master.m3u8",
      documents: { markdown: `  ${longNote}\n` },
    },
    {
      topicIndex: 1,
      key: "hls-topic-1-2",
      url: "https://cdn.example.test/topic-1-2/master.m3u8",
      documents: { markdown: exactThirtyNine },
    },
    {
      topicIndex: 2,
      key: "hls-topic-2-1",
      url: "https://cdn.example.test/topic-2-1/master.m3u8",
      documents: { markdown: exactForty },
    },
    {
      topicIndex: 3,
      key: "hls-topic-2-2",
      url: "https://cdn.example.test/topic-2-2/master.m3u8",
    },
  ];

  assert.equal(
    isDuplicateDocumentsForOtherTopic(discovered, 4, {
      markdown: `${longNote}   `,
    }),
    true,
  );

  assert.equal(
    isDuplicateDocumentsForOtherTopic(discovered, 0, {
      markdown: longNote,
    }),
    false,
  );

  assert.equal(
    isDuplicateDocumentsForOtherTopic(discovered, 4, {
      markdown: exactThirtyNine,
    }),
    false,
  );

  assert.equal(
    isDuplicateDocumentsForOtherTopic(discovered, 4, {
      markdown: exactForty,
    }),
    true,
  );

  assert.equal(
    isDuplicateDocumentsForOtherTopic(discovered, 4, {
      markdown: " ".repeat(60),
    }),
    false,
  );

  assert.equal(isDuplicateDocumentsForOtherTopic(discovered, 4, {}), false);
  assert.equal(isDuplicateDocumentsForOtherTopic(discovered, 4, null), false);
});

test("isMismatchedTopicMarkdownTitle detects headings belonging to a different video while allowing matching or generic titles", () => {
  assert.equal(
    isMismatchedTopicMarkdownTitle("A B", {
      markdown: "# A Different Heading\n\nNotes.",
    }),
    false,
  );

  assert.equal(
    isMismatchedTopicMarkdownTitle(
      "2.3 Subagent, Multi Agent and Agent Teams",
      {
        markdown: "# Fluxos Subagent, Multi Agent e times de Agentes\n\nNotas.",
      },
    ),
    false,
  );

  assert.equal(
    isMismatchedTopicMarkdownTitle("1.1 O que vai ser construído", {
      markdown: "# 1.1 O que vai ser construido #\n\nConteudo.",
    }),
    false,
  );

  assert.equal(
    isMismatchedTopicMarkdownTitle("2.2 Aula Somente Nota", {
      markdown: "# Nota da aula\n\nDetalhes.",
    }),
    false,
  );

  assert.equal(
    isMismatchedTopicMarkdownTitle(
      "2.3 Subagent, Multi Agent and Agent Teams",
      {
        markdown: "# Spec Driven Architecture and MCP Rules\n\nConteudo 1.1.",
      },
    ),
    true,
  );

  assert.equal(
    isMismatchedTopicMarkdownTitle(
      "2.3 Subagent, Multi Agent and Agent Teams",
      {
        markdown: "## Referências\n\n- Link",
      },
    ),
    false,
  );

  assert.equal(
    isMismatchedTopicMarkdownTitle("Detected HLS manifest", {
      markdown: "# Spec Driven Architecture and MCP Rules\n",
    }),
    false,
  );

  assert.equal(isMismatchedTopicMarkdownTitle("2.3 Topic", null), false);
});
