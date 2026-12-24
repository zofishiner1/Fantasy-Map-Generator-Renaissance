import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findAuroraMapFile } from "../build/aurora-map.ts";
import {
  calculateIncomeTree,
  getProvinceIncomeOverride,
  PAYOUT_MULTIPLIER
} from "../src/model/economy/income-calculator.ts";

test("Ярлство Готланд в Нордхельме получает особые ставки без изменения карты", () => {
  const directory = new URL("../public/MAP_AURORA/", import.meta.url);
  const map = readFileSync(new URL(encodeURIComponent(findAuroraMapFile(directory)), directory), "utf8").split("\r\n");
  const states = JSON.parse(map[14]);
  const provinces = JSON.parse(map[30]);
  const gotland = provinces.find(p => p?.fullName === "Ярлство Готланд");
  assert.ok(gotland);
  assert.equal(gotland.formName, "Earldom");
  assert.equal(states[gotland.state].name, "Нордхельм");
  const rates = getProvinceIncomeOverride(states[gotland.state].name, gotland.name);
  assert.deepEqual(rates, { level: 1, territoryProduct: 0.5, taxShare: 1 / 3 });
  assert.equal(getProvinceIncomeOverride("Нордхельм", "Омоль"), undefined);
  assert.equal(getProvinceIncomeOverride("Маркманштат", "Готланд"), undefined);
  assert.equal(getProvinceIncomeOverride("Маркманштат", "Лейвилл"), undefined);

  const node = (name, productBase, taxesBase, children = []) => ({
    name, kind: "Region", parent: "", productBase, taxesBase, productSource: "",
    taxSource: "", explanation: "", productRate: rates.territoryProduct, taxRate: rates.taxShare, children
  });
  const result = calculateIncomeTree(node(gotland.fullName, 0, 3, [
    node("Готланд", 12, 6), node("Вестра-Гёталанд", 18, 9)
  ]));
  assert.equal(result.total.productBase, 30);
  assert.equal(result.total.taxesBase, 18);
  assert.equal(result.total.productIncome, 30 * 0.5 * PAYOUT_MULTIPLIER);
  assert.equal(result.total.taxIncome, 6);
  assert.equal(result.total.monthly, 30 * 0.5 * PAYOUT_MULTIPLIER + 6);
});
