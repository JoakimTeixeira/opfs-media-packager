import { repositoryRoot } from "../support/repository.ts";
import { test, assert } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import tsCompiler from "typescript";

const sourceRoot = new URL("src/", repositoryRoot);
const libraryRoot = new URL("lib/", sourceRoot);
const testRoot = new URL("tests/", sourceRoot);

const pureRuleFiles = [
  "src/lib/track/track-queue-policy.ts",
  "src/lib/shared/filename.ts",
  "src/lib/media/hls-master.ts",
  "src/lib/downloads/large-file-remux.ts",
  "src/lib/security/security.ts",
  "src/lib/downloads/segments.ts",
  "src/lib/media/stream-identity.ts",
];

/** Returns the literal name used to access a global property. */
function globalMemberName(
  node:
    tsCompiler.PropertyAccessExpression | tsCompiler.ElementAccessExpression,
): string {
  if (tsCompiler.isPropertyAccessExpression(node)) {
    return node.name.text;
  }

  if (
    node.argumentExpression &&
    tsCompiler.isStringLiteral(node.argumentExpression)
  ) {
    return node.argumentExpression.text;
  }

  return "";
}

/** Finds direct browser-global access in a TypeScript source file. */
function browserGlobalAccess(source: string): readonly string[] {
  const sourceFile = tsCompiler.createSourceFile(
    "rules.ts",
    source,
    tsCompiler.ScriptTarget.Latest,
    true,
  );

  const violations: string[] = [];

  const visit = (node: tsCompiler.Node): void => {
    if (
      tsCompiler.isPropertyAccessExpression(node) ||
      tsCompiler.isElementAccessExpression(node)
    ) {
      const receiver = node.expression;

      if (
        tsCompiler.isIdentifier(receiver) &&
        ["chrome", "window", "document"].includes(receiver.text)
      ) {
        violations.push(receiver.text);
      }

      if (tsCompiler.isIdentifier(receiver) && receiver.text === "globalThis") {
        const member = globalMemberName(node);

        if (["chrome", "window", "document"].includes(member)) {
          violations.push(member);
        }
      }
    }

    tsCompiler.forEachChild(node, visit);
  };

  visit(sourceFile);

  return violations;
}

test("should detect browser-global access without matching comments or strings", () => {
  assert.deepStrictEqual(
    browserGlobalAccess(
      "chrome.tabs.query({}); window.location.href; document.title;",
    ),
    ["chrome", "window", "document"],
  );

  assert.deepStrictEqual(
    browserGlobalAccess('const note = "chrome.tabs";'),
    [],
  );

  assert.deepStrictEqual(
    browserGlobalAccess(
      'chrome["tabs"]; globalThis.chrome; globalThis["document"];',
    ),
    ["chrome", "chrome", "document"],
  );
});

test("should keep selected reusable rules free of direct browser-global access", async () => {
  for (const path of pureRuleFiles) {
    const source = await readFile(new URL(path, repositoryRoot), "utf8");

    assert.deepStrictEqual(browserGlobalAccess(source), [], path);
  }
}, 20000);

function localImports(source: string): readonly string[] {
  const file = tsCompiler.createSourceFile(
    "source.ts",
    source,
    tsCompiler.ScriptTarget.Latest,
    true,
  );

  const imports: string[] = [];

  const visit = (node: tsCompiler.Node): void => {
    if (
      (tsCompiler.isImportDeclaration(node) ||
        tsCompiler.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      tsCompiler.isStringLiteral(node.moduleSpecifier)
    ) {
      imports.push(node.moduleSpecifier.text);
    }

    if (
      tsCompiler.isCallExpression(node) &&
      node.expression.kind === tsCompiler.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      tsCompiler.isStringLiteral(node.arguments[0])
    ) {
      imports.push(node.arguments[0].text);
    }

    tsCompiler.forEachChild(node, visit);
  };

  visit(file);

  return imports.filter((specifier) => /^\.\.?\//.test(specifier));
}

async function productionImports(root: URL): Promise<
  readonly {
    readonly source: URL;
    readonly target: URL;
  }[]
> {
  const files = (await readdir(root, { recursive: true }))
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => name.endsWith(".ts") && !name.startsWith("tests/"));

  assert.ok(
    files.length > 0,
    `No production modules found in ${root.pathname}`,
  );

  const imports = await Promise.all(
    files.map(async (name) => {
      const source = new URL(name, root);
      const code = await readFile(source, "utf8");

      return localImports(code).map((specifier) => ({
        source,
        target: new URL(specifier, source),
      }));
    }),
  );

  return imports.flat();
}

const productionModuleImports = productionImports(sourceRoot);

test("should keep production modules independent of test support", async () => {
  for (const { source, target } of await productionModuleImports) {
    assert.ok(
      !target.href.startsWith(testRoot.href),
      `${source.pathname} imports ${target.pathname}`,
    );
  }
}, 20000);

test("should keep reusable modules independent of extension entry points", async () => {
  const entryPoints = new Set(
    ["app", "background", "content", "track", "popup", "page-track-probe"].map(
      (name) => new URL(`${name}.ts`, sourceRoot).href,
    ),
  );

  for (const { source, target } of (await productionModuleImports).filter(
    ({ source: moduleSource }) =>
      moduleSource.href.startsWith(libraryRoot.href),
  )) {
    assert.ok(
      !entryPoints.has(target.href),
      `${source.pathname} imports ${target.pathname}`,
    );
  }
});
