import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { CIF_DRAFT_KEY } from "../src/cifDraft.js";

const company = "Synthetic CIF Company";
const confirmation = "Starting fresh will permanently delete your previously saved CIF draft. Do you want to continue?";
const unavailable = "Automatic saving is unavailable in this browser.";

const pages = [
  {
    text: {
      companyName: company, contactName: "Synthetic Contact", email: "cif@example.invalid", phone: "770-555-0100",
      fixtureManufacturer: "Fixture Test Co", fixtureModel: "FIX-1", controlModel: "CTRL-2",
      driverManufacturer: "Driver Test Co", driverModel: "DRV-3", driverOutput: "24V", outputsPerDriver: "2",
      ledForwardVoltage: "20V", currentLimiting: "Test resistor",
    },
    select: {
      preferredContact: "Either", fixtureType: "Panel", fixtureInputVoltage: "277V", ipRating: "IP65",
      controlType: "DALI", mountingType: "Surface", driverOutputType: "Constant Voltage (CV)",
      driverInputVoltage: "120V", dimmingMethod: "PWM",
    },
    checks: {},
  },
  {
    text: {
      dailyHours: "8 hours per day", geographicLocation: "Synthetic Test Site",
      issueOther: "Synthetic issue", dateFirstObserved: "2026-11-20", failureRate: "3 of 25",
      detailedDescription: "Synthetic CIF check\nTwo lines of diagnostic notes.",
    },
    select: { repeatable: "Yes", electricalInputVoltage: "277V", lineFrequency: "60Hz", surgeProtection: "Yes", groundingCondition: "Verified Good" },
    checks: {
      applicationConditions: ["Commercial", "Indoor"],
      issueTypes: ["No Output", "Other"],
      recentElectricalEvents: ["Power Surge", "Power Outage"],
    },
  },
  {
    text: { labResults: "Synthetic bench result", replacementResults: "Synthetic replacement result", additionalNotes: "Synthetic notes for review." },
    select: { labTesting: "Yes", replacementInstalled: "No", expectedTurnaround: "Within 1 week", priority: "High" },
    checks: { requestedServices: ["Failure Analysis", "Consultation"] },
  },
];

const expectedAnswers = Object.assign({}, ...pages.map(({ text, select, checks }) => ({ ...text, ...select, ...checks })));
const field = (page, name) => page.locator(`[name="${name}"]`);
const button = (page, name) => page.getByRole("button", { name, exact: true });
const checkbox = (page, group, name) => {
  const scope = group === "recentElectricalEvents"
    ? page.locator("section").filter({ has: page.getByRole("heading", { name: "Electrical & Installation" }) })
    : page.locator(`#${group}`);
  return scope.getByRole("checkbox", { name, exact: true });
};
const rawDraft = (page) => page.evaluate((key) => localStorage.getItem(key), CIF_DRAFT_KEY);
const readDraft = async (page) => JSON.parse(await rawDraft(page));

test.use({ actionTimeout: 8_000 });

async function start(page) {
  await page.goto("/#cif");
  await button(page, "Start CIF").click();
}

async function fillPage(page, index) {
  const values = pages[index];
  for (const [group, choices] of Object.entries(values.checks)) {
    for (const choice of choices) {
      await checkbox(page, group, choice).check();
    }
  }
  for (const [name, value] of Object.entries(values.text)) {
    await field(page, name).fill(value);
  }
  for (const [name, value] of Object.entries(values.select)) {
    await field(page, name).selectOption(value);
  }
}

async function verifyPage(page, index) {
  const values = pages[index];
  for (const [name, value] of Object.entries({ ...values.text, ...values.select })) {
    await expect(field(page, name)).toHaveValue(value);
  }
  for (const [group, choices] of Object.entries(values.checks)) {
    for (const choice of choices) {
      await expect(checkbox(page, group, choice)).toBeChecked();
    }
  }
}

async function completeForm(page) {
  await fillPage(page, 0);
  await button(page, "Next").click();
  await fillPage(page, 1);
  await button(page, "Next").click();
  await fillPage(page, 2);
}

async function mockStorageFailures(page, operations) {
  await page.addInitScript(({ key, operations }) => {
    window.cifStorageFailures = operations;
    for (const method of ["getItem", "setItem", "removeItem"]) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function (name, ...args) {
        if (name === key && window.cifStorageFailures.includes(method)) {
          throw new DOMException("Synthetic storage failure", "SecurityError");
        }
        return original.call(this, name, ...args);
      };
    }
  }, { key: CIF_DRAFT_KEY, operations });
}

async function observeEmailHandoffs(page) {
  const cdp = await page.context().newCDPSession(page);
  const captured = [];
  await cdp.send("Page.enable");
  cdp.on("Page.frameRequestedNavigation", ({ url }) => {
    if (url.startsWith("mailto:")) captured.push(new URL(url));
  });
  return captured;
}

test("saves each edit immediately, reports saving and the confirmed timestamp, and resumes after refresh", async ({ page }) => {
  await start(page);
  expect(await rawDraft(page)).toBeNull();
  await field(page, "companyName").fill(company);
  await expect(page.getByRole("status")).toContainText("Saving…");
  const firstSave = await readDraft(page);
  expect(firstSave.answers.companyName).toBe(company);
  expect(firstSave.page).toBe(0);
  await expect(page.getByRole("status")).toContainText("Progress saved");
  await expect(page.locator("time")).toHaveAttribute("datetime", firstSave.savedAt);

  await field(page, "companyName").fill(company + " Updated");
  await page.reload();
  await expect(button(page, "Resume saved form")).toBeVisible();
  const stored = await readDraft(page);
  expect(stored.answers.companyName).toBe(company + " Updated");
  await expect(page.locator("time")).toHaveAttribute("datetime", stored.savedAt);
  await button(page, "Resume saved form").click();
  await expect(page.getByRole("status")).toContainText("Saved draft restored");
  await expect(field(page, "companyName")).toHaveValue(company + " Updated");
  expect(await readDraft(page)).toEqual(stored);
});

test("reopens the same browser profile and restores all 44 fields and the saved page", async ({ baseURL }) => {
  test.setTimeout(60_000);
  const profile = await mkdtemp(join(tmpdir(), "davari-cif-test-"));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, { baseURL, headless: true, viewport: { width: 1280, height: 800 } });
    context.setDefaultTimeout(8_000);
    let page = context.pages()[0];
    await start(page);
    await completeForm(page);
    const saved = await readDraft(page);
    expect(Object.keys(saved.answers)).toHaveLength(44);
    expect(saved.answers).toEqual(expectedAnswers);
    expect(saved.page).toBe(2);
    expect(saved.scrollTop).toBeGreaterThan(0);
    await context.close();

    context = await chromium.launchPersistentContext(profile, { baseURL, headless: true, viewport: { width: 1280, height: 800 } });
    context.setDefaultTimeout(8_000);
    page = context.pages()[0];
    await page.goto("/#cif-page-1");
    await button(page, "Resume saved form").click();
    await expect(page).toHaveURL(/#cif-page-3$/);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await verifyPage(page, 2);
    await button(page, "Back").click();
    await verifyPage(page, 1);
    await button(page, "Back").click();
    await verifyPage(page, 0);
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
});

test("Start fresh keeps answers until confirmed and clears only the CIF key", async ({ page }) => {
  await start(page);
  await field(page, "companyName").fill(company);
  await page.evaluate(() => localStorage.setItem("unrelated-site-test", "keep"));
  const saved = await rawDraft(page);
  await page.reload();
  await button(page, "Start fresh").click();
  await expect(page.getByText(confirmation, { exact: true })).toBeVisible();
  expect(await rawDraft(page)).toBe(saved);
  await button(page, "Cancel").click();
  expect(await rawDraft(page)).toBe(saved);
  await button(page, "Start fresh").click();
  await button(page, "Start fresh").click();
  await expect(page).toHaveURL(/#cif-page-1$/);
  await expect(field(page, "companyName")).toHaveValue("");
  expect(await rawDraft(page)).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("unrelated-site-test"))).toBe("keep");
});

test("direct links and history cannot skip incomplete pages; website exits preserve drafts", async ({ page }) => {
  await page.goto("/#cif-page-3");
  await expect(button(page, "Submit CIF by Email")).toHaveCount(0);
  await button(page, "Start CIF").click();
  await button(page, "Next").click();
  await expect(field(page, "companyName")).toBeFocused();
  await fillPage(page, 0);
  await button(page, "Next").click();
  await button(page, "Next").click();
  await expect(page.getByRole("checkbox", { name: "Commercial", exact: true })).toBeFocused();
  await fillPage(page, 1);
  await button(page, "Next").click();
  await page.goBack();
  await expect(page).toHaveURL(/#cif-page-2$/);
  await page.goForward();
  await expect(page).toHaveURL(/#cif-page-3$/);
  await page.goBack();
  await field(page, "detailedDescription").fill("");
  await page.goForward();
  await expect(page).toHaveURL(/#cif-page-2$/);
  await expect(field(page, "detailedDescription")).toBeFocused();
  await field(page, "detailedDescription").fill("Synthetic repaired description");
  await button(page, "Next").click();
  await button(page, "Submit CIF by Email").click();
  await expect(field(page, "labTesting")).toBeFocused();

  const saved = await rawDraft(page);
  await button(page, "Exit CIF").click();
  await expect(page).not.toHaveURL(/#cif/);
  await page.goBack();
  await button(page, "Resume saved form").click();
  await expect(page).toHaveURL(/#cif-page-3$/);
  await page.locator("header").getByRole("button", { name: "Back to Website", exact: true }).click();
  await expect(page).not.toHaveURL(/#cif/);
  expect(await rawDraft(page)).toBe(saved);
});

for (const failure of ["getItem", "setItem"]) {
  test(`storage ${failure} failure displays a warning and still allows the email handoff`, async ({ page }) => {
    await mockStorageFailures(page, [failure]);
    const handoffs = await observeEmailHandoffs(page);
    await page.goto("/#cif");
    if (failure === "getItem") await expect(page.getByText(unavailable, { exact: false })).toBeVisible();
    await button(page, "Start CIF").click();
    await completeForm(page);
    await expect(page.getByRole("status")).toContainText("Progress cannot be saved");
    await expect(page.locator("time")).toHaveCount(0);
    await button(page, "Submit CIF by Email").click();
    await expect.poll(() => handoffs.length).toBe(1);
    await expect(page.getByRole("heading", { name: "Send your prepared email" })).toBeVisible();
  });
}

test("a malformed draft stays intact while the customer continues without saving", async ({ page }) => {
  const malformed = '{"version":1,"page":2,"answers":{"companyName":null}}';
  await page.goto("/");
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: CIF_DRAFT_KEY, value: malformed });
  await page.goto("/#cif");
  await expect(page.getByRole("alert")).toContainText("could not be read");
  await button(page, "Start fresh").click();
  await button(page, "Cancel").click();
  await button(page, "Continue without saving").click();
  await field(page, "companyName").fill(company);
  await expect(page.getByRole("status")).toContainText("Progress cannot be saved");
  expect(await rawDraft(page)).toBe(malformed);
});

test("email draft stays until explicit confirmation, including when removal fails", async ({ page }) => {
  test.setTimeout(60_000);
  await mockStorageFailures(page, []);
  const handoffs = await observeEmailHandoffs(page);
  const outbound = [];
  const errors = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) outbound.push({ url: request.url(), body: request.postData() });
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await start(page);
  await completeForm(page);
  await expect(page.getByRole("status")).toContainText("Progress saved");
  const saved = await rawDraft(page);
  expect(handoffs).toHaveLength(0);
  await button(page, "Submit CIF by Email").click();
  await expect.poll(() => handoffs.length).toBe(1);
  expect(handoffs[0].pathname).toBe("info@davarisolutions.com");
  expect(handoffs[0].searchParams.get("subject")).toBe("DavAri CIF Submission - " + company);
  expect(handoffs[0].searchParams.get("body")).toContain("REQUESTED SERVICES");
  expect(handoffs[0].searchParams.get("body")).toContain(pages[2].text.additionalNotes);
  expect(await rawDraft(page)).toBe(saved);
  await expect(page.getByRole("heading", { name: "Send your prepared email" })).toBeVisible();
  await button(page, "Keep my saved draft").click();
  await expect(field(page, "additionalNotes")).toHaveValue(pages[2].text.additionalNotes);
  expect(await rawDraft(page)).toBe(saved);

  await page.reload();
  expect(await rawDraft(page)).toBe(saved);
  await button(page, "Start fresh").click();
  await page.evaluate(() => { window.cifStorageFailures = ["removeItem"]; });
  await button(page, "Start fresh").click();
  await expect(page.getByRole("alert")).toContainText("The saved draft could not be deleted");
  expect(await rawDraft(page)).toBe(saved);
  await button(page, "Cancel").click();
  await button(page, "Resume saved form").click();
  await button(page, "Submit CIF by Email").click();
  await button(page, "I have successfully sent my CIF").click();
  await expect(page.getByRole("alert")).toContainText("The saved draft could not be deleted");
  expect(await rawDraft(page)).toBe(saved);
  await page.evaluate(() => {
    window.cifStorageFailures = [];
    localStorage.setItem("unrelated-site-test", "keep");
  });
  await button(page, "I have successfully sent my CIF").click();
  await expect(page.getByRole("status")).toContainText("You confirmed that you sent your CIF");
  expect(await rawDraft(page)).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("unrelated-site-test"))).toBe("keep");
  expect(outbound.some(({ url, body }) => [url, body ?? ""].some((value) => /Synthetic(?:%20|\+| )CIF|cif(?:%40|@)example\.invalid/i.test(value)))).toBe(false);
  expect(errors).toEqual([]);
});

test("mobile CIF status, guidance and PDF remain available", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  await field(page, "companyName").fill(company);
  await expect(page.getByRole("status")).toContainText("Progress saved");
  await expect(page.getByRole("button", { name: "Field guidance" }).first()).toBeVisible();
  await page.reload();
  await button(page, "Resume saved form").click();
  await expect(field(page, "companyName")).toHaveValue(company);
  await completeForm(page);
  const handoffs = await observeEmailHandoffs(page);
  await button(page, "Submit CIF by Email").click();
  await expect.poll(() => handoffs.length).toBe(1);
  await expect(button(page, "Keep my saved draft")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await button(page, "Keep my saved draft").click();
  const pdf = await page.request.get("/DavAri_Intake_Form_Rev2.pdf");
  expect(pdf.ok()).toBe(true);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
});
