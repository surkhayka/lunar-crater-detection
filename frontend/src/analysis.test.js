import { test, expect } from "vitest";
import { createRequire } from "node:module";
const ready = createRequire(import.meta.url)("@techstark/opencv-js");
import { analyze } from "./analysis";
test("uniform illumination changes produce no candidates", async () => {
  const cv = await ready;
  const a = new Uint8Array(256 * 256).fill(80);
  const b = new Uint8Array(256 * 256).fill(120);
  expect(analyze(cv, a, b, 256, 256, true).candidates).toEqual([]);
  expect(() => analyze(cv, a, b, 256, 256)).toThrow(/landmarks/);
});
