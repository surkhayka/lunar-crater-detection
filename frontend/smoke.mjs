import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 860 },
    ...(process.env.RECORD
      ? { recordVideo: { dir: "../work", size: { width: 1360, height: 860 } } }
      : {}),
  });
  page.on("pageerror", (e) => console.error(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(0, 250));
  });
  const base = process.env.DEMO_URL || "http://127.0.0.1:4173/";
  await page.goto(base);
  await page.locator(".site").first().waitFor();
  await page.waitForTimeout(1200);
  if (process.env.CAPTURE) await page.screenshot({ path: "../work/home.png" });
  await page.getByText("Compare images").click();
  async function run() {
    await page.getByText("Run analysis").click();
    await page.locator(".results,[role=alert]").first().waitFor();
    console.log((await page.locator("aside").innerText()).slice(0, 310));
    assert.equal(await page.locator("[role=alert]").count(), 0);
    assert.ok(await page.locator(".results button").count());
    assert.ok(
      !(await page.locator("aside").innerText()).includes("unavailable"),
    );
  }
  await run();
  await page.getByText("Candidate 1", { exact: false }).first().click();
  await page.getByText("Reveal reference").click();
  await page.locator(".truth").waitFor();
  if (process.env.CAPTURE)
    await page.screenshot({ path: "../work/comparison.png" });
  await page.getByText("Compare", { exact: true }).click();
  const range = page.locator(".slide");
  const bounds = await range.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 20);
  await page.mouse.down();
  for (const x of [0.8, 0.15, 0.5])
    await page.mouse.move(bounds.x + bounds.width * x, bounds.y + 20, {
      steps: 12,
    });
  await page.mouse.up();
  if (process.env.RECORD) {
    await page.waitForTimeout(600);
    await page.close();
    await page.video().saveAs("../docs/demo.webm");
    process.exitCode = 0;
  } else {
    await page.getByRole("link", { name: "Analyze" }).click();
    for (const i of [0, 1])
      await page
        .locator("input[type=file]")
        .nth(i)
        .setInputFiles("public/sites/67-" + i + ".png");
    await page.getByText("Open comparison").click();
    await run();
    await page.getByText("Research").click();
    await page.locator("table").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("link", { name: "Moontrace" }).click();
    await page.locator(".site").first().waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
} finally {
  await browser.close();
}
