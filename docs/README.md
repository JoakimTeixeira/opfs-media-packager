# Project documentation

Choose a guide for the task you are doing, then follow its links for related guidance.

## Choose a guide

| If you need to…                                              | Read                                                                                                                          |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Understand the extension's parts and how they communicate    | [Architecture](architecture.md)                                                                                               |
| Find the code area that owns a behaviour                     | [Project map](project-map.md)                                                                                                 |
| Learn the meanings of Track, Section, Topic, and media terms | [Ubiquitous language](ubiquitous-language.md)                                                                                 |
| Understand how Track scanning finds Topics                   | [Track scan](track-scan.md)                                                                                                   |
| Follow embedded player scans and signed manifest refresh     | [Embedded players and manifest refresh](embedded-players-and-refresh.md)                                                      |
| Follow a video from download through save or resume          | [Download and resume](download-and-resume.md)                                                                                 |
| Understand how Track download countdowns are estimated       | [Track countdown estimation](track-countdown.md)                                                                              |
| Apply the extension's design rules with worked examples      | [Design guidelines](design-guidelines.md)                                                                                     |
| Add or review tests                                          | [Testing and quality](testing-and-quality.md)                                                                                 |
| Check coverage thresholds and test-pyramid ratios            | [Test coverage and test pyramid](testing.md)                                                                                  |
| Diagnose a failed workflow                                   | [Maintenance and troubleshooting](maintenance.md)                                                                             |
| Choose checks for a behaviour that could break               | [Regression checks](regression-checks.md)                                                                                     |
| Understand the code style rules                              | [Object Calisthenics profile](object-calisthenics.md)                                                                         |
| Run a local SonarQube code-quality analysis                  | [SonarQube analysis](sonarqube.md)                                                                                            |
| Apply general clean-code guidance to code and examples       | [Clean-code best-practices index](clean-code-best-practices.md) and [clean-code skill](../.github/skills/clean-code/SKILL.md) |
| Review past releases                                         | [Changelog](CHANGELOG.md)                                                                                                     |

## Reading paths

New contributors can start with the [architecture overview](architecture.md), learn the product terms in the [glossary](ubiquitous-language.md), and then use the [project map](project-map.md) to find the code behind a behaviour.

When changing Track scanning or queue behaviour, read the [Track scan guide](track-scan.md), [embedded players and manifest refresh](embedded-players-and-refresh.md), and the [Topic outcome guidelines](design-guidelines.md#give-each-topic-result-one-queue-action). For video packaging, countdown estimation, or resume work, read [download and resume](download-and-resume.md) and [Track countdown estimation](track-countdown.md). In both cases, use [testing and quality](testing-and-quality.md) to choose checks for the behaviour you changed.
