import { externalRecord } from "../src/lib/security/external-values.ts";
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

const MAX_HOOK_FILES_TO_FORMAT = 20;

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
  values: Readonly<Record<string, unknown>>,
  keys: readonly string[],
): string | null {
  const matchingValue = keys
    .map((key) => values[key])
    .find((value): value is string => typeof value === "string");

  return matchingValue ?? null;
}

function commandFromArgs(toolArgs: unknown): string {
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
  return command
    .split(/[\r\n;&|]/u)
    .some((segment) => isDestructiveCommandSegment(segment));
}

function isDestructiveCommandSegment(segment: string): boolean {
  const words = segment.trim().split(/\s+/u).filter(Boolean);

  return words.some((word, wordIndex) => {
    const commandName = word.toLowerCase();

    const argumentsList = words
      .slice(wordIndex + 1)
      .map((argument) => argument.replace(/^['"]|['"]$/gu, "").toLowerCase());

    return (
      isDestructiveGitCommand(commandName, argumentsList) ||
      isDestructiveFileCommand(commandName, argumentsList)
    );
  });
}

function isDestructiveGitCommand(
  commandName: string,
  argumentsList: readonly string[],
): boolean {
  if (commandName !== "git") {
    return false;
  }

  const [subcommand, ...subcommandArguments] = argumentsList;

  if (subcommand === "reset") {
    return subcommandArguments.includes("--hard");
  }

  if (subcommand === "clean") {
    return subcommandArguments.some((argument) =>
      shortOptionLetters(argument).includes("f"),
    );
  }

  if (subcommand === "checkout") {
    return subcommandArguments.includes("--");
  }

  return subcommand === "restore";
}

function isDestructiveFileCommand(
  commandName: string,
  argumentsList: readonly string[],
): boolean {
  if (commandName === "rm" || commandName === "ri") {
    return hasRecursiveForceArguments(argumentsList);
  }

  if (commandName === "remove-item") {
    return (
      argumentsList.some((argument) =>
        isPowerShellSwitch(argument, "-recurse"),
      ) &&
      argumentsList.some((argument) => isPowerShellSwitch(argument, "-force"))
    );
  }

  if (commandName === "rmdir" || commandName === "rd") {
    return argumentsList[0] === "/s" && argumentsList[1] === "/q";
  }

  return (
    commandName === "del" &&
    argumentsList[0] === "/s" &&
    argumentsList[1] === "/q"
  );
}

function isPowerShellSwitch(argument: string, switchName: string): boolean {
  return argument === switchName || argument.startsWith(`${switchName}:`);
}

function hasRecursiveForceArguments(argumentsList: readonly string[]): boolean {
  const hasCombinedFlag = argumentsList.some((argument) => {
    const optionLetters = shortOptionLetters(argument);

    return optionLetters.includes("r") && optionLetters.includes("f");
  });

  const hasLongOptions =
    argumentsList.includes("--recursive") && argumentsList.includes("--force");

  return hasCombinedFlag || hasLongOptions;
}

function shortOptionLetters(argument: string): string {
  if (!argument.startsWith("-") || argument.startsWith("--")) {
    return "";
  }

  const optionLetters = argument.slice(1);

  const hasOnlyLetters = [...optionLetters].every(
    (letter) => letter >= "a" && letter <= "z",
  );

  return hasOnlyLetters ? optionLetters : "";
}

function pathValues(value: unknown): string[] {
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

function changedFilesFromArgs(toolArgs: unknown, root: string): string[] {
  return [
    ...new Set(
      pathValues(toolArgs)
        .map((filePath) => workspaceFile(filePath, root))
        .filter((filePath): filePath is string => filePath !== null),
    ),
  ].slice(0, MAX_HOOK_FILES_TO_FORMAT);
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

function preToolUseResponse(
  eventName: string | null,
  toolName: string | null,
  toolArgs: unknown,
): HookResponse | null {
  if (eventName !== "preToolUse" && eventName !== "PreToolUse") {
    return null;
  }

  const shellTool = /^(bash|powershell|Bash)$/i.test(toolName ?? "");
  const command = commandFromArgs(toolArgs);

  return shellTool && isDestructiveCommand(command)
    ? {
        permissionDecision: "deny",
        permissionDecisionReason:
          "This command can discard repository or filesystem data. Run it manually after reviewing its exact targets.",
      }
    : {};
}

function postToolUseResponse(
  eventRecord: Readonly<Record<string, unknown>>,
  toolName: string | null,
  toolArgs: unknown,
  format: FileFormatter,
): HookResponse {
  const isWriteTool =
    /^(edit|create|apply_patch|str_replace_editor|write_file)$/i.test(
      toolName ?? "",
    );

  if (!isWriteTool) {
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

function handleEvent(
  event: unknown,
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
  const preToolResponse = preToolUseResponse(eventName, toolName, toolArgs);

  if (preToolResponse !== null) {
    return preToolResponse;
  }

  if (eventName !== "postToolUse" && eventName !== "PostToolUse") {
    return {};
  }

  return postToolUseResponse(eventRecord, toolName, toolArgs, format);
}

function readEvent(): unknown {
  try {
    return JSON.parse(nodeFs.readFileSync(0, "utf8")) as unknown;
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
