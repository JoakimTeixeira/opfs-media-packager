import { describe, expect, test } from "vitest";
import { createIndexedQueue } from "../../../../lib/shared/indexed-queue.ts";

describe("indexed queue", () => {
  test("preserves order when new items arrive before the queue drains", () => {
    const initial = [1, 2] as const;
    const queue = createIndexedQueue<number>(initial);

    expect(queue.take()).toBe(1);
    queue.enqueue(3);
    expect(queue.remaining()).toEqual([2, 3]);
    expect(queue.take()).toBe(2);
    expect(queue.take()).toBe(3);
    expect(queue.hasPending()).toBe(false);
    expect(queue.take()).toBeUndefined();
    expect(initial).toEqual([1, 2]);
  });

  test("accepts new items after draining", () => {
    const queue = createIndexedQueue<string>();

    queue.enqueue("first");
    expect(queue.take()).toBe("first");
    queue.enqueue("second");
    expect(queue.remaining()).toEqual(["second"]);
    expect(queue.take()).toBe("second");
    expect(queue.hasPending()).toBe(false);
  });

  test("releases consumed entries while preserving pending items", () => {
    const values = Array.from({ length: 2050 }, (_, index) => index);
    const queue = createIndexedQueue(values);

    values.slice(0, 1025).forEach((value) => {
      expect(queue.take()).toBe(value);
    });

    expect(queue.remaining()).toEqual(values.slice(1025));
    expect(queue.take()).toBe(1025);
  });
});
