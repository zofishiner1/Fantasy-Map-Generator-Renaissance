import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { waitForMap } from "./wait-for-map";

declare const FMG: any;
declare const pack: any;

function coins(value: string) {
  const scale: Record<string, number> = { з: 1, с: 0.01, м: 0.0001 };
  let total = 0;
  for (const match of value.matchAll(/([\d\s]+)\s*([зсм])\./g))
    total += Number(match[1].replace(/\s/g, "")) * scale[match[2]];
  return value.startsWith("−") ? -total : total;
}

test("Готланд доступен как баронство и получает 50% прибыли и треть налогов", async ({ page }) => {
  test.setTimeout(120000);
  await page.goto("/Fantasy-Map-Generator-Renaissance/");
  await waitForMap(page);
  const target = await page.evaluate(() => {
    const province = pack.provinces.find((p: any) => p?.fullName === "Ярлство Готланд");
    return { id: province.i, state: province.state, form: province.formName };
  });
  expect(target.form).toBe("Earldom");
  await page.evaluate(() => FMG.Controllers.IncomeCalculator.open());
  await page.locator("#incomeState").selectOption(String(target.state));
  await page.locator("#incomeProfile").selectOption("feudalCounty");
  await expect(page.locator(`#incomeProvince option[value="${target.id}"]`)).toHaveCount(0);
  await page.locator("#incomeProfile").selectOption("feudalBaron");
  await expect(page.locator(`#incomeProvince option[value="${target.id}"]`)).toHaveText("Ярлство Готланд (Баронство)");
  await page.locator("#incomeProvince").selectOption(String(target.id));
  await page.locator("#incomeCalculate").click();
  await expect(page.locator("#incomeReport")).toBeEnabled();

  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#incomeReport").click()]);
  const report = await readFile(await download.path() as string, "utf8");
  const rows = report.replace(/^\uFEFF/, "").split("\r\n").map(line => line.slice(1, -1).split('";"'));
  for (const name of ["Готланд", "Вестра-Гёталанд"]) {
    const row = rows.find(row => row[1]?.trim() === name && row[5] === "50%");
    expect(row, name).toBeDefined();
    expect(row![9]).toBe("33.33%");
    expect(coins(row![6])).toBeCloseTo(coins(row![3]) * 0.5 * 7.25, 3);
    expect(coins(row![10])).toBeCloseTo(coins(row![7]) / 3, 3);
  }
  const total = rows.findLast(row => row[1] === "Ярлство Готланд" && row[5] === "" && row.length === 13);
  expect(total).toBeDefined();
  expect(coins(total![6])).toBeCloseTo(coins(total![3]) * 0.5 * 7.25, 3);
  expect(coins(total![10])).toBeCloseTo(coins(total![7]) / 3, 3);
  expect(await page.evaluate(id => pack.provinces[id].formName, target.id)).toBe("Earldom");

  // Другие баронства сохраняют исходные ставки.
  await page.locator("#incomeState").selectOption("20");
  await page.locator("#incomeProfile").selectOption("feudalBaron");
  await page.locator("#incomeProvince").selectOption("311");
  await page.locator("#incomeCalculate").click();
  await expect(page.locator("#incomeReport")).toBeEnabled();
  const [ordinary] = await Promise.all([page.waitForEvent("download"), page.locator("#incomeReport").click()]);
  const ordinaryReport = await readFile(await ordinary.path() as string, "utf8");
  expect(ordinaryReport).toContain(';"30%";');
  expect(ordinaryReport).toContain(';"25%";');
});
