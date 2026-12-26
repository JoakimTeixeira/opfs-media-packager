const projectFormat = (parsed) => {
  const lines = parsed.raw
    .split(/\r?\n/)
    .filter((line) => !line.startsWith("#"));
  const [title = "", separator = "", ...description] = lines;
  const bullets = description.filter((line) => /^- \S/.test(line));
  const codeMarker = String.fromCharCode(96);
  const hasCodeReference = bullets.some(
    (line) => line.split(codeMarker).length >= 3,
  );
  const codeReferencesAreBalanced = description.every(
    (line) => (line.split(codeMarker).length - 1) % 2 === 0,
  );
  const valid =
    /^[A-Z].*\S$/.test(title) &&
    !/[.!?]$/.test(title) &&
    separator === "" &&
    bullets.length >= 2 &&
    bullets.length <= 6 &&
    hasCodeReference &&
    codeReferencesAreBalanced &&
    description[0] === bullets[0] &&
    description.every((line) => !line || /^- \S|^ {2}\S/.test(line));

  return [
    valid,
    "Use a capitalized title and 2 to 6 bullets. Explain the motivation first and format code references with inline backticks.",
  ];
};

export default {
  defaultIgnores: false,
  parserPreset: {
    parserOpts: {
      headerPattern: /^(.*)$/,
      headerCorrespondence: ["subject"],
    },
  },
  plugins: [{ rules: { "project-format": projectFormat } }],
  rules: {
    "header-max-length": [2, "always", 100],
    "project-format": [2, "always"],
  },
};
