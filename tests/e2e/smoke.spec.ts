import { expect, test, type Page } from "@playwright/test";

async function assertAlive(page: Page, errors: string[]) {
  await expect(page.getByRole("heading", { name: "Expense Monitor" })).toBeVisible();
  const text = await page.locator("body").innerText();
  expect(text.includes("Expense Monitor")).toBeTruthy();
  expect(text.length).toBeGreaterThan(40);
  expect(text).not.toContain("This page couldn’t load");
  expect(errors, errors.join("\n")).toEqual([]);
}

test("scale fixture stays alive through the main interactions", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto("/?fixture=scale");
  await expect(page.locator(".statusLine")).toContainText("cash rows");
  await assertAlive(page, errors);
  await expect(page.getByRole("button", { name: "Planner", exact: true })).toHaveCount(0);

  for (const tab of ["Overview", "Spending", "Cash flow", "Investments", "Activity"]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    await assertAlive(page, errors);
  }

  await page.getByRole("button", { name: "Overview", exact: true }).click();
  for (const preset of ["This month", "Last month", "YTD", "2026", "Last 12 months", "All time"]) {
    await page.getByRole("button", { name: preset, exact: true }).click();
    await assertAlive(page, errors);
  }
  await page.getByRole("button", { name: "2026", exact: true }).click();

  for (const account of ["Chase", "Wells Fargo", "Gemini", "Apple Card", "All cards & bank"]) {
    await page.getByRole("button", { name: account, exact: true }).click();
    await assertAlive(page, errors);
  }

  const categories = page.locator("article.panel").filter({ hasText: "Categories" }).locator("button.bar");
  const categoryCount = await categories.count();
  expect(categoryCount).toBeGreaterThan(0);
  for (let index = 0; index < categoryCount; index += 1) {
    await categories.nth(index).click();
    await assertAlive(page, errors);
    await expect(page.getByRole("heading", { name: "Monthly averages" })).toBeVisible();
  }
  await page.getByRole("button", { name: "Show all" }).click();
  await assertAlive(page, errors);

  await categories.first().click();
  const merchants = page.locator("article.panel").filter({ hasText: "merchants" }).locator("button.bar");
  const merchantCount = await merchants.count();
  for (let index = 0; index < merchantCount; index += 1) {
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await categories.first().click();
    await merchants.nth(index).click();
    await assertAlive(page, errors);
  }

  await page.getByRole("button", { name: "Activity", exact: true }).click();
  await page.getByRole("button", { name: "needs review", exact: true }).click();
  await assertAlive(page, errors);
  await page.getByRole("button", { name: "Mark reviewed", exact: true }).first().click();
  await assertAlive(page, errors);
  await page.getByRole("button", { name: "Mark visible reviewed", exact: true }).click();
  await assertAlive(page, errors);
  await page.getByRole("button", { name: "Show reviewed", exact: true }).click();
  await assertAlive(page, errors);
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await assertAlive(page, errors);

  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.getByRole("button", { name: "Show all" }).click();
  const firstCategoryMenu = page.locator("article.panel").filter({ hasText: "Categories" }).locator(".chipMenu").first();
  await firstCategoryMenu.click();
  await page.locator(".scenarioMenu").getByRole("button", { name: "Exclude", exact: true }).click();
  await assertAlive(page, errors);
  await expect(page.getByRole("button", { name: "Reset to actuals" })).toBeVisible();
  await expect(page.locator(".scenarioChips")).toContainText("excluded");

  if (!(await page.getByLabel(/annual override/).count())) await firstCategoryMenu.click();
  await page.getByLabel(/annual override/).fill("12000");
  await page.locator(".scenarioMenu").getByRole("button", { name: "Set", exact: true }).click();
  await assertAlive(page, errors);

  await categories.first().click();
  const merchantMenu = page.locator("article.panel").filter({ hasText: "merchants" }).locator(".chipMenu").first();
  await merchantMenu.click();
  await page.locator(".scenarioMenu").getByRole("button", { name: "Exclude", exact: true }).click();
  await assertAlive(page, errors);

  await page.getByLabel("Target savings rate").fill("20");
  await assertAlive(page, errors);
  await page.getByRole("button", { name: "Assumptions", exact: true }).click();
  await page.getByLabel("Effective tax rate").fill("32");
  await assertAlive(page, errors);

  await page.getByRole("button", { name: "Activity", exact: true }).click();
  await page.getByPlaceholder("Search merchant, category, account…").fill("Green");
  await assertAlive(page, errors);

  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.getByRole("button", { name: "Reset to actuals" }).click();
  await assertAlive(page, errors);
  await expect(page.getByRole("button", { name: "Reset to actuals" })).toHaveCount(0);
});

test("a saved null scenario rule does not blank the board", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("santi.plannerScenarios", JSON.stringify({
      activeId: "bad",
      scenarios: [{ id: "bad", name: "Saved", rules: [null], savingsRate: 0 }],
    }));
  });
  await page.goto("/?fixture=scale");
  await expect(page.locator(".statusLine")).toContainText("cash rows");
  await page.locator("article.panel").filter({ hasText: "Categories" }).locator("button.bar").first().click();
  await assertAlive(page, errors);
});
