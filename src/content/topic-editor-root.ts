import { elementsWithDataValue } from "./data-attribute-values.ts";

export function findExistingTopicEditor(scope: ParentNode): Element | null {
  const editor = scope.querySelector(
    '[data-testid="tip-tap-editor-content"], [data-testid="post-body"], article .ProseMirror, main .ProseMirror, dialog .ProseMirror, [role="dialog"] .ProseMirror, .trix-content',
  );

  const eventBody = elementsWithDataValue(scope, "event-body")[0];

  if (
    eventBody &&
    (!editor ||
      Boolean(
        editor.compareDocumentPosition(eventBody) &
        Node.DOCUMENT_POSITION_PRECEDING,
      ))
  ) {
    return eventBody;
  }

  return editor;
}
