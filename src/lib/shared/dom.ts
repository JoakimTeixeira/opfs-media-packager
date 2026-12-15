export function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);

  if (!element) {
    throw new Error(`Missing required element: ${selector}`);
  }

  return element;
}

export function dataAttributeValue(
  element: Element,
  key: string,
): string | undefined {
  if (element instanceof HTMLElement || element instanceof SVGElement) {
    return element.dataset[key];
  }

  return undefined;
}
