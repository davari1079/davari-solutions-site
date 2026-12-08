import { expect, test } from "@playwright/test";
import fs from "node:fs";

const transitionOverlay = (page) => page.locator(".fixed.inset-0.z-\\[100\\]");

async function waitForInitialTransition(page) {
  await expect(transitionOverlay(page)).toHaveCount(0, { timeout: 4_000 });
}

test("main contact controls navigate to the Engineering contact section", async ({ page }) => {
  await page.goto("/");
  await waitForInitialTransition(page);

  await page.locator("header nav").first().getByRole("button", { name: "Contact", exact: true }).click();
  await expect(page).toHaveURL(/#contact$/);
  await expect(transitionOverlay(page)).toBeVisible();
  await expect(page.locator("#contact")).toBeInViewport();

  const positions = await page.evaluate(() => ({
    headerBottom: document.querySelector("header").getBoundingClientRect().bottom,
    contactTop: document.querySelector("#contact").getBoundingClientRect().top,
  }));
  expect(positions.contactTop).toBeGreaterThanOrEqual(positions.headerBottom - 1);

  await page.goto("/");
  await waitForInitialTransition(page);
  await page.getByRole("button", { name: "Request a Consultation", exact: true }).last().click();
  await expect(page).toHaveURL(/#contact$/);
  await expect(page.locator("#contact")).toBeInViewport();
});

test("Engineering and TECH cross-navigation targets the correct contact sections", async ({ page }) => {
  await page.goto("/");
  await waitForInitialTransition(page);

  await page.getByRole("button", { name: "TECH Solutions Inquiry", exact: true }).click();
  await expect(page).toHaveURL(/#tech-contact$/);
  await expect(page.locator("#tech-contact")).toBeInViewport();
  await expect(page.getByText("Start a TECH Solutions conversation")).toBeVisible();

  await page.goto("/#tech-solutions");
  await waitForInitialTransition(page);
  await page.getByRole("button", { name: "ENG Solutions Inquiry", exact: true }).click();
  await expect(page).toHaveURL(/#contact$/);
  await expect(page.locator("#contact")).toBeInViewport();
});

test("TECH contact controls stay on the TECH page", async ({ page }) => {
  await page.goto("/#tech-solutions");
  await waitForInitialTransition(page);

  await page.locator("header nav").first().getByRole("button", { name: "Contact", exact: true }).click();
  await expect(page).toHaveURL(/#tech-contact$/);
  await expect(page.locator("#tech-contact")).toBeInViewport();
  await expect(page.getByText("Start a TECH Solutions conversation")).toBeVisible();

  await page.goto("/#tech-solutions");
  await waitForInitialTransition(page);
  await page.getByRole("button", { name: "Contact DavAri", exact: true }).click();
  await expect(page).toHaveURL(/#tech-contact$/);
  await expect(page.locator("#tech-contact")).toBeInViewport();

  await page.goto("/#tech-solutions");
  await waitForInitialTransition(page);
  await page.locator("header nav").first().getByRole("button", { name: "Request a Consultation", exact: true }).click();
  await expect(page).toHaveURL(/#tech-contact$/);
});

test("email subjects and telephone links match the approved configuration", async ({ page }) => {
  await page.goto("/#contact");
  await waitForInitialTransition(page);
  await expect(page.locator('#contact a[href="mailto:info@davarisolutions.com?subject=ENG%20Solutions%20Inquiry"]')).toHaveCount(1);
  await expect(page.locator('#contact a[href="tel:+17709136865"]')).toHaveCount(1);
  await expect(page.locator("#contact")).toContainText("(770)-913-6865");

  await page.goto("/#tech-contact");
  await waitForInitialTransition(page);
  await expect(page.locator('a[href="mailto:info@davarisolutions.com?subject=TECH%20Solutions%20Inquiry"]')).toHaveCount(2);
  await expect(page.locator('a[href="tel:+17709136865"]')).toHaveCount(1);
});

test("Back, Forward, refresh, and direct contact links preserve page and destination", async ({ page }) => {
  await page.goto("/");
  await waitForInitialTransition(page);
  await page.getByRole("button", { name: "TECH Solutions Inquiry", exact: true }).click();
  await expect(page).toHaveURL(/#tech-contact$/);

  await page.getByRole("button", { name: "ENG Solutions Inquiry", exact: true }).click();
  await expect(page).toHaveURL(/#contact$/);

  await page.goBack();
  await expect(page).toHaveURL(/#tech-contact$/);
  await expect(page.getByText("Start a TECH Solutions conversation")).toBeVisible();
  await expect(page.locator("#tech-contact")).toBeInViewport();

  await page.goForward();
  await expect(page).toHaveURL(/#contact$/);
  await expect(page.locator("#contact")).toBeInViewport();

  await page.reload();
  await waitForInitialTransition(page);
  await expect(page.locator("#contact")).toBeInViewport();

  await page.goto("/#tech-contact");
  await waitForInitialTransition(page);
  await expect(page.getByText("Start a TECH Solutions conversation")).toBeVisible();
  await expect(page.locator("#tech-contact")).toBeInViewport();
});

test("mobile navigation reaches both contact destinations without horizontal layout overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await waitForInitialTransition(page);

  await page.locator("header nav").last().getByRole("button", { name: "Contact", exact: true }).click();
  await expect(page).toHaveURL(/#contact$/);
  await expect(page.locator("#contact")).toBeInViewport();

  await page.goto("/#tech-solutions");
  await waitForInitialTransition(page);
  await page.locator("header nav").last().getByRole("button", { name: "Contact", exact: true }).click();
  await expect(page).toHaveURL(/#tech-contact$/);
  await expect(page.locator("#tech-contact")).toBeInViewport();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("CIF workflow, validation, guidance, download, and submission subject remain intact", async ({ page }) => {
  await page.goto("/");
  await waitForInitialTransition(page);
  await page.getByRole("button", { name: "Complete Customer Intake Form (CIF)", exact: true }).first().click();
  await expect(page).toHaveURL(/#cif$/);
  await expect(page.getByRole("heading", { name: "Complete Customer Intake Form (CIF)" })).toBeVisible();
  await page.getByRole("button", { name: "Start CIF", exact: true }).click();
  await expect(page.getByText("Customer Intake Form", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Field guidance" }).first()).toBeVisible();

  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Required before continuing.").first()).toBeVisible();
  await expect(page).toHaveURL(/#cif-page-1$/);

  await page.getByRole("button", { name: "Exit CIF", exact: true }).click();
  await expect(page).not.toHaveURL(/#cif/);
  await expect(page.getByRole("link", { name: "Download Customer Intake Form (CIF)" }).first()).toHaveAttribute("href", "/DavAri_Intake_Form_Rev2.pdf");

  const source = fs.readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  expect(source).toContain("DavAri CIF Submission - ${data.companyName}");
  expect(source).toContain("window.location.href = mailto;");
});

test("pages load without console errors or failed first-party assets", async ({ page }) => {
  const consoleErrors = [];
  const failedRequests = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("requestfailed", (request) => failedRequests.push(`${request.url()} ${request.failure()?.errorText}`));

  for (const route of ["/", "/#contact", "/#tech-solutions", "/#tech-contact", "/credentials"]) {
    await page.goto(route);
    await waitForInitialTransition(page);
  }

  expect(consoleErrors).toEqual([]);
  expect(failedRequests).toEqual([]);
});
