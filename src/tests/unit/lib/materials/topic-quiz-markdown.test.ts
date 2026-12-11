import { test } from "vitest";
import assert from "node:assert/strict";
import {
  extractQuizMarkdown,
  formatQuizMarkdown,
} from "../../../../lib/materials/topic-quiz-markdown.ts";

test("should format top-level quiz payloads with passing grade, description, and options", () => {
  const markdown = extractQuizMarkdown(
    {
      name: "Ignored Lesson Name",
      quiz: {
        id: 1320,
        passing_grade: 70,
        description: "Verify your understanding of the core concepts.",
        questions: [
          {
            id: 601,
            question_type: "single_choice",
            statement: "What is the primary goal of structured citations?",
            options: [
              { id: 901, value: "Improve answer verifiability" },
              { id: 902, value: "Disable crawling" },
              { id: 903, value: "" },
            ],
          },
          {
            id: 602,
            statement: "",
            options: [{ id: 904, value: "Orphan option" }],
          },
          null,
        ],
      },
    },
    "Final Assessment",
  );

  assert.strictEqual(
    markdown,
    `${[
      "# Final Assessment",
      "Verify your understanding of the core concepts.",
      "Passing grade: 70%",
      "## 1. What is the primary goal of structured citations?",
      "- [ ] Improve answer verifiability\n- [ ] Disable crawling",
    ].join("\n\n")}\n`,
  );
});

test("should support nested lesson and post quizzes, string options, open questions, and fallback titles", () => {
  const fromLesson = extractQuizMarkdown({
    lesson: {
      quiz: {
        title: "Lesson Check",
        questions: [
          {
            prompt: "Which file exposes crawl directives?",
            choices: ["robots.txt", 42],
          },
          {
            text: "Summarize the trade-offs in two sentences.",
          },
        ],
      },
    },
  });

  assert.ok(fromLesson.startsWith("# Lesson Check\n\n"));
  assert.ok(fromLesson.includes("## 1. Which file exposes crawl directives?"));
  assert.ok(fromLesson.includes("- [ ] robots.txt"));

  assert.ok(
    fromLesson.includes("## 2. Summarize the trade-offs in two sentences."),
  );

  const fromPost = extractQuizMarkdown({
    post: {
      quiz: {
        questions: [
          { title: "Confirm completion?", answers: [{ label: "Yes" }] },
        ],
      },
    },
  });

  assert.ok(fromPost.startsWith("# Quiz\n\n## 1. Confirm completion?"));
  assert.ok(fromPost.includes("- [ ] Yes"));

  const directQuiz = extractQuizMarkdown({
    name: "Module Exam",
    questions: [{ statement: "Direct question?", options: [{ text: "True" }] }],
  });

  assert.ok(directQuiz.startsWith("# Module Exam\n\n## 1. Direct question?"));
  assert.ok(directQuiz.includes("- [ ] True"));
});

test("should return empty strings for invalid, missing, or empty quiz payloads", () => {
  assert.strictEqual(extractQuizMarkdown(null), "");
  assert.strictEqual(extractQuizMarkdown({ quiz: {} }), "");

  assert.strictEqual(
    extractQuizMarkdown({
      quiz: { questions: [{ statement: "   ", options: [] }] },
    }),
    "",
  );

  assert.strictEqual(
    formatQuizMarkdown({
      title: "Empty",
      questions: [{ statement: "\u0000", options: ["Hidden"] }],
    }),
    "",
  );
});
