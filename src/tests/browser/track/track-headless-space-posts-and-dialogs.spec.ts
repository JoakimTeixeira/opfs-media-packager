import type { ExternalValue } from "../../../lib/security/external-values.ts";
import { test, expect } from "../support/extension.ts";
import {
  contentScript,
  type RecordedTrackMessage,
  type MockChromeWindow,
} from "./support/track-page.ts";

test("should extract past event links without main, strip event time prefixes, and ignore sidebar links", async ({
  sharedBrowser,
}) => {
  const page = await sharedBrowser.newPage();

  try {
    const sentMessages: RecordedTrackMessage[] = [];

    await page.exposeFunction(
      "__recordMessage",
      (message: RecordedTrackMessage) => sentMessages.push(message),
    );

    await page.route("https://training.example/**", (route) => {
      route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: "<!doctype html><html><head><title>Community Events</title></head><body><div id='root'></div></body></html>",
      });
    });

    await page.goto(
      "https://training.example/c/community-events?pastEvents=true&sort=desc&iframe=false",
    );

    await page.evaluate(
      ({ scriptSource }: { readonly scriptSource: string }) => {
        const mockWindow = window as ExternalValue as MockChromeWindow;

        mockWindow.chrome = {
          runtime: {
            sendMessage(message: ExternalValue) {
              mockWindow.__recordMessage?.(message);

              return Promise.resolve({ ok: true });
            },
            onMessage: { addListener() {} },
          },
        };

        const root = document.getElementById("root");

        if (root) {
          root.innerHTML = `
          <aside>
            <a href="/c/community-events/sidebar-ignored">Sidebar Event</a>
          </aside>
          <section>
            <h1>Community Events</h1>
            <a href="/c/community-events/ai-product-live?pastEvents=true&sort=desc&iframe=false">19:00 AI Product Live</a>
            <a href="/c/community-events/architecture-roundtable?pastEvents=true&sort=desc&iframe=false">10:00 Architecture Roundtable</a>
          </section>
        `;
        }

        (0, eval)(scriptSource);
      },
      { scriptSource: contentScript },
    );

    await expect
      .poll(
        () =>
          [...sentMessages]
            .reverse()
            .find((message) => message?.type === "track-outline")?.outline
            ?.topics?.length ?? 0,
      )
      .toBe(2);

    const outline = [...sentMessages]
      .reverse()
      .find((message) => message?.type === "track-outline")?.outline;

    expect(outline?.title).toBe("Community Events");

    expect(outline?.topics.map((item) => item.fileTitle)).toEqual([
      "1. AI Product Live",
      "2. Architecture Roundtable",
    ]);

    expect(outline?.topics.map((item) => item.url)).toEqual([
      "https://training.example/c/community-events/ai-product-live",
      "https://training.example/c/community-events/architecture-roundtable",
    ]);
  } finally {
    await page.close();
  }
});

test("should deduplicate card grid links, extract open dialog media and inline PDF preview cards, and stay quiet on plain text forums", async ({
  sharedBrowser,
}) => {
  const page = await sharedBrowser.newPage();

  try {
    const sentMessages: RecordedTrackMessage[] = [];

    await page.exposeFunction(
      "__recordMessage",
      (message: RecordedTrackMessage) => sentMessages.push(message),
    );

    await page.route("https://training.example/**", (route) => {
      route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: "<!doctype html><html><head><title>Weekly Classes</title></head><body><div id='root'></div></body></html>",
      });
    });

    await page.goto("https://training.example/c/weekly-classes");

    const dialogProbeResult = await page.evaluate(
      async ({ scriptSource }: { readonly scriptSource: string }) => {
        const mockWindow = window as ExternalValue as MockChromeWindow & {
          __documentListener?: (
            message: { type: string },
            sender: ExternalValue,
            sendResponse: (response: ExternalValue) => void,
          ) => void;
        };

        mockWindow.chrome = {
          runtime: {
            sendMessage(message: ExternalValue) {
              mockWindow.__recordMessage?.(message);

              return Promise.resolve({ ok: true });
            },
            onMessage: {
              addListener(listener: ExternalValue) {
                mockWindow.__documentListener =
                  listener as typeof mockWindow.__documentListener;
              },
            },
          },
        };

        const root = document.getElementById("root");

        if (root) {
          root.innerHTML = `
          <main>
            <h1>Weekly Classes</h1>
            <article class="card">
              <a href="/c/weekly-classes/skill-benchmarks"><img alt="Cover" src="https://assets.example/cover-1.jpg" /></a>
              <h1><a href="/c/weekly-classes/skill-benchmarks">Skill Benchmarks</a></h1>
            </article>
            <article class="card">
              <a href="/c/weekly-classes/queue-patterns"><img alt="Cover" src="https://assets.example/cover-2.jpg" /></a>
              <h1><a href="/c/weekly-classes/queue-patterns">Queue Patterns</a></h1>
            </article>
          </main>
          <dialog open>
            <h2>Skill Benchmarks</h2>
            <div data-testid="tip-tap-editor-content">
              <div data-circle="rich-text-content">
                <p>Review the attached research paper.</p>
                <media-theme downloadurl="https://assets.example/media/skill-benchmarks.mp4"></media-theme>
                <div class="inline-pdf-card">
                  <div class="flex items-center gap-3">
                    <svg data-name="file-pdf"></svg>
                    <div>
                      <span>PAPER.pdf</span>
                      <span>308.42 KB</span>
                    </div>
                  </div>
                  <div>
                    <button type="button" aria-label="Visualizar prévia"></button>
                    <img alt="Pré-visualização do arquivo" src="https://assets.example/rails/active_storage/representations/redirect/token-pdf-01/variant-01/PAPER.pdf" />
                  </div>
                </div>
              </div>
            </div>
          </dialog>
        `;
        }

        (0, eval)(scriptSource);

        const callListener = (type: string): Promise<ExternalValue> =>
          new Promise((resolve) => {
            mockWindow.__documentListener?.({ type }, {}, resolve);
          });

        const heading = await callListener("get-page-heading");
        const directVideo = await callListener("collect-direct-video");

        const extracted = (await callListener("extract-topic-documents")) as {
          readonly documents?: ExternalValue;
        };

        return { heading, directVideo, documents: extracted.documents };
      },
      { scriptSource: contentScript },
    );

    await expect
      .poll(
        () =>
          [...sentMessages]
            .reverse()
            .find((message) => message?.type === "track-outline")?.outline
            ?.topics?.length ?? 0,
      )
      .toBe(2);

    const cardOutline = [...sentMessages]
      .reverse()
      .find((message) => message?.type === "track-outline")?.outline;

    expect(cardOutline?.topics.map((item) => item.fileTitle)).toEqual([
      "1. Skill Benchmarks",
      "2. Queue Patterns",
    ]);

    const typedResult = dialogProbeResult as {
      readonly heading?: { readonly title?: string };
      readonly directVideo?: { readonly url?: string };
      readonly documents?: {
        readonly markdown?: string;
        readonly images?: readonly ExternalValue[];
        readonly pdfs?: readonly {
          readonly filename: string;
          readonly url: string;
        }[];
      };
    };

    expect(typedResult.heading?.title).toBe("Skill Benchmarks");

    expect(typedResult.directVideo?.url).toBe(
      "https://assets.example/media/skill-benchmarks.mp4",
    );

    expect(typedResult.documents?.markdown).toContain(
      "Review the attached research paper.",
    );

    expect(typedResult.documents?.images).toEqual([]);

    expect(typedResult.documents?.pdfs).toEqual([
      {
        kind: "pdf",
        filename: "PAPER.pdf",
        url: "https://assets.example/rails/active_storage/blobs/redirect/token-pdf-01/PAPER.pdf",
      },
    ]);

    const forumPage = await sharedBrowser.newPage();

    try {
      const forumMessages: RecordedTrackMessage[] = [];

      await forumPage.exposeFunction(
        "__recordForumMessage",
        (message: RecordedTrackMessage) => forumMessages.push(message),
      );

      await forumPage.route("https://training.example/**", (route) => {
        route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: "<!doctype html><html><head><title>Enterprise Forum</title></head><body><main><h1>Enterprise Forum</h1><a href='/c/enterprise-forum/api-question'>API Question</a></main></body></html>",
        });
      });

      await forumPage.goto("https://training.example/c/enterprise-forum");

      await forumPage.evaluate(
        ({ scriptSource }: { readonly scriptSource: string }) => {
          const mockWindow = window as ExternalValue as MockChromeWindow & {
            __recordForumMessage?: (message: ExternalValue) => void;
          };

          mockWindow.chrome = {
            runtime: {
              sendMessage(message: ExternalValue) {
                mockWindow.__recordForumMessage?.(message);

                return Promise.resolve({ ok: true });
              },
              onMessage: { addListener() {} },
            },
          };

          (0, eval)(scriptSource);
        },
        { scriptSource: contentScript },
      );

      await forumPage.waitForTimeout(150);

      expect(
        forumMessages.some((message) => message?.type === "track-outline"),
      ).toBe(false);
    } finally {
      await forumPage.close();
    }
  } finally {
    await page.close();
  }
});
