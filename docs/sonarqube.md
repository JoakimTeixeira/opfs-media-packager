# SonarQube analysis

The README quality gate badge is published by GitHub CI from `sonar/quality-gate-badge.json`. A confirmed local gate result updates the record to `OK` or `ERROR`. Scanner and connection errors without a confirmed gate result leave the previous record unchanged. The pre-commit hook also requires zero unresolved issues and no pending security hotspots. The published badge describes the committed local result. GitHub CI publishes badges after successful checks, so a failed run leaves the previous published badge visible. Coverage values come from the GitHub CI test run.

SonarQube measures extension source coverage across `src`, including browser entry points. Tooling scripts under `scripts` are excluded from product coverage. SonarQube coverage combines covered lines and conditions. The quality gate requires at least 80% overall coverage and 80% coverage on new code. The README coverage badge publishes the overall percentage from the last confirmed local SonarQube analysis. The GitHub test job independently requires at least 80% combined line and branch coverage from Vitest. Browser tests run separately and do not contribute to Vitest coverage.

SonarQube scans the extension source for code defects, security risks, and maintainability issues. ESLint runs the project's SonarJS rules during `npm run lint`. The full scan imports ESLint's JSON report, so both analyzers' findings appear in the same SonarQube project.

## Start the local server

The repository includes a Docker Compose service for a local SonarQube Community Build. Its embedded database suits local analysis and is not configured for production use. Starting the service also initializes its local administrator account, creates a scanner token, and stores both secrets under the ignored `.sonarqube/` directory.

```powershell
npm run sonar:server:start
```

On the first start, the setup changes the initial `admin` password to a random value and saves it in `.sonarqube/admin-password`. It creates a local user token and saves it in `.sonarqube/token`. Later starts reuse a valid saved token and replace it if the token becomes invalid. The scanner reads the saved token automatically, so local static analysis works without copying credentials into source files, `.env`, or terminal history. Git ignores the `.sonarqube/` directory.

| Local file                  | Contents                                                       | When the setup writes it                                          |
| --------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------- |
| `.sonarqube/admin-password` | Random password for the local `admin` account.                 | When setup changes the initial password.                          |
| `.sonarqube/token`          | SonarQube user token used by the scanner and results reporter. | On first token creation, or when setup replaces an invalid token. |

Both files are relative to the repository root. The `.sonarqube/` directory is ignored by Git and is not shared with the separate `process-management-system` repository.

The generated credentials belong to this repository's SonarQube Docker volume. Set `SONAR_ADMIN_PASSWORD` in the current shell when reusing an existing server whose administrator password is known. If the server has a different unknown password and no saved `.sonarqube/admin-password`, setup stops with recovery guidance. Setup preserves the Docker volume and its analysis history.

The repository config points the scanner to `http://localhost:9000`. Set `SONAR_HOST_URL` in the current shell when the local server uses another address. Set `SONAR_TOKEN` to use an externally managed token, such as a hosted server token stored in a continuous integration secret store.

Run the status and stop commands to manage the local service:

```powershell
npm run sonar:server:status
npm run sonar:server:stop
```

## TypeScript quality profile

The local SonarQube project uses the `OPFS Media Packager TypeScript` quality profile. A quality profile is the set of rules SonarQube applies when it analyzes a language. This profile inherits general TypeScript checks from `Sonar way core` and adds applicable TypeScript checks. It excludes checks for frameworks and libraries this extension does not use, along with style rules that conflict with the repository's ESLint or Prettier settings.

The profile keeps TypeScript rules such as optional chaining, `findLast`, safe string construction, and avoiding needless array copies. It sets arrow-function formatting to match Prettier and sets the complexity threshold to match ESLint. It also leaves loops free to use multiple clear `continue` statements when a parser must skip several kinds of input.

The profile skips the copyright-header rule because the repository has no approved file-header format. It also skips Sonar's warning about waiting inside loops when each step depends on the previous one. Track scans navigate one page at a time, and slide capture reads slides in order, so running these steps in parallel could inspect the wrong page or miss a slide. The profile does not change the built-in profile or other projects on the server.

The local server stores quality profiles separately from the repository. On first setup, `npm run sonar:server:start` restores the XML backup when the project profile is missing. The setup then makes `OPFS Media Packager TypeScript` a child of `Sonar way core`, so newly activated parent rules and rule updates flow into the project profile. The setup deactivates a fixed list of rules for frameworks, test libraries, and cloud services the extension does not use. New parent rules are inherited unless the project adds them to that explicit exclusion list.

The XML backup seeds project-specific rule activations and parameter choices on a fresh server. It does not carry the inheritance relationship, so the setup creates that relationship through SonarQube's profile API. Existing profiles are migrated to inherit from `Sonar way core` when the setup runs. The same setup also creates the `OPFS Media Packager` quality gate when missing, configures its new-code conditions, and assigns both the profile and gate to the `opfs-media-packager` project. SonarSource recommends extending a built-in profile to receive new rules and rule updates automatically. See [profile inheritance](https://docs.sonarsource.com/sonarqube-community-build/quality-standards-administration/managing-quality-profiles/understanding-quality-profiles) and [profile backup and restore](https://docs.sonarsource.com/sonarqube-community-build/quality-standards-administration/managing-quality-profiles/creating-a-quality-profile#importing-a-quality-profile-from-another-sonarqube-instance).

## Run an analysis

The scan command runs the unit, integration, contract, and architecture tests with coverage before it starts SonarQube. Vitest writes a fresh LCOV report to `coverage/lcov.info`, and SonarQube reads it while analyzing the TypeScript modules that the project measures for coverage. A failed test or coverage threshold stops the scan before analysis begins.

```powershell
npm run sonar:scan
```

After coverage passes, the scan command creates an ESLint report at `reports/sonarqube/eslint-report.json` for `src` and `scripts`. SonarQube reads `sonar-project.properties` to analyze extension source, project scripts, selected root configuration files, and the checked-in quality profile. The configuration excludes generated files, identifies tests, and imports the ESLint report and fresh LCOV coverage. Coverage remains measured for the application code selected by `sonar.coverage.exclusions`.

The scanner waits for SonarQube to calculate the project quality gate. After analysis, the command prints the gate status, open issues, and security hotspots awaiting review, including when the scanner reports a failed gate. It exits with an error when the scan, gate, or results request fails. `npm run sonar:scan` requires a reachable SonarQube server and either the local token generated by `npm run sonar:server:start` or an explicit `SONAR_TOKEN`.

## Stop the server

```powershell
npm run sonar:server:stop
```

Stopping the service preserves its local analysis data in Docker volumes. SonarQube analysis remains optional for GitHub Actions until the repository is connected to a hosted SonarQube Server project with a token in the repository's encrypted secrets.
