import type { ExternalValue } from "../../../../lib/security/external-values.ts";
import nodeVm from "node:vm";
import { expect } from "vitest";
import {
  type ProbeSandboxOptions,
  type ProbeSandbox,
  type MessageListener,
  type ProbeWindow,
  FakeXHR,
  compiledProbeScript,
  type ProbeTopicInput,
  type ProbeBatchResult,
  type ProbedStream,
  asProbeMessage,
} from "./page-track-probe-environment.ts";

export function createProbeSandbox({
  pageUrl = "https://training.example/courses/course-uuid/177/168/136/conteudos?capitulo=136&conteudo=7465",
  fetchImpl,
  performanceEntries = [],
  domProps = [],
}: ProbeSandboxOptions): ProbeSandbox {
  class ProbeHTMLElement {
    readonly dataset: Record<string, string>;

    constructor(value: ExternalValue) {
      this.dataset = { props: JSON.stringify(value) };
    }

    getAttribute(): string {
      return this.dataset.props;
    }
  }

  const listeners: MessageListener[] = [];
  const postedMessages: { data: ExternalValue; origin: string }[] = [];
  const scheduledDelays: number[] = [];
  const parsedLocation = new URL(pageUrl);
  const frameRef: { vmWindow: ExternalValue } = { vmWindow: null };

  const windowObj: ProbeWindow = {
    location: parsedLocation,
    addEventListener(type: string, listener: MessageListener) {
      if (type === "message") {
        listeners.push(listener);
      }
    },
    postMessage(data: ExternalValue, origin: string) {
      postedMessages.push({ data, origin });

      queueMicrotask(() => {
        for (const listener of [...listeners]) {
          listener({
            source: frameRef.vmWindow || windowObj,
            origin: parsedLocation.origin,
            data,
          });
        }
      });
    },
    fetch: fetchImpl,
    XMLHttpRequest: FakeXHR,
    performance: {
      getEntriesByType(type: string) {
        return type === "resource" ? performanceEntries : [];
      },
    },
    document: {
      querySelectorAll(selector: string) {
        if (selector !== "[data-props]") {
          return [];
        }

        return domProps.map((value) => new ProbeHTMLElement(value));
      },
    },
    HTMLElement: ProbeHTMLElement,
    SVGElement: class ProbeSVGElement {},
    URL,
    URLSearchParams,
    Blob,
    Response,
    DecompressionStream,
    Uint8Array,
    atob,
    btoa,
    setTimeout(callback: (...args: ExternalValue[]) => void, delay = 0) {
      scheduledDelays.push(delay);

      return setTimeout(callback, 0);
    },
    clearTimeout,
    Object,
    Array,
    Map,
    Set,
    Promise,
    JSON,
    Number,
    String,
    Boolean,
    RegExp,
    Math,
  };

  windowObj.window = windowObj;
  windowObj.self = windowObj;
  windowObj.globalThis = windowObj;

  const context = nodeVm.createContext(windowObj);

  frameRef.vmWindow = nodeVm.runInContext("window", context);
  compiledProbeScript.runInContext(context);

  function runBatchProbe(
    topics: readonly ProbeTopicInput[],
  ): Promise<ProbeBatchResult> {
    const requestId = `req-${Math.random().toString(36).slice(2)}`;
    const discovered = new Map<number, ProbedStream | null>();
    const partialTopics = new Map<number, ProbedStream | null>();

    return new Promise((resolve) => {
      const onMessage: MessageListener = (event) => {
        const probeMessage = asProbeMessage(event.data);

        if (probeMessage?.requestId !== requestId) {
          return;
        }

        if (
          probeMessage.type === "track-topic-probed" &&
          typeof probeMessage.topicIndex === "number"
        ) {
          if (probeMessage.partial) {
            partialTopics.set(
              probeMessage.topicIndex,
              probeMessage.stream ?? null,
            );

            return;
          }

          discovered.set(probeMessage.topicIndex, probeMessage.stream ?? null);
        }

        if (probeMessage.type === "track-topics-probe-done") {
          resolve({
            discovered,
            partialTopics,
            unresolvedIndices: probeMessage.unresolvedIndices ?? [],
            unresolvedLinks: probeMessage.unresolvedLinks ?? {},
            unresolvedLinkLists: probeMessage.unresolvedLinkLists ?? {},
            rateLimited: Boolean(probeMessage.rateLimited),
          });
        }
      };

      listeners.push(onMessage);

      windowObj.postMessage(
        {
          source: "opfs-media-packager",
          type: "probe-track-topics",
          requestId,
          items: topics,
        },
        parsedLocation.origin,
      );
    });
  }

  async function waitForMessages(
    ...messageTypes: readonly string[]
  ): Promise<void> {
    await expect
      .poll(() => postedMessages.map(({ data }) => asProbeMessage(data)?.type))
      .toEqual(expect.arrayContaining([...messageTypes]));
  }

  return {
    windowObj,
    context,
    postedMessages,
    scheduledDelays,
    runBatchProbe,
    waitForMessages,
  };
}
