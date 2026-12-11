import type { ExternalValue } from "../../../../lib/security/external-values.ts";
import { test, expect } from "../../support/extension.ts";
import { contentScript, type MockChromeWindow } from "./support/track-page.ts";

test("should extract single-page quiz radiogroup questions as markdown companion documents", async ({
  sharedBrowser,
}) => {
  const page = await sharedBrowser.newPage();

  try {
    await page.route("https://training.example/**", (route) => {
      route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: "<!doctype html><html><head><title>Final Assessment</title></head><body><div id='root'></div></body></html>",
      });
    });

    await page.goto(
      "https://training.example/c/search-optimization/sections/105/lessons/4011",
    );

    const extracted = await page.evaluate(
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
            sendMessage() {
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
            <div class="w-full"></div>
            <h2>Final Assessment</h2>
            <div role="radiogroup" aria-label="Which signal helps verify source facts?">
              <label role="radio"><input type="radio" name="q1" /> Structured citations</label>
              <label role="radio"><input type="radio" name="q1" /> Hidden keywords</label>
            </div>
          </main>
        `;
        }

        (0, eval)(scriptSource);

        return new Promise((resolve) => {
          mockWindow.__documentListener?.(
            { type: "extract-topic-documents" },
            {},
            resolve,
          );
        });
      },
      { scriptSource: contentScript },
    );

    const documents = (
      extracted as {
        readonly documents?: { readonly markdown?: string };
      }
    )?.documents;

    expect(documents?.markdown).toContain("# Final Assessment");

    expect(documents?.markdown).toContain(
      "## 1. Which signal helps verify source facts?",
    );

    expect(documents?.markdown).toContain("- [ ] Structured citations");
    expect(documents?.markdown).toContain("- [ ] Hidden keywords");
  } finally {
    await page.close();
  }
});
