# Companion documents and Markdown export

A **companion document** is any non-video file that comes with a Topic: Markdown notes, Portable Document Format (PDF) files, photos, [MDN: Scalable Vector Graphics (SVG)](https://developer.mozilla.org/en-US/docs/Web/SVG) diagrams, web slide decks, quizzes, or attached files like `.pptx`, `.docx`, and `.xlsx`.

Shared Excalidraw read-only diagram links are saved as SVG files. The extension reads the shared scene, downloads its embedded images from Excalidraw's Firebase Storage bucket at `firebasestorage.googleapis.com`, and renders the complete diagram locally. If an embedded image cannot be retrieved or decoded, the diagram download reports a failure.

Excalidraw links containing `#json=` load their shared drawing from `json.excalidraw.com`. The downloader waits for the drawing to settle before selecting SVG in the export dialog.

Websites store Topic text in two common ways:

- **HTML (HyperText Markup Language):** the standard markup language web pages use for headings, paragraphs, links, and images.
- **[TipTap](https://github.com/ueberdosis/tiptap) JSON:** a structured blueprint of editor blocks (JavaScript Object Notation) that modern rich-text editors save instead of raw HTML tags.

Illustrative TipTap JSON block (same paragraph as HTML `<p>Requests pass through the coordinator.</p>`):

```json
{
  "type": "paragraph",
  "content": [
    { "type": "text", "text": "Requests pass through the coordinator." }
  ]
}
```

Before downloading anything, the extension turns both formats into one clean list of companion files, removes duplicate images and irrelevant links, and gives every file a predictable name.

## How Topic content becomes saved files

```mermaid
flowchart TD
  Source["Topic HTML or TipTap JSON"] --> Parse["Pull out text, links, attachments, and images"]
  Parse --> Strip["Drop links pointing to other Tracks"]
  Strip --> Dedupe["Remove duplicate images and SVGs"]
  Dedupe --> Number["Add Topic prefix (1.2) or extra-material prefix (1.2.1)"]
  Number --> Rewrite["Point Markdown image links to local filenames"]
  Rewrite --> Save["Save Markdown, images, original files, and slide PDFs"]
```

_Figure: Topic text and attachments pass through link cleanup, deduplication, numbering, and local link rewriting before being written to disk._

## Example 1: raw HTML to clean Markdown and one image

Suppose a fictional Topic named **1.2 Architecture Notes** includes the same diagram twice with two different temporary tokens, plus a promo link to a different Track.

Input HTML (illustrative):

```html
<h2>Data flow</h2>
<p>Requests pass through the coordinator before reaching storage.</p>
<img src="https://cdn.example/uploads/abc/diagram.png?token=one" alt="Flow" />
<img src="https://cdn.example/uploads/abc/diagram.png?token=two" alt="Flow" />
<p>For members <a href="/c/other-track/sections/1/lessons/9">Other Track</a></p>
```

Files saved in the Topic folder:

```text
1.2 Architecture Notes.md
1.2 diagram.png   (saved once even though two query tokens appeared)
```

Contents of `1.2 Architecture Notes.md`:

```markdown
# 1.2 Architecture Notes

## Data flow

Requests pass through the coordinator before reaching storage.

![Flow](1.2%20diagram.png)
```

Why this matters:

- Comparing attachment IDs and normalized addresses (ignoring rotating query tokens) stops the same image or SVG from downloading over and over.
- Rewriting the Markdown link (`%20` encodes the space so Markdown viewers handle the filename reliably) guarantees offline notes display the local image sitting right beside them.
- Dropping the link to **Other Track** keeps the note focused on the current Topic instead of creating dead or unrelated files.

## Example 2: numbering supplementary linked posts

Sometimes a Topic links to a bonus post on the same website that has its own extra video, note, and diagram. Without sub-numbering, files from different posts collide under `1.2` and sort in confusing order.

```text
Without sub-numbering (confusing):
  1.2 Architecture Notes.md
  1.2 Sample Review.mp4
  1.2 Sample Review.md
  1.2 Diagram.svg

With Material Extra sub-numbering (clear):
  1.2 Architecture Notes.md
  1.2.1 Material Extra - Sample Review.mp4
  1.2.1 Material Extra - Sample Review.md
  1.2.1 Material Extra - Diagram.svg
```

Each distinct linked post (ignoring query strings in its address) receives one sequential sub-number starting at 1 (`1.2.1`, `1.2.2`, and so on), so its video, note, and attachments stay grouped directly under Topic `1.2`.

## What happens to each companion type

| Companion type                  | How it is saved                               | How Track review counts it |
| ------------------------------- | --------------------------------------------- | -------------------------- |
| Written Topic text              | Converted to a Markdown (`.md`) note          | Markdown files             |
| Images and SVG diagrams         | Saved once with the Topic prefix              | Images or Diagrams         |
| Quizzes                         | Formatted as readable Markdown question notes | Markdown files             |
| Web slide decks                 | Exported as PDF files                         | Slide decks                |
| PowerPoint (`.pptx`)            | Kept as the original `.pptx` file             | Slide decks                |
| Word / Excel (`.docx`, `.xlsx`) | Kept as the original office file              | Other files                |

**Next in onboarding:** [Download and resume](download-and-resume.md). See also [Ubiquitous language](ubiquitous-language.md) for product terms and [Project map](project-map.md) when you are ready to browse the code.
