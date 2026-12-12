import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const PASS = "amber-lantern-quartz-harbor-47";
const errors: string[] = [];

test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterEach(() => expect(errors).toEqual([]));

async function seal(page: Page, opts: { pin?: string; shares?: boolean } = {}) {
  await page.goto("/");
  await page.getByRole("button", { name: "Chest X-ray (drawn)" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Asha Test");
  await page.getByLabel("Blood group", { exact: true }).selectOption("B+");
  await page.getByLabel("Notes", { exact: true }).fill("Private diagnosis note");
  await page.getByRole("button", { name: "Add" }).first().click();
  await page.getByLabel("Allergies: Substance", { exact: true }).fill("Penicillin");
  await page.getByLabel("Allergies: Severity", { exact: true }).selectOption("severe");
  await page.getByLabel("Passphrase", { exact: true }).fill(PASS);
  if (opts.pin) {
    await page.getByLabel("Emergency layer", { exact: true }).check();
    await page.getByLabel("PIN", { exact: true }).fill(opts.pin);
  }
  if (opts.shares) await page.getByLabel("Recovery shares", { exact: true }).check();
  await page.getByRole("button", { name: "Lock the record into the scan" }).click();
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download the vault picture/ }).click();
  return dl;
}

async function openFile(page: Page, path: string) {
  await page.goto("/");
  await page.getByRole("tab", { name: "Open a record" }).click();
  await page.locator('input[type="file"]').first().setInputFiles(path);
}

test("hide, download, reload, open: the record comes back", async ({ page }, info) => {
  const file = info.outputPath("vault.png");
  await (await seal(page)).saveAs(file);
  await expect(page.getByRole("img", { name: /Chest X-ray/ })).toBeVisible();
  await openFile(page, file);
  await page.getByLabel("Passphrase", { exact: true }).fill(PASS);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByText("Asha Test")).toBeVisible();
  await expect(page.getByText("Private diagnosis note")).toBeVisible();
  await expect(page.getByLabel("Blood group B+")).toBeVisible();
});

test("a wrong passphrase gets one plain refusal and shows nothing", async ({ page }, info) => {
  const file = info.outputPath("vault.png");
  await (await seal(page)).saveAs(file);
  await openFile(page, file);
  await page.getByLabel("Passphrase", { exact: true }).fill("not the passphrase at all");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("wrong passphrase");
  await expect(page.getByText("Asha Test")).toHaveCount(0);
});

test("the emergency PIN shows blood group and severe allergies only", async ({ page }, info) => {
  const file = info.outputPath("vault.png");
  await (await seal(page, { pin: "482916" })).saveAs(file);
  await expect(page.getByRole("img", { name: "Emergency wallet card preview" })).toBeVisible();
  await openFile(page, file);
  await page.getByRole("tab", { name: "Emergency PIN" }).click();
  await page.getByLabel("PIN", { exact: true }).fill("482916");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Emergency layer" })).toBeVisible();
  await expect(page.getByLabel("Blood group B+")).toBeVisible();
  await expect(page.getByText("Penicillin")).toBeVisible();
  await expect(page.getByText("Private diagnosis note")).toHaveCount(0);
});

test("two recovery shares open the vault with no passphrase", async ({ page }, info) => {
  const file = info.outputPath("vault.png");
  const dl = await seal(page, { shares: true });
  const shares = await page.locator("li .mono").allInnerTexts();
  expect(shares).toHaveLength(3);
  await dl.saveAs(file);
  await openFile(page, file);
  await page.getByRole("tab", { name: "Two shares" }).click();
  await page.getByLabel("First share", { exact: true }).fill(shares[0].replace(/^\d\.\s*/, ""));
  await page.getByLabel("Second share", { exact: true }).fill(shares[2].replace(/^\d\.\s*/, ""));
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByText("Asha Test")).toBeVisible();
});

test("a weak passphrase cannot lock the record", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Brain MRI (drawn)" }).click();
  await page.getByLabel("Passphrase", { exact: true }).fill("password1");
  await expect(page.getByRole("button", { name: "Lock the record into the scan" })).toBeDisabled();
});

test("a file that is not a picture is refused plainly", async ({ page }, info) => {
  await page.goto("/");
  const bad = info.outputPath("bad.png");
  writeFileSync(bad, "this is text, not a picture ".repeat(30));
  await page.locator('input[type="file"]').first().setInputFiles(bad);
  await expect(page.getByRole("alert")).toBeVisible();
});

test("nothing is kept in the browser or the address, and nothing is sent", async ({ page }, info) => {
  const sent: string[] = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.origin !== "http://localhost:4312" && u.protocol !== "blob:" && u.protocol !== "data:") sent.push(r.url()); if (r.method() !== "GET") sent.push(r.method() + " " + r.url()); });
  await (await seal(page, { pin: "482916" })).saveAs(info.outputPath("v.png"));
  const kept = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    hash: location.hash,
    search: location.search,
    idb: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
  }));
  expect(kept).toEqual({ local: 0, session: 0, hash: "", search: "", idb: 0, caches: 0 });
  expect(sent).toEqual([]);
});

test("keys: J and K move between views, ? opens the list, and typing is left alone", async ({ page }) => {
  await seal(page);
  await page.getByRole("button", { name: "Split" }).click();
  await page.keyboard.press("j");
  await expect(page.getByRole("button", { name: "Changes ×100" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("d");
  await expect(page.getByRole("button", { name: "Split" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByLabel("Name", { exact: true }).fill("jjj");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("jjj");
  await expect(page.getByRole("button", { name: "Split" })).toHaveAttribute("aria-pressed", "true");
});

test("the changes view and bit planes render", async ({ page }) => {
  await seal(page);
  await page.getByRole("button", { name: "Bit plane" }).click();
  await page.keyboard.press("3");
  await expect(page.getByText("Bit 3")).toBeVisible();
  await page.getByRole("button", { name: "Changes ×100" }).click();
  await expect(page.locator("canvas.film")).toBeVisible();
});

test("phone layout has no sideways scrolling and the lock button is reachable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: "Dental panoramic (drawn)" }).click();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Lock the record into the scan" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Lock the record into the scan" })).toBeVisible();
});

test("the measured page loads real numbers", async ({ page }) => {
  await page.goto("/rigor");
  await expect(page.getByRole("heading", { name: "Measured" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Round trip" })).toBeVisible();
  await expect(page.getByText("12 of 12").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Limits" })).toBeVisible();
});

test("no italics anywhere", async ({ page }) => {
  await page.goto("/");
  const italic = await page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => getComputedStyle(e).fontStyle !== "normal").length);
  expect(italic).toBe(0);
});
