import type { ButtonSidebarTopic } from "./types.ts";

interface ButtonSidebarTopicDependencies {
  readonly sidebarTopicButtons: () => Element[];
  readonly findActiveSidebarTopic: (
    sidebar: Element,
    buttons: readonly Element[],
  ) => Element | null;
  readonly topicTitle: (element: Element) => string;
  readonly sidebarSectionTitle: (element: Element) => string;
  readonly cleanText: (value: string) => string;
}

export function createButtonSidebarTopics(
  dependencies: ButtonSidebarTopicDependencies,
) {
  function collect(current: URL): ButtonSidebarTopic[] {
    const buttons = dependencies.sidebarTopicButtons();

    if (!buttons.length) {
      return [];
    }

    const sidebar = buttons[0].closest("aside, [role=complementary]");

    const activeRow = sidebar
      ? dependencies.findActiveSidebarTopic(sidebar, buttons)
      : null;

    const entries = buttons.map((button, navigationIndex) => ({
      element: button,
      id: `sidebar-topic-${navigationIndex}`,
      url: current.href,
      title: dependencies.topicTitle(button),
      section: dependencies.sidebarSectionTitle(button),
      navigationIndex,
    }));

    if (activeRow) {
      entries.push({
        element: activeRow,
        id: "current-topic",
        url: current.href,
        title: dependencies.topicTitle(activeRow),
        section: dependencies.sidebarSectionTitle(activeRow),
        navigationIndex: -1,
      });

      entries.sort((left, right) => {
        if (left.element === right.element) {
          return 0;
        }

        return left.element.compareDocumentPosition(right.element) &
          Node.DOCUMENT_POSITION_FOLLOWING
          ? -1
          : 1;
      });

      return entries.map(({ element: _element, ...item }) => item);
    }

    const currentTitle =
      dependencies.cleanText(
        document.querySelector(
          "main h1, main h2, [role=main] h1, [role=main] h2",
        )?.textContent || "",
      ) || "Current topic";

    return [
      {
        id: "current-topic",
        url: current.href,
        title: currentTitle,
        section: "Topics",
        navigationIndex: -1,
      },
      ...entries.map(({ element: _element, ...item }) => item),
    ];
  }

  return Object.freeze({ collect });
}
