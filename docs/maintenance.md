# Maintenance and troubleshooting

Start with the symptom someone can see. Use the [project map](project-map.md) to find the extension area that owns it, then use the [testing guide](testing-and-quality.md) to choose a check for the behaviour. For example, if the popup detects a video but the download is refused, check whether the signed-in page can still access that media.

## Find the responsible area

| Symptom or change                                 | First area to inspect                            | Behaviour to check                                                       |
| ------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------ |
| A video or Topic is missing                       | Page readers and Track scanning                  | The supported page structure and the message returned to the Track page. |
| Track rows or resource counts are wrong           | Track page and resource counting rules           | The scan reply and the visible row for that Topic.                       |
| A download stops or resumes at the wrong Topic    | Download coordinator and queue rules             | Cancellation, failure handling, and saved Track progress.                |
| A subtitle is missing or belongs to another Topic | Subtitle discovery and media validation          | Language selection and the subtitle file saved for the selected Topic.   |
| A document or image is wrong                      | Companion-document discovery and file validation | The source Topic, file type, and final filename.                         |
| A video is incomplete or plays incorrectly        | Video download and packaging                     | Segment order, duration, audio/video alignment, and subtitle output.     |

Use the responsibility in this table to guide your search, and keep the product name **Topic** in internal code and tests even when an external page uses a different word. The [glossary](ubiquitous-language.md) explains this naming rule.

## Diagnose common failures

| Symptom                                                     | Checks                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No video appears in the popup                               | Reload the source page after installing the extension, play the video, and confirm the page uses a supported media format. Check that the popup reads the active tab.                                                                                                         |
| The page plays a video but the extension cannot download it | First check whether the popup detected the video. If it did, check whether the signed-in session can access the media. Hypertext Transfer Protocol (HTTP) status 401 or 403 means access was refused. Refresh the source page and retry. Keep signed media addresses private. |
| Track scanning stops                                        | Check whether the Track page reports a rate limit. The server may ask the scanner to wait before retrying. Keep the Topics already found and try again after the host accepts requests.                                                                                       |
| Chrome asks where to save every file                        | Check Chrome's download setting. Automatic saving depends on the person's browser configuration.                                                                                                                                                                              |
| A large video fails or cannot resume                        | Check available disk space and browser-managed storage. A checkpoint records the temporary part files and the segments each contains, so the Downloader can reuse a valid prefix.                                                                                             |
| A saved video plays incorrectly                             | Check duration, audio/video alignment, and subtitle selection in a media player. Use a small authorized sample when comparing input and output.                                                                                                                               |

## Retry a file deleted outside Chrome

After someone deletes a file from the Downloads folder, Chrome's download history may still list it as present. Let Chrome refresh its Downloads history after the deletion, then resume the Track. If Chrome still lists the file, the extension may skip it. The [download guide](download-and-resume.md#resuming-a-download) explains how this history affects recovery.

## Review a change

When a code change breaks behaviour that used to work, add a test that reproduces the visible failure with fictional Track and Topic names and web addresses. Then make the smallest code change that fixes it and rerun the focused test.

For example, when a Track navigation change affects browser Back, use the navigation case in the [regression guide](regression-checks.md) to check that the restored Track title and Topic list match the page.

Also check nearby behaviours that share the same rule: a Track scan can affect resource counts, a queue change can affect cancellation and resume, and file validation can affect both videos and companion documents. Use the [regression guide](regression-checks.md) to choose related cases, then consult [testing and quality](testing-and-quality.md) for wider checks.

Do not copy signed media addresses, session credentials, or personal information into documentation or shared test examples.
