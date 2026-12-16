import {
  externalRecord,
  type ExternalRecord,
} from "../security/external-values.ts";
import { sanitizeMarkdownText } from "./topic-markdown.ts";

export interface QuizQuestionInput {
  readonly statement: string;
  readonly options: readonly string[];
}

const QUESTION_STATEMENT_KEYS: readonly string[] = [
  "statement",
  "title",
  "text",
  "prompt",
];

const OPTION_TEXT_KEYS: readonly string[] = ["value", "text", "label", "title"];

function firstTextField(
  record: ExternalRecord,
  keys: readonly string[],
): string {
  for (const key of keys) {
    const rawValue = record[key];

    if (typeof rawValue === "string" && rawValue.trim()) {
      return rawValue.trim();
    }
  }

  return "";
}

function extractOptionText(rawOption: unknown): string {
  if (typeof rawOption === "string") {
    return rawOption.trim();
  }

  const optionRecord = externalRecord(rawOption);

  return optionRecord ? firstTextField(optionRecord, OPTION_TEXT_KEYS) : "";
}

function extractQuestion(rawQuestion: unknown): QuizQuestionInput | null {
  const questionRecord = externalRecord(rawQuestion);

  if (!questionRecord) {
    return null;
  }

  const statement = firstTextField(questionRecord, QUESTION_STATEMENT_KEYS);

  if (!statement) {
    return null;
  }

  const rawOptions =
    questionRecord.options ?? questionRecord.choices ?? questionRecord.answers;

  const options = Array.isArray(rawOptions)
    ? rawOptions.map(extractOptionText).filter(Boolean)
    : [];

  return Object.freeze({ statement, options: Object.freeze(options) });
}

function sanitizedQuestionEntry(
  entry: QuizQuestionInput,
): QuizQuestionInput | null {
  const statement = sanitizeMarkdownText(entry.statement);

  if (!statement) {
    return null;
  }

  const options = entry.options
    .map((option) => sanitizeMarkdownText(option))
    .filter(Boolean);

  return Object.freeze({ statement, options: Object.freeze(options) });
}

/**
 * Formats quiz metadata and structured questions into downloadable Markdown.
 */
export function formatQuizMarkdown(options: {
  readonly title?: string;
  readonly description?: string;
  readonly passingGrade?: number | null;
  readonly questions: readonly QuizQuestionInput[];
}): string {
  const cleanQuestions = options.questions
    .map(sanitizedQuestionEntry)
    .filter((entry): entry is QuizQuestionInput => entry !== null);

  if (!cleanQuestions.length) {
    return "";
  }

  const heading = sanitizeMarkdownText(options.title || "") || "Quiz";
  const description = sanitizeMarkdownText(options.description || "");
  const sections: string[] = [`# ${heading}`];

  if (description) {
    sections.push(description);
  }

  if (
    typeof options.passingGrade === "number" &&
    Number.isFinite(options.passingGrade)
  ) {
    sections.push(`Passing grade: ${options.passingGrade}%`);
  }

  for (const [index, question] of cleanQuestions.entries()) {
    sections.push(`## ${index + 1}. ${question.statement}`);

    if (question.options.length) {
      sections.push(
        question.options.map((option) => `- [ ] ${option}`).join("\n"),
      );
    }
  }

  return `${sections.join("\n\n")}\n`;
}

function findQuizRecord(root: ExternalRecord): ExternalRecord | null {
  const topicRecord = externalRecord(root.lesson);
  const post = externalRecord(root.post);

  const candidates = [
    externalRecord(root.quiz),
    externalRecord(topicRecord?.quiz),
    externalRecord(post?.quiz),
  ];

  for (const candidate of candidates) {
    if (candidate) {
      return candidate;
    }
  }

  return Array.isArray(root.questions) ? root : null;
}

/**
 * Extracts a structured quiz payload from a topic, post, or standalone quiz
 * object and renders it as Markdown, or returns an empty string when absent.
 */
export function extractQuizMarkdown(
  payload: unknown,
  fallbackTitle = "",
): string {
  const root = externalRecord(payload);
  const quizRecord = root ? findQuizRecord(root) : null;

  if (!root || !quizRecord || !Array.isArray(quizRecord.questions)) {
    return "";
  }

  const questions = quizRecord.questions
    .map(extractQuestion)
    .filter((entry): entry is QuizQuestionInput => entry !== null);

  const title =
    fallbackTitle.trim() ||
    firstTextField(quizRecord, ["title", "name"]) ||
    firstTextField(root, ["name", "title"]) ||
    "Quiz";

  const description = firstTextField(quizRecord, ["description"]);

  const passingGrade =
    typeof quizRecord.passing_grade === "number"
      ? quizRecord.passing_grade
      : null;

  return formatQuizMarkdown({ title, description, passingGrade, questions });
}
