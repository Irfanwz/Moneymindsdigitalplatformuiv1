import { describe, expect, it } from "vitest";
import { COUNTRIES } from "../shared/countries.js";

describe("country list", () => {
  it("lists every country once so dropdown options and React keys are unique", () => {
    expect(new Set(COUNTRIES).size).toBe(COUNTRIES.length);
  });

  it("keeps Canada and the United States first", () => {
    expect(COUNTRIES.slice(0, 2)).toEqual(["Canada", "United States"]);
  });
});
