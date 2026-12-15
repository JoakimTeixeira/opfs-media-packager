import {
  externalRecord,
  type ExternalValue,
} from "../src/lib/security/external-values.ts";
import { execFileSync } from "node:child_process";
import nodeFs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

interface HookResponse {
  readonly permissionDecision?: "deny";
  readonly permissionDecisionReason?: string;
  readonly additionalContext?: string;
}

type FileFormatter = (files: readonly string[], root: string) => string[];

const destructiveCommands = [
  /\bgit\s+reset\b[^\r\n;&|]*\s--hard(?:\s|$)/i,
  /\bgit\s+clean\b[^\r\n;&|]*\s-[a-z]*f[a-z]*(?:\s|$)/i,
  /\bgit\s+checkout\s+--(?:\s|$)/i,
  /\bgit\s+restore\b/i,
  /\brm\s+-[a-z]*r[a-z]*f[a-z]*(?:\s|$)/i,
  /\brm\s+-[a-z]*f[a-z]*r[a-z]*(?:\s|$)/i,
  /\brm\b[^\r\n;&|]*(?:--recursive\b[^\r\n;&|]*--force\b|--force\b[^\r\n;&|]*--recursive\b)/i,
  /\b(?:Remove-Item|ri)\b[^\r\n;&|]*(?:-Recurse\b[^\r\n;&|]*-Force\b|-Force\b[^\r\n;&|]*-Recurse\b)/i,
  /\b(?:rmdir|rd)\s+\/s\s+\/q\b/i,
  /\bdel\s+\/s\s+\/q\b/i,
];

const filePathKeys = new Set([
  "filePath",
  "file_path",
  "path",
  "targetPath",
  "target_path",
]);

const formatExtensions = new Set([
  ".cjs",
  ".css",
  ".html",
  ".js",
  ".json",
  ".md",
  ".mdx",
  ".mjs",
  ".scss",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml",
]);

const ignoredPathParts = new Set([
  ".git",
  "dist",
  "node_modules",
  "reports",
  "test-results",
  "vendor",
]);

function stringFromKeys(
  values: Readonly<Record<string, ExternalValue>>,
  keys: readonly string[],
): string | null {
  const matchingValue = keys
    .map((key) => values[key])
    .find((value): value is string => typeof value === "string");

  return matchingValue ?? null;
}

function commandFromArgs(toolArgs: ExternalValue): string {
  const argumentRecord = externalRecord(toolArgs);

  if (!argumentRecord) {
    return "";
  }

  return ["command", "script", "commandLine"]
    .map((key) => argumentRecord[key])
    .filter((value): value is string => typeof value === "string")
    .join("\n");
}

function isDestructiveCommand(command: string): boolean {
  return destructiveCommands.some((pattern) => pattern.test(command));
}

function pathValues(value: ExternalValue): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(pathValues);
  }

  const valueRecord = externalRecord(value);

  if (!valueRecord) {
    return [];
  }

  return Object.entries(valueRecord).flatMap(([key, child]) => [
    ...(filePathKeys.has(key) && typeof child === "string" ? [child] : []),
    ...pathValues(child),
  ]);
}

function workspaceFile(filePath: string, root: string): string | null {
  if (!formatExtensions.has(path.extname(filePath).toLowerCase())) {
    return null;
  }

  try {
    const realRoot = nodeFs.realpathSync(root);
    const realFile = nodeFs.realpathSync(path.resolve(root, filePath));
    const relativePath = path.relative(realRoot, realFile);
    const pathParts = relativePath.split(path.sep);

    const skillDirectories = [
      path.join(".agents", "skills"),
      path.join(".github", "skills"),
    ];

    const isSkillAsset = skillDirectories.some((directory) =>
      relativePath.startsWith(`${directory}${path.sep}`),
    );

    const isInsideRoot =
      relativePath &&
      relativePath !== ".." &&
      !relativePath.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relativePath);

    if (
      !isInsideRoot ||
      isSkillAsset ||
      pathParts.some((part) => ignoredPathParts.has(part))
    ) {
      return null;
    }

    return nodeFs.statSync(realFile).isFile() ? realFile : null;
  } catch {
    return null;
  }
}

function changedFilesFromArgs(toolArgs: ExternalValue, root: string): string[] {
  return [
    ...new Set(
      pathValues(toolArgs)
        .map((filePath) => workspaceFile(filePath, root))
        .filter((filePath): filePath is string => filePath !== null),
    ),
  ].slice(0, 20);
}

function formatFiles(files: readonly string[], root: string): string[] {
  const prettierCli = path.join(
    root,
    "node_modules",
    "prettier",
    "bin",
    "prettier.cjs",
  );

  if (!nodeFs.existsSync(prettierCli)) {
    return [...files];
  }

  return files.filter((file) => {
    try {
      execFileSync(process.execPath, [prettierCli, "--write", file], {
        cwd: root,
        stdio: "ignore",
      });

      return false;
    } catch {
      return true;
    }
  });
}

function handleEvent(
  event: ExternalValue,
  format: FileFormatter = formatFiles,
): HookResponse {
  const eventRecord = externalRecord(event);

  if (!eventRecord) {
    return {};
  }

  const eventName = stringFromKeys(eventRecord, [
    "hook_event_name",
    "hookEventName",
  ]);

  const toolName = stringFromKeys(eventRecord, ["tool_name", "toolName"]);
  const toolArgs = eventRecord.tool_input ?? eventRecord.toolArgs ?? {};

  if (eventName === "preToolUse" || eventName === "PreToolUse") {
    const shellTool = /^(bash|powershell|Bash)$/i.test(toolName ?? "");
    const command = commandFromArgs(toolArgs);

    if (!shellTool || !isDestructiveCommand(command)) {
      return {};
    }

    return {
      permissionDecision: "deny",
      permissionDecisionReason:
        "This command can discard repository or filesystem data. Run it manually after reviewing its exact targets.",
    };
  }

  const isEditEvent =
    eventName === "postToolUse" || eventName === "PostToolUse";

  const isWriteTool =
    /^(edit|create|apply_patch|str_replace_editor|write_file)$/i.test(
      toolName ?? "",
    );

  if (!isEditEvent || !isWriteTool) {
    return {};
  }

  const currentDirectory = stringFromKeys(eventRecord, ["cwd"]);
  const root = path.resolve(currentDirectory ?? process.cwd());
  const changedFiles = changedFilesFromArgs(toolArgs, root);

  if (changedFiles.length === 0) {
    return {};
  }

  const failedFiles = format(changedFiles, root);

  if (failedFiles.length === 0) {
    return {};
  }

  const paths = failedFiles.map((file) => path.relative(root, file)).join(", ");

  return {
    additionalContext: `Prettier could not format ${paths}. Run npm run format:check and resolve the reported issues.`,
  };
}

function readEvent(): ExternalValue | null {
  try {
    return JSON.parse(nodeFs.readFileSync(0, "utf8")) as ExternalValue;
  } catch {
    return null;
  }
}

function run(): void {
  const event = readEvent();

  const output: HookResponse =
    event === null
      ? {
          permissionDecision: "deny",
          permissionDecisionReason:
            "The hook input could not be validated. Review the tool call manually.",
        }
      : handleEvent(event);

  process.stdout.write(JSON.stringify(output));
}

const scriptPath = process.argv[1];

if (scriptPath && fileURLToPath(import.meta.url) === path.resolve(scriptPath)) {
  run();
}

export { changedFilesFromArgs, handleEvent, isDestructiveCommand };
