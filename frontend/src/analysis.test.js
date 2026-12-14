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

test("accept a complete patch touching the last row and column", async () => {
  const cv = await ready;
  const a = new Uint8Array(256 * 256).fill(80);
  const b = a.slice();
  for (let y = 206; y <= 210; y++) {
    b.fill(220, y * 256 + 206, y * 256 + 211);
  }
  expect(analyze(cv, a, b, 256, 256, true).candidates[0]).toMatchObject({
    x: 208,
    y: 208,
  });
});
