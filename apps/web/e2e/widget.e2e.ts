/**
 * Headless browser walkthrough of the hosted scan page (mock mode, dev fake face):
 *   pnpm --filter @repo/web e2e [baseUrl]
 * Uses the locally installed Chrome (CHROME_PATH to override). Screenshots → e2e/screenshots/.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import sharp from "sharp";

const base = process.argv[2] ?? "http://localhost:3000";
const outDir = path.join(import.meta.dirname, "screenshots");
mkdirSync(outDir, { recursive: true });
const shot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true });
const step = (msg: string) => console.log(`✓ ${msg}`);

// A warm, face-coloured synthetic image (no real person). dev-fake-face supplies the mesh.
const image = await sharp({
  create: { width: 900, height: 1200, channels: 3, background: { r: 176, g: 128, b: 98 } },
})
  .composite([
    {
      input: Buffer.from(
        `<svg width="900" height="1200"><ellipse cx="450" cy="560" rx="270" ry="360" fill="#c99677"/><ellipse cx="350" cy="470" rx="45" ry="22" fill="#3b2a22"/><ellipse cx="550" cy="470" rx="45" ry="22" fill="#3b2a22"/><path d="M380 770 Q450 820 520 770" stroke="#8a4b45" stroke-width="18" fill="none"/></svg>`,
      ),
    },
  ])
  .jpeg()
  .toBuffer();

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  permissions: ["camera"],
});
const page = await context.newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

try {
  await page.goto(`${base}/s/demo?devFakeFace=1`, { waitUntil: "networkidle" });
  await page.locator("skin-scan").getByRole("button", { name: "Analyse my skin" }).click();
  step("opened the scanner");
  await page.getByText("I am 18 or older").click();
  await page.getByText("I agree to my photo being analysed").click();
  await shot(page, "1-consent");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText("Face the camera in soft", { exact: false }).first().waitFor();
  step("consent recorded, capture step shown");
  // Fake camera: test pattern (no face) → the gate keeps the shutter disabled.
  await page
    .getByText(/Position your face|Starting camera|Getting ready/)
    .first()
    .waitFor({ timeout: 60_000 });
  await page.waitForTimeout(2500);
  await shot(page, "2-camera");
  const shutterDisabled = await page
    .getByRole("button", { name: "Take photo" })
    .isDisabled()
    .catch(() => true);
  if (!shutterDisabled) throw new Error("shutter should be disabled without a face");
  step("camera running; shutter gated while no face is visible");

  await page
    .locator("skin-scan")
    .locator("#ss-file")
    .setInputFiles({ name: "selfie.jpg", mimeType: "image/jpeg", buffer: image });
  await page
    .getByText(/Mapping facial zones|Analysing|Checking|Evaluating|Building/)
    .first()
    .waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await shot(page, "3-scanning");
  step("upload accepted, scan animation running");

  await page
    .getByText("Your skin analysis", { exact: false })
    .first()
    .waitFor({ timeout: 60_000 })
    .catch(() => {});
  await page.getByText("Skin score").waitFor({ timeout: 60_000 });
  await shot(page, "4-results");
  step("results rendered");
  const markers = await page.locator("skin-scan").locator("g.marker").count();
  if (markers < 1) throw new Error("no markers on the photo");
  step(`${markers} marker(s) on the photo`);
  await page.locator("skin-scan").locator("g.marker").first().click();
  await page.locator("skin-scan").locator(".card-sheet").waitFor();
  await shot(page, "5-card");
  step("tapping a marker opens the concern card");
  await page.locator("skin-scan").getByRole("button", { name: "Close" }).last().click();

  const treat = page.locator("skin-scan").getByRole("button", { name: "Treat these issues" });
  if (await treat.count()) {
    await treat.click();
    await page.waitForTimeout(3000);
    await shot(page, "6-routine");
    step("treat button opens the routine view");
  }
  const relevant = errors.filter((e) => !/favicon|DevTools|webgl|GPU|wasm streaming/i.test(e));
  if (relevant.length) console.log("page errors:\n  " + relevant.join("\n  "));
  console.log(`\nScreenshots in ${outDir}`);
} catch (err) {
  await shot(page, "failure");
  console.error("✗", err instanceof Error ? err.message : err);
  console.error("errors:", errors.join("\n"));
  process.exitCode = 1;
} finally {
  await browser.close();
}
