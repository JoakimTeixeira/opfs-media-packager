import stylistic from "@stylistic/eslint-plugin";
import prettierConfig from "eslint-config-prettier";
import sonarjs from "eslint-plugin-sonarjs";
import tseslint from "typescript-eslint";

const MAX_NESTING_DEPTH = 3;
const MAX_COGNITIVE_COMPLEXITY = 15;
const MAX_FUNCTION_COMPLEXITY = 12;

const paddingLineRules = Object.freeze([
  { blankLine: "always", prev: "import", next: "*" },
  { blankLine: "any", prev: "import", next: "import" },
  { blankLine: "always", prev: ["function", "interface", "type"], next: "*" },
  { blankLine: "always", prev: "*", next: ["function", "interface", "type"] },
  { blankLine: "always", prev: "const", next: "*" },
  { blankLine: "any", prev: "const", next: "const" },
  { blankLine: "always", prev: "multiline-const", next: "*" },
  { blankLine: "always", prev: "*", next: "multiline-const" },
  { blankLine: "always", prev: "multiline-block-like", next: "*" },
  { blankLine: "always", prev: "*", next: "multiline-block-like" },
  { blankLine: "always", prev: "multiline-expression", next: "*" },
  { blankLine: "always", prev: "*", next: "multiline-expression" },
  { blankLine: "always", prev: "*", next: "return" },
]);

const restrictedSyntaxRules = Object.freeze([
  {
    selector: "VariableDeclaration[kind='let']",
    message:
      "Avoid let; use const and immutable/declarative transforms instead.",
  },
  {
    selector: "IfStatement[alternate.type]",
    message: "Avoid else. Use a guard clause or extract a focused function.",
  },
]);

const sharedBestPracticeRules = Object.freeze({
  // Project best practices: immutability, Object Calisthenics, low cognitive complexity
  eqeqeq: ["error", "always"],
  "id-denylist": [
    "error",
    "abs",
    "arr",
    "btn",
    "buf",
    "cb",
    "cfg",
    "ch",
    "chr",
    "ctx",
    "dir",
    "el",
    "elem",
    "err",
    "ext",
    "ff",
    "fn",
    "idx",
    "img",
    "len",
    "msg",
    "num",
    "obj",
    "out",
    "ref",
    "req",
    "res",
    "str",
    "tmp",
    "val",
    "win",
  ],
  "id-length": [
    "error",
    {
      min: 3,
      properties: "never",
      exceptions: ["id", "_"],
    },
  ],
  "max-depth": ["error", MAX_NESTING_DEPTH],
  "no-constant-binary-expression": "error",
  "no-duplicate-imports": "error",
  "no-else-return": ["error", { allowElseIf: false }],
  "no-implicit-coercion": "error",
  "no-nested-ternary": "error",
  "no-param-reassign": "error",
  "no-restricted-syntax": [
    "error",
    ...restrictedSyntaxRules,
    {
      selector: "TSAnyKeyword",
      message:
        "Use unknown at dynamic data boundaries or a concrete type for internal values.",
    },
  ],
  "no-self-compare": "error",
  "no-unneeded-ternary": "error",
  "no-unreachable-loop": "error",
  "no-unused-expressions": "error",
  "no-useless-catch": "error",
  "no-useless-concat": "error",
  "no-useless-rename": "error",
  "no-useless-return": "error",
  "no-var": "error",
  "object-shorthand": "error",
  "prefer-const": "error",
  "prefer-template": "error",
  // SonarJS: cognitive complexity, intra-file duplication, and dead-store checks
  "sonarjs/cognitive-complexity": ["error", MAX_COGNITIVE_COMPLEXITY],
  "sonarjs/no-all-duplicated-branches": "error",
  "sonarjs/no-collapsible-if": "error",
  "sonarjs/no-dead-store": "error",
  "sonarjs/no-duplicated-branches": "error",
  "sonarjs/no-identical-expressions": "error",
  "sonarjs/no-identical-functions": "error",
  "sonarjs/no-inverted-boolean-check": "error",
  "sonarjs/no-redundant-boolean": "error",
  "sonarjs/no-redundant-jump": "error",
  "sonarjs/no-unused-collection": "error",
  "sonarjs/prefer-immediate-return": "error",
  "sonarjs/prefer-single-boolean-return": "error",
  // Stylistic spacing alongside Prettier to prevent dense code walls
  "@stylistic/padding-line-between-statements": ["error", ...paddingLineRules],
});

export default [
  {
    ignores: [
      "coverage/**",
      "dist/**",
      "node_modules/**",
      "vendor/**",
      "reports/**",
      "test-results/**",
      ".stryker-tmp/**",
      ".github/skills/**",
    ],
  },
  ...tseslint.configs.recommended.map((config) => ({
    ...config,
    files: ["**/*.ts"],
  })),
  {
    files: ["src/tests/**/*.ts"],
    rules: {
      "sonarjs/no-skipped-tests": "error",
      "sonarjs/no-exclusive-tests": "error",
      "sonarjs/no-duplicate-test-title": "error",
      "sonarjs/no-empty-test-title": "error",
      "sonarjs/no-empty-test-file": "error",
      "sonarjs/no-empty-parameterized-test-dataset": "error",
      "sonarjs/no-fixed-wait-in-tests": "error",
      "sonarjs/no-networkidle-wait": "error",
      "sonarjs/async-test-assertions": "error",
      "sonarjs/no-duplicate-parameterized-test-case": "error",
    },
  },
  {
    files: ["**/*.ts"],
    plugins: { "@stylistic": stylistic, sonarjs },
    rules: {
      ...sharedBestPracticeRules,
      "no-shadow": "off",
      "@typescript-eslint/no-shadow": "error",
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
    },
  },
  {
    files: ["src/lib/**/*.ts"],
    rules: {
      complexity: ["error", MAX_FUNCTION_COMPLEXITY],
    },
  },
  {
    files: ["src/tests/**/*.ts", "scripts/**/*.ts"],
    rules: {
      "sonarjs/no-identical-functions": "off",
    },
  },
  {
    files: ["**/*.ts"],
    rules: {
      "max-lines": ["error", { max: 400 }],
    },
  },
  {
    files: ["**/*.test.ts", "**/*.spec.ts"],
    rules: {
      complexity: "off",
    },
  },
  // Disables ESLint rules that conflict with Prettier formatting
  prettierConfig,
  // Require braces for every control structure, including single-line bodies
  {
    files: ["**/*.ts"],
    rules: {
      curly: ["error", "all"],
    },
  },
];
