/**
 * Headless walkthrough of the brand dashboard with the seeded demo login:
 *   pnpm db:seed && pnpm --filter @repo/web e2e:dashboard [baseUrl]
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { connectDb, disconnectDb, KnowledgeDoc } from "@repo/db";
import { DEMO_USER } from "@repo/db/demo-user";
import { config } from "dotenv";

config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });
import { chromium, type Page } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3000";
const outDir = path.join(import.meta.dirname, "screenshots");
mkdirSync(outDir, { recursive: true });
const shot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true });
const step = (m: string) => console.log(`✓ ${m}`);

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
});
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));

try {
  await page.goto(`${base}/dashboard`);
  await page.waitForURL(/\/login/);
  await page.waitForLoadState("networkidle"); // let React hydrate before submitting
  step("unauthenticated /dashboard redirects to /login");
  await page.getByLabel("Email").fill(DEMO_USER.email);
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("alert").filter({ hasText: "Incorrect email or password" }).waitFor();
  step("wrong password rejected");
  await page.getByLabel("Password").fill(DEMO_USER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/dashboard$/);
  await page.getByText("Scans per day").waitFor();
  await page.waitForTimeout(1200);
  await shot(page, "d1-overview");
  const bars = await page.locator(".recharts-bar-rectangle").count();
  step(`overview rendered with ${bars} chart bars`);

  await page.getByRole("link", { name: "Widget" }).click();
  await page.getByText("Live preview").waitFor();
  await page.getByLabel("Heading").fill("Find your perfect routine");
  await page.waitForTimeout(1500);
  const previewHeading = await page
    .locator("skin-scan")
    .evaluate((el) => el.shadowRoot?.textContent ?? "");
  if (!previewHeading.includes("Find your perfect routine"))
    throw new Error("live preview did not update");
  await shot(page, "d2-widget");
  step("widget editor live preview updates as you type");

  await page.getByRole("link", { name: "Catalog" }).click();
  await page.getByText("Helps with").first().waitFor();
  await page.getByRole("button", { name: "Edit tags" }).first().click();
  await page.getByRole("dialog").waitFor();
  await shot(page, "d3-catalog-edit");
  await page.keyboard.press("Escape");
  step("catalog table + tag editor dialog");

  await page.getByRole("link", { name: "API keys" }).click();
  await page.getByText("Create a key").waitFor();
  await shot(page, "d4-keys");
  step("API keys page");

  await page.getByRole("link", { name: "Billing" }).click();
  await page.getByRole("heading", { name: "Plan & billing" }).waitFor();
  await shot(page, "d5-billing");
  step("billing page");

  await page.getByRole("link", { name: "Knowledge base" }).click();
  await page.getByRole("heading", { name: "Knowledge base" }).waitFor();
  await page.getByRole("link", { name: "Dark circles" }).click();
  await page
    .getByLabel("Appearance on different skin tones")
    .fill("E2E draft text (not clinical guidance).");
  await page.getByRole("button", { name: "Save as new draft" }).click();
  await page
    .getByRole("status")
    .filter({ hasText: /Saved draft v\d+/ })
    .waitFor();
  await shot(page, "d6-knowledge");
  step("knowledge base editor saves a new draft version (not published)");

  if (errors.length) console.log("page errors:\n  " + errors.join("\n  "));
  console.log(`\nScreenshots in ${outDir}`);
} catch (err) {
  await shot(page, "d-failure");
  console.error("✗", err instanceof Error ? err.message : err, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  // Remove the draft this test created so reviewers never see test text.
  await connectDb();
  await KnowledgeDoc.deleteMany({ appearanceBySkinTone: /^E2E draft text/ });
  await disconnectDb();
}
