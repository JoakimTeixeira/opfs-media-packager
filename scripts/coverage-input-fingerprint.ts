import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

async function sourceFiles(root: string, directory: string): Promise<string[]> {
  const entries = await readdir(path.join(root, directory), {
    withFileTypes: true,
  });

  const files = await Promise.all(
    entries.map(async (entry) => {
      const relative = path.posix.join(directory, entry.name);

      if (entry.isDirectory()) {
        return sourceFiles(root, relative);
      }

      return entry.isFile() && entry.name.endsWith(".ts") ? [relative] : [];
    }),
  );

  return files.flat();
}

export async function coverageInputFingerprint(root: string): Promise<string> {
  const files = [
    ...(await sourceFiles(root, "src")),
    ...(await sourceFiles(root, "scripts")),
    "vitest.config.ts",
    "tsconfig.json",
    "package-lock.json",
  ].sort((first, second) => first.localeCompare(second, "en"));

  const hash = createHash("sha256");

  for (const file of files) {
    const content = await readFile(path.join(root, file), "utf8");

    hash.update(JSON.stringify([file, content.replaceAll("\r\n", "\n")]));
  }

  return hash.digest("hex");
}
