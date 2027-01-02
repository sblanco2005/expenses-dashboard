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
    await expect(page.getByRole("heading", { name: "Categories" })).toBeVisible();
    if (!(await page.getByRole("button", { name: "Show all" }).count())) await categories.first().click();
    await expect(merchants.nth(index)).toBeVisible();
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
  if (await page.getByRole("button", { name: "Show all" }).count()) await page.getByRole("button", { name: "Show all" }).click();
  const firstCategoryMenu = page.locator("article.panel").filter({ hasText: "Categories" }).locator(".chipMenu").first();
  await firstCategoryMenu.click();
  await page.locator(".scenarioMenu").getByRole("button", { name: "Exclude", exact: true }).click();
  await assertAlive(page, errors);
  await expect(page.getByRole("button", { name: "Reset to actuals" })).toBeVisible();
  await expect(page.locator(".scenarioChips")).toContainText("excluded");

  if (!(await page.getByLabel(/period override/).count())) await firstCategoryMenu.click();
  await page.getByLabel(/period override/).fill("12000");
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

test("merchant drill-down can go back, survives reload, and browser Back stays in the app", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?fixture=scale");
  await expect(page.locator(".statusLine")).toContainText("cash rows");

  const merchants = page.locator("article.panel").filter({ hasText: "Top merchants" });
  const merchantName = ((await merchants.locator("button.bar span").first().getAttribute("title")) || (await merchants.locator("button.bar span").first().innerText())).trim();
  await merchants.locator("button.bar").first().click();
  await expect(page.getByRole("button", { name: "Activity", exact: true })).toHaveClass(/active/);
  await expect(page.getByRole("button", { name: "← Back to Overview" })).toBeVisible();
  await expect(page.getByRole("button", { name: `Merchant: ${merchantName} ×` })).toBeVisible();
  await expect(page.getByPlaceholder("Search merchant, category, account…")).toHaveValue(merchantName);
  expect(page.url()).toContain("view=activity");
  expect(page.url()).toContain("merchant=");

  await page.reload();
  await expect(page.locator(".statusLine")).toContainText("cash rows");
  await expect(page.getByRole("button", { name: `Merchant: ${merchantName} ×` })).toBeVisible();
  await expect(page.getByPlaceholder("Search merchant, category, account…")).toHaveValue(merchantName);

  await page.getByRole("button", { name: "← Back to Overview" }).click();
  await expect(page.getByRole("heading", { name: "Monthly averages" })).toBeVisible();
  await expect(page.getByRole("button", { name: `Merchant: ${merchantName} ×` })).toHaveCount(0);

  await merchants.locator("button.bar").first().click();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Expense Monitor" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Monthly averages" })).toBeVisible();

  await merchants.locator("button.bar").first().click();
  await page.getByPlaceholder("Search merchant, category, account…").fill("");
  await expect(page.getByRole("button", { name: `Merchant: ${merchantName} ×` })).toHaveCount(0);
  await assertAlive(page, errors);
});

test("top merchant exclude controls do not open the drill-down", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?fixture=scale");
  await expect(page.locator(".statusLine")).toContainText("cash rows");

  const merchants = page.locator("article.panel").filter({ hasText: "Top merchants" });
  const merchantName = ((await merchants.locator("button.bar span").first().getAttribute("title")) || (await merchants.locator("button.bar span").first().innerText())).trim();
  await merchants.locator(".chipMenu").first().click();
  await page.locator(".scenarioMenu").getByRole("button", { name: "Exclude", exact: true }).click();
  await expect(page.getByRole("button", { name: "Overview", exact: true })).toHaveClass(/active/);
  await expect(page.locator(".scenarioChips")).toContainText(`${merchantName} excluded`);
  await expect(merchants.locator(".barRow").first()).toHaveClass(/excluded/);
  await merchants.getByRole("button", { name: "Include", exact: true }).click();
  await expect(page.locator(".scenarioChips")).toHaveCount(0);

  await merchants.locator(".chipMenu").first().click();
  await page.getByLabel(/period override/).fill("1200");
  await page.locator(".scenarioMenu").getByRole("button", { name: "Set", exact: true }).click();
  await expect(page.getByRole("button", { name: "Overview", exact: true })).toHaveClass(/active/);
  await expect(page.locator(".scenarioChips")).toContainText(merchantName);
  await assertAlive(page, errors);
});

test("preferreds income box uses saved assumptions and quoted prices", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/quotes**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        quotes: [
          { symbol: "ASST", price: 10, quotedAt: "2027-01-02T15:00:00.000Z" },
          { symbol: "MSTR", price: 50, quotedAt: "2027-01-02T15:00:00.000Z" },
        ],
      }),
    });
  });
  await page.goto("/?fixture=scale");
  await expect(page.locator(".statusLine")).toContainText("cash rows");
  const box = page.getByRole("region", { name: "Income from preferreds" });
  await expect(box).toBeVisible();
  await expect(box).toContainText("Estimate, not advice");
  await expect(box).toContainText("Capital needed at 12%");
  await expect(box).toContainText("Capital needed at 15%");
  await box.getByRole("button", { name: "Preferreds assumptions" }).click();
  await expect(box.getByLabel("Instrument label")).toHaveValue("SATA");
  await box.getByLabel("ASST shares").fill("100");
  await box.getByLabel("MSTR shares").fill("10");
  await expect(box).toContainText("Net proceeds if all shares are sold");
  await expect(box).toContainText("$1,500.00");
  await box.getByRole("button", { name: "15%", exact: true }).click();
  await page.reload();
  await expect(page.locator(".statusLine")).toContainText("cash rows");
  await page.getByRole("region", { name: "Income from preferreds" }).getByRole("button", { name: "Preferreds assumptions" }).click();
  await expect(page.getByLabel("ASST shares")).toHaveValue("100");
  await expect(page.getByRole("region", { name: "Income from preferreds" }).getByRole("button", { name: "15%", exact: true })).toHaveClass(/active/);
  await assertAlive(page, errors);
});

test("trend and heatmap tooltips work and a day opens Activity", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?fixture=scale");
  await expect(page.locator(".statusLine")).toContainText("cash rows");
  await expect(page.getByText("Spend", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Income", { exact: true }).first()).toBeVisible();

  const trend = page.locator("article.panel").filter({ hasText: "Monthly trend" }).locator("button.chartHit").first();
  await trend.hover();
  await expect(page.locator("article.panel").filter({ hasText: "Monthly trend" }).getByRole("tooltip")).toContainText("Spend");
  await expect(page.locator("article.panel").filter({ hasText: "Monthly trend" }).getByRole("tooltip")).toContainText("Income");
  await expect(page.locator("article.panel").filter({ hasText: "Monthly trend" }).getByRole("tooltip")).toContainText("Net");
  await trend.focus();
  await expect(page.locator("article.panel").filter({ hasText: "Monthly trend" }).getByRole("tooltip")).toBeVisible();

  const day = page.locator("article.panel").filter({ hasText: "Calendar heatmap" }).locator("button.heatDay").first();
  await day.hover();
  const tip = page.locator("article.panel").filter({ hasText: "Calendar heatmap" }).getByRole("tooltip");
  await expect(tip).toContainText("Spend");
  await expect(tip).toContainText("transaction");
  await day.focus();
  await expect(tip).toBeVisible();
  const label = await day.getAttribute("aria-label");
  const date = label?.slice(0, 10) ?? "";
  await day.click();
  await expect(page.getByRole("button", { name: "Activity", exact: true })).toHaveClass(/active/);
  await expect(page.getByRole("button", { name: `Date: ${date} ×` })).toBeVisible();
  expect(page.url()).toContain(`date=${date}`);
  await expect(page.locator(".txRow").first()).toContainText(date);
  await page.getByRole("button", { name: "← Back to Overview" }).click();
  await expect(page.getByRole("heading", { name: "Monthly averages" })).toBeVisible();

  const firstCategoryMenu = page.locator("article.panel").filter({ hasText: "Categories" }).locator(".chipMenu").first();
  await firstCategoryMenu.click();
  await page.locator(".scenarioMenu").getByRole("button", { name: "Exclude", exact: true }).click();
  const scenarioBar = page.locator("section.planner").locator("button.chartHit").first();
  await scenarioBar.hover();
  await expect(page.locator("section.planner").getByRole("tooltip")).toContainText("Adjusted spend");
  await expect(page.locator("section.planner").getByRole("tooltip")).toContainText("actual");
  await page.getByRole("button", { name: "Reset to actuals" }).click();
  await assertAlive(page, errors);
});

test("scenario overrides stay on the period where they were set", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?fixture=scale");
  await expect(page.locator(".statusLine")).toContainText("cash rows");
  await page.getByRole("button", { name: "Last month", exact: true }).click();
  const periodLabel = await page.locator(".rangeLabel").innerText();

  const merchants = page.locator("article.panel").filter({ hasText: "Top merchants" });
  await merchants.locator(".chipMenu").first().click();
  await page.getByLabel(/period override/).fill("12000");
  await page.locator(".scenarioMenu").getByRole("button", { name: "Set", exact: true }).click();
  await expect(page.locator(".scenarioBanner").getByText("Scenario for Dec 2026", { exact: true })).toBeVisible();
  await expect(page.locator(".scenarioChips")).toContainText("Scenario estimate");
  await expect(merchants.getByText("Scenario estimate")).toBeVisible();
  await expect(page.locator("article.panel").filter({ hasText: "Alerts" })).not.toContainText("$1,019.18");
  const transactions = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Transactions" }) });
  await expect(transactions).not.toContainText("Scenario estimate");
  await expect(transactions).not.toContainText("$12,000.00");

  await page.getByRole("button", { name: "2026", exact: true }).click();
  await expect(page.locator(".scenarioChips")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reset to actuals" })).toHaveCount(0);

  await page.getByRole("button", { name: "Last month", exact: true }).click();
  await expect(page.locator(".rangeLabel")).toHaveText(periodLabel);
  await expect(page.locator(".scenarioChips")).toContainText("Scenario estimate");
  await page.getByRole("button", { name: "Reset to actuals" }).click();
  await expect(page.locator(".scenarioChips")).toHaveCount(0);
  await assertAlive(page, errors);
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
