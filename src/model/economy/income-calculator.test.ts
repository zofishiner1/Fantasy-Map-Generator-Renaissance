import { describe, expect, it } from "vitest";
import {
  calculateIncomeAmounts,
  calculateIncomeTree,
  formatRpCoins,
  getTaxSettlementRecipient
} from "./income-calculator";

describe("income calculator", () => {
  it("calculates daily and monthly income from product and tax shares", () => {
    expect(calculateIncomeAmounts(1000, 400, 0.2, 0.25)).toEqual({
      productBase: 1000,
      taxesBase: 400,
      productRate: 0.2,
      taxRate: 0.25,
      productIncome: 200,
      taxIncome: 100,
      daily: 300,
      monthly: 9000
    });
  });

  it("keeps income zero for a zero base", () => {
    expect(calculateIncomeAmounts(0, 0, 0.3, 0.25).daily).toBe(0);
  });

  it("converts gold values to RP gold, silver, and copper coin counts", () => {
    expect(formatRpCoins(801.41)).toBe("801 з. 41 с.");
    expect(formatRpCoins(582.872)).toBe("582 з. 87 с. 20 м.");
    expect(formatRpCoins(-0.0001)).toBe("−1 м.");
  });

  it("adds settlement and rural balances recursively for regions and the state", () => {
    const tree = calculateIncomeTree({
      name: "Kingdom",
      kind: "country",
      parent: "",
      productBase: 0,
      productSource: "children",
      productRate: 0,
      taxesBase: 0,
      taxSource: "children",
      taxRate: 0,
      explanation: "recursive state",
      children: [
        {
          name: "County",
          kind: "region",
          parent: "Kingdom",
          productBase: 0,
          productSource: "children",
          productRate: 0,
          taxesBase: 0,
          taxSource: "children",
          taxRate: 0,
          explanation: "recursive region",
          children: [
            {
              name: "Town",
              kind: "settlement",
              parent: "County",
              productBase: 100,
              productSource: "burg",
              productRate: 0.2,
              taxesBase: 40,
              taxSource: "tax ledger",
              taxRate: 0.25,
              explanation: "town calculation",
              children: []
            },
            {
              name: "Rural balance",
              kind: "rural",
              parent: "County",
              productBase: 50,
              productSource: "account remainder",
              productRate: 0.2,
              taxesBase: 10,
              taxSource: "tax remainder",
              taxRate: 0.25,
              explanation: "rural calculation",
              children: []
            }
          ]
        }
      ]
    });
    expect(tree.children[0].children[0].total.daily).toBe(30);
    expect(tree.children[0].total).toMatchObject({ productBase: 150, taxesBase: 50, daily: 42.5, monthly: 1275 });
    expect(tree.total).toMatchObject({ productBase: 150, taxesBase: 50, daily: 42.5, monthly: 1275 });
  });

  it("attributes locally paid taxes to the burg and foreign-state taxes to the market center", () => {
    expect(getTaxSettlementRecipient(12, 4, 4, 8)).toBe(12);
    expect(getTaxSettlementRecipient(12, 4, 7, 8)).toBe(8);
  });
});
