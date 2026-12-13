# Protect user workflows

A regression occurs when a code change breaks behaviour that used to work. A regression test recreates the conditions behind that failure and checks that the expected result remains visible. The [testing guide](testing-and-quality.md) explains how to choose a unit, integration, or browser test for each case.

## Choose examples from the affected workflow

| Workflow             | Example to check                                                                  | Expected result                                                                        |
| -------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Track navigation     | Open a Track, visit another page, then return with browser history.               | The Track title, Sections, and Topics match the page now open.                         |
| Track scan           | Scan Topics with and without videos, subtitles, and companion documents.          | Each Topic appears once, and its resource counts match the available files.            |
| Resource protection  | Give two Topics similar file names and different videos, subtitles, or documents. | Each downloaded file belongs to the selected Topic and has the expected file type.     |
| Queue cancellation   | Cancel while a Topic is downloading, then resume the Track.                       | The cancelled Topic remains unfinished and the queue resumes from it.                  |
| Isolated Topic error | Make one Topic unavailable while later Topics remain available.                   | The queue records that Topic's failure, then continues with the next Topic.            |
| Host request limit   | Make the media host return the request limit twice during scanning.               | The scanner stops after its retry and keeps the Topics already found.                  |
| Interrupted video    | Stop after some video segments have been saved, then resume.                      | Segments covered by a valid checkpoint are reused, and remaining segments are fetched. |
| Page input           | Send a message from an untrusted page or with a malformed media address.          | The extension rejects the message before requesting or saving its content.             |

Use fictional Track names, Topic names, page structures, and web addresses in tests, and keep each example focused on one result someone can observe. The [testing guide](testing-and-quality.md) explains how to select the right test scope.

## Test where the failure occurs

Start with a test of the rule that makes the decision, then add an integration test if the failure could happen while a scan message passes between the page and the background coordinator. Add a browser test when the visible Track row or saved file could be wrong.

For example, one unit test can confirm that two subtitle tracks with the same language count once. An integration test can check that the scan message carries the Topic's subtitle list, while a browser test can confirm that the row shows one subtitle and the downloaded file belongs to the selected Topic.

The expected result should come from the example input, not from the function under test. For a Topic with two different subtitle languages, write both languages in the test input and expect two. This avoids repeating a counting error in both implementation and assertion.

For security or media changes, include a valid resource for the selected Topic and a stale response from the previously selected Topic. Give both resources the same filename so the test can detect a mistaken match by name alone. Check that the selected Topic's download plan contains its valid resource and that the saved files exclude the stale response.
