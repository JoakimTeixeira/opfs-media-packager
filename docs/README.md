# Project documentation

If you are new to OPFS Media Packager, follow the numbered onboarding order below from top to bottom. If you already know the project, pick a guide from the table.

## Onboarding reading order

1. [Ubiquitous language](ubiquitous-language.md): learn what **Track**, **Section**, **Topic**, and media terms mean in this project.
2. [Architecture](architecture.md): see how Chrome, the extension, temporary storage, and media hosts fit together.
3. [Extension messaging and security boundaries](extension-messaging-and-security.md): understand Chrome Manifest V3 isolation, message validation, and temporary header rules.
4. [Track scan](track-scan.md): follow how scanning discovers Topics from the signed-in page and respects host rate limits.
5. [Embedded players and manifest refresh](embedded-players-and-refresh.md): learn how embedded videos, clean outlines, and expiring signed links are handled.
6. [Companion documents and Markdown export](companion-documents.md): see how notes, images, quizzes, slide decks, and extra materials are cleaned and named.
7. [Download and resume](download-and-resume.md): follow a video from ordered chunks through packaging, saving, and resuming.
8. [Subtitles and FFmpeg remuxing](subtitles-and-remuxing.md): understand caption filtering, mojibake repair, and lossless MP4/MKV packaging.
9. [Track countdown estimation](track-countdown.md): learn how the download progress bar predicts remaining time across mixed file types.
10. [Design guidelines](design-guidelines.md): review the engineering rules with worked examples before making changes.
11. [Project map](project-map.md): jump straight to the code area that owns a behavior once you understand the concepts.

## Choose a guide

| If you need to…                                              | Read                                                                                                                          |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Learn the meanings of Track, Section, Topic, and media terms | [Ubiquitous language](ubiquitous-language.md)                                                                                 |
| Understand the extension's parts and how they communicate    | [Architecture](architecture.md)                                                                                               |
| Understand Manifest V3 contexts, messaging, and boundaries   | [Extension messaging and security boundaries](extension-messaging-and-security.md)                                            |
| Understand how Track scanning finds Topics                   | [Track scan](track-scan.md)                                                                                                   |
| Follow embedded player scans and signed manifest refresh     | [Embedded players and manifest refresh](embedded-players-and-refresh.md)                                                      |
| Understand Markdown export, images, and extra materials      | [Companion documents and Markdown export](companion-documents.md)                                                             |
| Follow a video from download through save or resume          | [Download and resume](download-and-resume.md)                                                                                 |
| Understand subtitle cleanup and FFmpeg WebAssembly remuxing  | [Subtitles and FFmpeg remuxing](subtitles-and-remuxing.md)                                                                    |
| Understand how Track download countdowns are estimated       | [Track countdown estimation](track-countdown.md)                                                                              |
| Apply the extension's design rules with worked examples      | [Design guidelines](design-guidelines.md)                                                                                     |
| Find the code area that owns a behaviour                     | [Project map](project-map.md)                                                                                                 |
| Add or review tests                                          | [Testing and quality](testing-and-quality.md)                                                                                 |
| Check coverage thresholds and test-pyramid ratios            | [Test coverage and test pyramid](testing.md)                                                                                  |
| Diagnose a failed workflow                                   | [Maintenance and troubleshooting](maintenance.md)                                                                             |
| Choose checks for a behaviour that could break               | [Regression checks](regression-checks.md)                                                                                     |
| Understand the code style rules                              | [Object Calisthenics profile](object-calisthenics.md)                                                                         |
| Run a local SonarQube code-quality analysis                  | [SonarQube analysis](sonarqube.md)                                                                                            |
| Apply general clean-code guidance to code and examples       | [Clean-code best-practices index](clean-code-best-practices.md) and [clean-code skill](../.github/skills/clean-code/SKILL.md) |
| Review past releases                                         | [Changelog](CHANGELOG.md)                                                                                                     |

## Task-based shortcuts

When changing Track scanning or queue behaviour, check [Track scan](track-scan.md), [Embedded players and manifest refresh](embedded-players-and-refresh.md), [Companion documents and Markdown export](companion-documents.md), and the [Topic outcome guidelines](design-guidelines.md#give-each-topic-result-one-queue-action). For video packaging, subtitles, countdown estimation, or resume work, check [Download and resume](download-and-resume.md), [Subtitles and FFmpeg remuxing](subtitles-and-remuxing.md), and [Track countdown estimation](track-countdown.md). In both cases, use [Testing and quality](testing-and-quality.md) to pick verification checks.
