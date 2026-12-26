import { describe, expect, test } from "vitest";
import { uniqueBy } from "../../../../lib/shared/unique-by.ts";

describe("uniqueBy", () => {
  test("keeps the first value per key in input order", () => {
    const values = [
      { id: 2, label: "first" },
      { id: 1, label: "second" },
      { id: 2, label: "duplicate" },
    ];

    expect(uniqueBy(values, (value) => value.id)).toEqual(values.slice(0, 2));
    expect(values).toHaveLength(3);
    expect(uniqueBy([], (value: string) => value)).toEqual([]);
  });
});
