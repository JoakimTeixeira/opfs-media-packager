# SonarQube analysis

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

The server stores active quality profiles separately from the repository. When `npm run sonar:server:start` starts the local server, it restores this XML profile if it is missing and assigns it to the `opfs-media-packager` project. This setup also creates the `OPFS Media Packager` quality gate when missing, configures its new-code conditions, and assigns it to the project. The profile backup does not synchronize changes to a profile that already exists, and the profile does not inherit future updates from `Sonar way core`. For another SonarQube instance, use **Quality Profiles → Restore** and assign the restored profile to the project. See [SonarQube's profile backup and restore instructions](https://docs.sonarsource.com/sonarqube-server/quality-standards-administration/managing-quality-profiles/creating-a-quality-profile#importing-a-quality-profile-from-another-sonarqube-instance).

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
