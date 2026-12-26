export interface IndexedQueue<Item> {
  readonly hasPending: () => boolean;
  readonly take: () => Item | undefined;
  readonly enqueue: (item: Item) => void;
  readonly remaining: () => readonly Item[];
}

const QUEUE_COMPACTION_THRESHOLD = 1024;

/** Processes a first-in, first-out queue without shifting the remaining items. */
export function createIndexedQueue<Item>(
  initial: readonly Item[] = [],
): IndexedQueue<Item> {
  const items = [...initial];
  const position = { head: 0 };

  function hasPending(): boolean {
    return position.head < items.length;
  }

  function take(): Item | undefined {
    if (!hasPending()) {
      return undefined;
    }

    const item = items[position.head];

    position.head += 1;

    if (!hasPending()) {
      items.length = 0;
      position.head = 0;

      return item;
    }

    if (
      position.head >= QUEUE_COMPACTION_THRESHOLD &&
      position.head * 2 >= items.length
    ) {
      items.copyWithin(0, position.head);
      items.length -= position.head;
      position.head = 0;
    }

    return item;
  }

  return Object.freeze({
    hasPending,
    take,
    enqueue: (item: Item) => {
      items.push(item);
    },
    remaining: () => items.slice(position.head),
  });
}
