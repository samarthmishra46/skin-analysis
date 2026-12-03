/**
 * Headless browser walkthrough of the hosted scan page (mock mode, dev fake face):
 *   pnpm --filter @repo/web e2e [baseUrl]
 * Uses the locally installed Chrome (CHROME_PATH to override). Screenshots → e2e/screenshots/.
 * FACE_IMAGE=/path/to/selfie.jpg uses a real photo (real MediaPipe landmarks) instead of the
 * synthetic face; it is only uploaded to `baseUrl`, so run against a mock-mode server.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
const synthetic = await sharp({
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
const image = process.env.FACE_IMAGE ? readFileSync(process.env.FACE_IMAGE) : synthetic;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});
const context = await browser.newContext({
  acceptDownloads: true,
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
  const photoAt = Date.now();
  await page
    .getByText(/Mapping facial zones|Analysing|Checking|Evaluating|Building/)
    .first()
    .waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await shot(page, "3-scanning");
  step("upload accepted, scan animation running");

  const widget = page.locator("skin-scan");
  // Live models can take a while (xAI responses are not streamed).
  await widget.getByText("All conditions together").waitFor({ timeout: 180_000 });
  await page.waitForTimeout(600);
  await shot(page, "4-results");
  step(
    `results rendered (Overview slide), ${((Date.now() - photoAt) / 1000).toFixed(1)} s after the photo`,
  );
  const layers = await widget.locator(".slide").first().locator("g.layer").count();
  if (layers < 1) throw new Error("no overlays on the Overview slide");
  step(`${layers} overlay layer(s) on the Overview slide`);

  const tabs = widget.getByRole("tab");
  const tabNames = await tabs.allTextContents();
  step(`tabs: ${tabNames.join(" | ")}`);
  const title = widget.locator(".detail-title");
  const viewer = widget.locator(".viewer");

  // Swipe (scroll the track by one slide) → Acne.
  await widget.locator(".track").evaluate((el) => el.scrollBy({ left: el.clientWidth }));
  await page.waitForFunction(
    () =>
      document.querySelector("skin-scan")?.shadowRoot?.querySelector(".detail-title")
        ?.textContent !== "Overview",
    null,
    { timeout: 5000 },
  );
  step(`swipe moved to: ${await title.textContent()}`);

  // Arrow through every slide and screenshot each.
  for (let i = 1; i < tabNames.length; i++) {
    await page.waitForTimeout(450);
    const name = (await title.textContent()) ?? `slide-${i}`;
    const selected = await widget.locator('[role="tab"][aria-selected="true"]').textContent();
    if (selected?.split(" ").slice(0, -1).join(" ") !== name)
      throw new Error(`tab "${selected}" out of sync with slide "${name}"`);
    // Viewport screenshot (an element/full-page capture re-lays-out the page mid-carousel).
    await viewer.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.screenshot({
      path: path.join(
        outDir,
        `5-${String(i).padStart(2, "0")}-${name.toLowerCase().replace(/\s+/g, "-")}.png`,
      ),
    });
    if (i < tabNames.length - 1) await widget.locator(".nav.next").click();
  }
  if (!(await widget.locator(".nav.next").isDisabled()))
    throw new Error("next should be disabled on the last slide");
  step(`stepped through ${tabNames.length - 1} category slides; tabs stayed in sync`);

  await tabs.first().click();
  await page.waitForTimeout(500);
  if ((await title.textContent()) !== "Overview")
    throw new Error("Overview tab did not select the overview");
  step("tapping a tab jumps back to Overview");

  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    widget.getByRole("button", { name: "Download PDF" }).click(),
  ]);
  const pdfPath = path.join(outDir, "report.pdf");
  await download.saveAs(pdfPath);
  const pdf = readFileSync(pdfPath);
  if (pdf.subarray(0, 5).toString() !== "%PDF-" || pdf.length < 20_000)
    throw new Error(`bad PDF (${pdf.length} bytes)`);
  writeFileSync(path.join(outDir, "report-name.txt"), download.suggestedFilename());
  step(`PDF downloaded: ${download.suggestedFilename()} (${Math.round(pdf.length / 1024)} kB)`);

  const treat = page.locator("skin-scan").getByRole("button", { name: "Treat these issues" });
  if (await treat.count()) {
    const t0 = Date.now();
    await treat.click();
    // Products (live ranking can take ~30 s; it was prefetched when results appeared).
    const product = widget.locator("article.product").first();
    const failed = widget.locator(".error");
    await Promise.race([
      product.waitFor({ timeout: 120_000 }),
      failed.waitFor({ timeout: 120_000 }).then(async () => {
        await shot(page, "6-routine");
        throw new Error(`routine failed: ${await failed.textContent()}`);
      }),
    ]);
    const count = await widget.locator("article.product").count();
    await page.waitForTimeout(400);
    await shot(page, "6-routine");
    step(
      `routine shows ${count} products (${((Date.now() - t0) / 1000).toFixed(1)}s after tapping)`,
    );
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
