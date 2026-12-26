export function elementsWithDataValue(
  root: ParentNode,
  value: string,
): Element[] {
  return [...root.querySelectorAll("*")].filter((element) =>
    element
      .getAttributeNames()
      .some(
        (name) =>
          name.startsWith("data-") && element.getAttribute(name) === value,
      ),
  );
}
