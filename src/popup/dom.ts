export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  content: string,
  className = "",
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);

  element.textContent = content;
  element.className = className;

  return element;
}
