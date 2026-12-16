export class SonarQualityGateFailedError extends Error {
  constructor() {
    super("SonarQube quality gate status is ERROR.");
    this.name = "SonarQualityGateFailedError";
  }
}

export class SonarFindingsError extends Error {
  constructor() {
    super(
      "Resolve SonarQube issues and review security hotspots before committing.",
    );

    this.name = "SonarFindingsError";
  }
}
