import type { ExternalValue } from "../../../../lib/security/external-values.ts";
import { test, expect } from "../../support/extension.ts";
import {
  contentScript,
  type RecordedTrackMessage,
  type MockChromeWindow,
} from "./support/track-page.ts";

test("extracts ordered sections/topics with stripped durations from /c/<slug> overview and clicks truncated 2.3 sidebar buttons accurately", async ({
  sharedBrowser,
}) => {
  const page = await sharedBrowser.newPage();

  try {
    const sentMessages: RecordedTrackMessage[] = [];

    await page.exposeFunction(
      "__recordMessage",
      (recordedMessage: RecordedTrackMessage) =>
        sentMessages.push(recordedMessage),
    );

    await page.route("https://training.example/**", (route) => {
      route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html><head><title>Workshop Recording</title></head><body><div id="root"></div></body></html>`,
      });
    });

    await page.goto("https://training.example/c/ai-workshop-recording");

    await page.evaluate((src: string) => {
      const mockWindow = window as ExternalValue as MockChromeWindow & {
        __triggerRuntimeMessage?: (
          message: ExternalValue,
        ) => Promise<Record<string, ExternalValue>>;
      };

      const listeners: Array<
        (
          message: Record<string, ExternalValue>,
          sender: Record<string, ExternalValue>,
          sendResponse: (response: Record<string, ExternalValue>) => void,
        ) => boolean | void
      > = [];

      mockWindow.chrome = {
        runtime: {
          sendMessage(sentMessage: ExternalValue) {
            mockWindow.__recordMessage?.(sentMessage);

            return Promise.resolve({ ok: true });
          },
          onMessage: {
            addListener(listener) {
              listeners.push(listener);
            },
          },
        },
      };

      mockWindow.__triggerRuntimeMessage = (message: ExternalValue) =>
        new Promise((resolve) => {
          const reply = (response?: ExternalValue): void => {
            resolve((response as Record<string, ExternalValue>) || {});
          };

          for (const listener of listeners) {
            if (
              listener(message as Record<string, ExternalValue>, {}, reply) ===
              true
            ) {
              return;
            }
          }

          reply({});
        });

      (0, eval)(src);
    }, contentScript);

    await page.evaluate(() => {
      const root = document.getElementById("root");

      if (!root) {
        return;
      }

      root.innerHTML = `
        <main>
          <header><h1>Workshop AI Engineering</h1><span>2 seções · 5 aulas</span></header>
          <section>
            <h3><button type="button"><h6>Core Foundations</h6></button></h3>
            <div>
              <a href="/c/ai-workshop-recording/sections/9101/lessons/34101">
                <span>Spec Driven Architecture and Rules</span>
                <span>01:13:26</span>
              </a>
              <a href="/c/ai-workshop-recording/sections/9101/lessons/34102">
                <span>Software Delivery Workflow</span>
                <span>38:06</span>
              </a>
            </div>
          </section>
          <section>
            <h3><button type="button"><h6>Advanced Flows</h6></button></h3>
            <div>
              <a href="/c/ai-workshop-recording/sections/9102/lessons/34103">
                <span>Frontend Development and Bonus Skills</span>
                <span>01:13:01</span>
              </a>
              <a href="/c/ai-workshop-recording/sections/9102/lessons/34104">
                <span>Legacy Codebase Exploration</span>
                <span>48:50</span>
              </a>
              <a href="/c/ai-workshop-recording/sections/9102/lessons/34105">
                <span>Advanced Subagent, Multi Agent and Agent Teams</span>
                <span>01:36:09</span>
              </a>
            </div>
          </section>
        </main>
      `;
    });

    await expect
      .poll(
        () =>
          [...sentMessages]
            .reverse()
            .find((recorded) => recorded?.type === "track-outline")?.outline
            ?.topics?.length ?? 0,
        { timeout: 3000 },
      )
      .toBe(5);

    const outline = [...sentMessages]
      .reverse()
      .find((recorded) => recorded?.type === "track-outline")?.outline;

    expect(outline).toBeTruthy();

    if (!outline) {
      throw new Error("Expected track outline");
    }

    expect(outline.topics.map((topic) => topic.fileTitle)).toEqual([
      "1.1 Spec Driven Architecture and Rules",
      "1.2 Software Delivery Workflow",
      "2.1 Frontend Development and Bonus Skills",
      "2.2 Legacy Codebase Exploration",
      "2.3 Advanced Subagent, Multi Agent and Agent Teams",
    ]);

    expect(outline.topics.map((topic) => topic.url)).toEqual([
      "https://training.example/c/ai-workshop-recording/sections/9101/lessons/34101",
      "https://training.example/c/ai-workshop-recording/sections/9101/lessons/34102",
      "https://training.example/c/ai-workshop-recording/sections/9102/lessons/34103",
      "https://training.example/c/ai-workshop-recording/sections/9102/lessons/34104",
      "https://training.example/c/ai-workshop-recording/sections/9102/lessons/34105",
    ]);

    expect(outline.topics[0].folderPath).toEqual([
      "(Workshop) Workshop AI Engineering",
      "1. Core Foundations",
    ]);

    expect(outline.topics[4].folderPath).toEqual([
      "(Workshop) Workshop AI Engineering",
      "2. Advanced Flows",
    ]);

    // Verify truncated sidebar button matching when active row shifts button indices.
    const clickReport = await page.evaluate(async () => {
      const root = document.getElementById("root");

      if (!root) {
        return { clickedId: "" };
      }

      const clicked: { id: string } = { id: "" };

      root.innerHTML = `
        <aside aria-label="Barra lateral">
          <div data-section="1">
            <div><span>1. Core Foundations</span><span>2 aulas</span></div>
            <div data-testid="active-1-1"><div>1.1 Spec Driven Architecture and Rules</div><span>Aula</span></div>
            <button type="button" data-topic-btn="1-2"><div>1.2 Software Delivery Workflow</div><span>Aula</span></button>
          </div>
          <div data-section="2">
            <div><span>2. Advanced Flows</span><span>3 aulas</span></div>
            <button type="button" data-topic-btn="2-1"><div>2.1 Frontend Development and Bonus Skills</div><span>Aula</span></button>
            <button type="button" data-topic-btn="2-2"><div>2.2 Legacy Codebase Exploration</div><span>Aula</span></button>
            <button type="button" data-topic-btn="2-3"><div>Multi Agent and Agent Teams</div><span>Aula</span></button>
          </div>
        </aside>
      `;

      for (const button of root.querySelectorAll<HTMLButtonElement>(
        "button[data-topic-btn]",
      )) {
        button.addEventListener("click", () => {
          clicked.id = button.dataset.topicBtn || "";
        });
      }

      const trigger = (
        window as ExternalValue as {
          __triggerRuntimeMessage: (
            message: ExternalValue,
          ) => Promise<Record<string, ExternalValue>>;
        }
      ).__triggerRuntimeMessage;

      const result = await trigger({
        type: "navigate-track-sidebar",
        topicIndex: 4,
        topicTitle: "2.3 Advanced Subagent, Multi Agent and Agent Teams",
        topicSection: "2. Advanced Flows",
      });

      return { result, clickedId: clicked.id };
    });

    expect(clickReport.result).toEqual({ ok: true });
    expect(clickReport.clickedId).toBe("2-3");
  } finally {
    await page.close();
  }
});
