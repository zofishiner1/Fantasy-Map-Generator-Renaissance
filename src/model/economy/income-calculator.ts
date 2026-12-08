export type IncomeAmounts = {
  productBase: number;
  taxesBase: number;
  productRate: number;
  taxRate: number;
  productIncome: number;
  taxIncome: number;
  daily: number;
  monthly: number;
};

const COPPER_PER_SILVER = 100;
const COPPER_PER_GOLD = 10000;

export function formatRpCoins(goldCoins: number): string {
  if (!Number.isFinite(goldCoins)) return "0 м.";
  let copperCoins = Math.round(Math.abs(goldCoins) * COPPER_PER_GOLD);
  const gold = Math.floor(copperCoins / COPPER_PER_GOLD);
  copperCoins %= COPPER_PER_GOLD;
  const silver = Math.floor(copperCoins / COPPER_PER_SILVER);
  const copper = copperCoins % COPPER_PER_SILVER;
  const formatCount = (count: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(count);
  const denominations = [
    gold ? `${formatCount(gold)} з.` : "",
    silver ? `${formatCount(silver)} с.` : "",
    copper ? `${formatCount(copper)} м.` : ""
  ].filter(Boolean);
  return `${goldCoins < 0 ? "−" : ""}${denominations.join(" ") || "0 м."}`;
}

export function calculateIncomeAmounts(
  productBase: number,
  taxesBase: number,
  productRate: number,
  taxRate: number,
  daysPerMonth = 30
): IncomeAmounts {
  const productIncome = productBase * productRate;
  const taxIncome = taxesBase * taxRate;
  const daily = productIncome + taxIncome;
  return {
    productBase,
    taxesBase,
    productRate,
    taxRate,
    productIncome,
    taxIncome,
    daily,
    monthly: daily * daysPerMonth
  };
}

export type IncomeTreeNode = {
  name: string;
  kind: string;
  parent: string;
  productBase: number;
  productSource: string;
  productRate: number;
  taxesBase: number;
  taxSource: string;
  taxRate: number;
  explanation: string;
  details?: string[];
  children: IncomeTreeNode[];
};

export type IncomeTreeResult = {
  node: IncomeTreeNode;
  own: IncomeAmounts;
  total: IncomeAmounts;
  children: IncomeTreeResult[];
};

export function getTaxSettlementRecipient(
  traderId: number,
  traderStateId: number,
  taxStateId: number,
  marketCenterBurgId: number
): number {
  return traderStateId === taxStateId ? traderId : marketCenterBurgId;
}

export function calculateIncomeTree(node: IncomeTreeNode, daysPerMonth = 30): IncomeTreeResult {
  const own = calculateIncomeAmounts(node.productBase, node.taxesBase, node.productRate, node.taxRate, daysPerMonth);
  const children = node.children.map(child => calculateIncomeTree(child, daysPerMonth));
  const total = children.reduce(
    (sum, child) => ({
      productBase: sum.productBase + child.total.productBase,
      taxesBase: sum.taxesBase + child.total.taxesBase,
      productRate: 0,
      taxRate: 0,
      productIncome: sum.productIncome + child.total.productIncome,
      taxIncome: sum.taxIncome + child.total.taxIncome,
      daily: sum.daily + child.total.daily,
      monthly: sum.monthly + child.total.monthly
    }),
    own
  );
  return { node, own, total, children };
}
