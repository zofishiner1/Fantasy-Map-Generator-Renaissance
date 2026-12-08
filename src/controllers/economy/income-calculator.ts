import { Accounts } from "@/model/economy/accounts";
import { Deals } from "@/model/economy/deals";
import { Goods } from "@/model/economy/goods-generator";
import {
  calculateIncomeTree,
  formatRpCoins,
  getTaxSettlementRecipient,
  type IncomeTreeNode,
  type IncomeTreeResult
} from "@/model/economy/income-calculator";
import { Markets } from "@/model/economy/markets-generator";
import { Taxes } from "@/model/economy/taxes";
import { Dialog } from "@/ui/dialog/dialog";
import { t } from "@/utils/i18n";
import { ensureEl } from "@/utils/node-utils";
import { rn } from "@/utils/number-utils";
import { escapeHtml } from "@/utils/string-utils";

type Scope = "state" | "province" | "burg";
type TargetMode = "region" | "settlement" | "country";
type Profile = {
  id: string;
  name: string;
  scope: Scope;
  totalProduct?: number;
  directProduct?: number;
  territoryProduct?: number;
  taxShare?: number;
};
type TaxParts = { salesTax: number; tariffs: number; pollTax: number; marketFees: number };
type SettlementLedger = TaxParts & {
  product: number;
  taxes: number;
  productDetails: string[];
  taxDetails: string[];
};

const PROFILES: Profile[] = [
  { id: "feudalRuler", name: "Feudal ruler", scope: "state", totalProduct: 0.1, directProduct: 0.3, taxShare: 0.25 },
  {
    id: "nonfeudalRuler",
    name: "Non-feudal ruler",
    scope: "state",
    totalProduct: 0.4,
    directProduct: 0.7,
    taxShare: 0.4
  },
  { id: "feudalCounty", name: "Feudal count", scope: "province", territoryProduct: 0.2, taxShare: 0.25 },
  { id: "feudalBaron", name: "Feudal baron", scope: "province", territoryProduct: 0.3, taxShare: 0.25 },
  { id: "feudalLord", name: "Feudal lord", scope: "province", territoryProduct: 0.4, taxShare: 0.25 },
  { id: "governorCounty", name: "Governor (county)", scope: "province", territoryProduct: 0.3, taxShare: 0.3 },
  { id: "governorBaron", name: "Governor (barony)", scope: "province", territoryProduct: 0.2, taxShare: 0.2 },
  { id: "governorLord", name: "Governor (lordship)", scope: "province", territoryProduct: 0.1, taxShare: 0.1 },
  { id: "burgOwner", name: "Burg owner", scope: "burg" }
];

const dialogId = "incomeCalculator";

function open(): void {
  if (options.app.mode) return;
  Dialog.destroy(dialogId);
  ensureEl("dialogs").insertAdjacentHTML(
    "beforeend",
    `<div id="${dialogId}" class="dialog">
      <style>
        #${dialogId} { width: min(36em, calc(100vw - 24px)); }
        #${dialogId} .field { display: grid; grid-template-columns: 10em 1fr; gap: .5em; align-items: center; margin: .45em 0; }
        #${dialogId} .field[hidden] { display: none; }
        #${dialogId} select { width: 100%; }
        #${dialogId} .result { margin-top: .8em; padding-top: .5em; border-top: 1px solid var(--dark-solid); }
        #${dialogId} .result p { margin: .35em 0; }
        #${dialogId} .total { font-weight: bold; font-size: 1.15em; }
        #${dialogId} .muted { opacity: .75; font-size: .9em; }
      </style>
      <div class="field"><label for="incomeProfile">${t("Role")}</label><select id="incomeProfile"></select></div>
      <div class="field" id="incomeStateRow"><label for="incomeState">${t("State")}</label><select id="incomeState"></select></div>
      <div class="field" id="incomeProvinceRow"><label for="incomeProvince">${t("Territory")}</label><select id="incomeProvince"></select></div>
      <div class="field" id="incomeLevelRow"><label for="incomeLevel">${t("Calculation target")}</label><select id="incomeLevel"><option value="region">${t("Entire region")}</option><option value="settlement">${t("Individual settlement")}</option><option id="incomeCountryOption" value="country">${t("Entire state")}</option></select></div>
      <div class="field" id="incomeBurgRow"><label for="incomeBurg">${t("Settlement")}</label><select id="incomeBurg"></select></div>
      <button id="incomeCalculate" type="button" class="icon-bank">${t("Calculate")}</button>
      <button id="incomeReport" type="button" disabled>${t("Download detailed report")}</button>
      <div id="incomeResult" class="result" aria-live="polite"></div>
    </div>`
  );

  populateProfiles();
  populateStates();
  refreshTargets();
  ensureEl("incomeProfile").addEventListener("change", refreshTargets);
  ensureEl("incomeState").addEventListener("change", refreshTargets);
  ensureEl("incomeProvince").addEventListener("change", refreshTargets);
  ensureEl("incomeLevel").addEventListener("change", refreshTargets);
  let reportContent = "";
  ensureEl("incomeCalculate").addEventListener("click", () => {
    reportContent = "";
    const calculation = calculate();
    ensureEl<HTMLButtonElement>("incomeReport").disabled = !calculation;
    if (calculation) reportContent = createReport(calculation);
  });
  ensureEl("incomeReport").addEventListener("click", () => downloadReport(reportContent));
  Dialog.open(dialogId, {
    title: t("Income Calculator"),
    position: { my: "left bottom", at: "left+12 bottom-55", of: window },
    onClose: () => {
      reportContent = "";
      Dialog.destroy(dialogId);
    }
  });
}

function populateProfiles(): void {
  ensureEl<HTMLSelectElement>("incomeProfile").replaceChildren(
    ...PROFILES.map(profile => new Option(profileName(profile), profile.id))
  );
}

function populateStates(): void {
  const select = ensureEl<HTMLSelectElement>("incomeState");
  const current = select.value;
  select.replaceChildren(
    ...pack.states
      .filter(state => state?.i && !state.removed)
      .map(state => new Option(state.fullName || state.name, String(state.i)))
  );
  if (Array.from(select.options).some(option => option.value === current)) select.value = current;
}

function refreshTargets(): void {
  const profile = getProfile();
  const levelSelect = ensureEl<HTMLSelectElement>("incomeLevel");
  const level = levelSelect.value as TargetMode;
  ensureEl<HTMLOptionElement>("incomeCountryOption").hidden = profile.scope !== "state";
  if (profile.scope !== "state" && level === "country") levelSelect.value = "region";
  ensureEl("incomeStateRow").hidden = profile.scope === "burg";
  ensureEl("incomeProvinceRow").hidden =
    profile.scope === "burg" || (level === "country" && profile.scope === "province");
  ensureEl("incomeLevelRow").hidden = profile.scope === "burg";
  ensureEl("incomeBurgRow").hidden = profile.scope !== "burg" && level !== "settlement";

  const stateId = +ensureEl<HTMLSelectElement>("incomeState").value;
  const provinceSelect = ensureEl<HTMLSelectElement>("incomeProvince");
  const currentProvince = provinceSelect.value;
  const provinces = pack.provinces.filter(province => province?.i && !province.removed && province.state === stateId);
  provinceSelect.replaceChildren(
    ...(profile.scope === "state" ? [new Option(t("Entire state"), "")] : []),
    ...provinces.map(province => new Option(province.fullName || province.name, String(province.i)))
  );
  if (Array.from(provinceSelect.options).some(option => option.value === currentProvince))
    provinceSelect.value = currentProvince;

  const burgSelect = ensureEl<HTMLSelectElement>("incomeBurg");
  const currentBurg = burgSelect.value;
  const burgs = pack.burgs.filter(burg => burg?.i && !burg.removed && burg.state === stateId);
  let visibleBurgs = burgs;
  if (profile.scope !== "burg" && level === "settlement" && provinceSelect.value) {
    const territoryIds = getTerritoryIds(+provinceSelect.value, stateId);
    visibleBurgs = burgs.filter(burg => territoryIds.has(pack.cells.province[burg.cell]));
  }
  burgSelect.replaceChildren(...visibleBurgs.map(burg => new Option(burg.name || `Burg ${burg.i}`, String(burg.i))));
  if (Array.from(burgSelect.options).some(option => option.value === currentBurg)) burgSelect.value = currentBurg;
  ensureEl("incomeResult").replaceChildren();
  ensureEl<HTMLButtonElement>("incomeReport").disabled = true;
}

function getTerritoryIds(rootId: number, stateId: number): Set<number> {
  const ids = new Set([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const province of pack.provinces) {
      if (!province?.i || province.removed || province.state !== stateId || ids.has(province.i)) continue;
      if (province.liege && ids.has(province.liege)) {
        ids.add(province.i);
        changed = true;
      }
    }
  }
  return ids;
}

function calculate(): IncomeTreeResult | null {
  const profile = getProfile();
  const result = ensureEl("incomeResult");
  const level = ensureEl<HTMLSelectElement>("incomeLevel").value as TargetMode;
  if (profile.scope === "burg" || level === "settlement") return calculateBurg(result, profile);

  const stateId = +ensureEl<HTMLSelectElement>("incomeState").value;
  const state = pack.states[stateId];
  const accounts = Accounts.ofState(stateId);
  if (!state || !accounts) {
    showResultMessage(result, t("Run the economy regeneration before calculating income."));
    return null;
  }
  const provinceId = +ensureEl<HTMLSelectElement>("incomeProvince").value || 0;
  if (profile.scope === "province" && !provinceId) {
    showResultMessage(result, t("Choose a territory to calculate income."));
    return null;
  }
  const ledger = buildSettlementLedger();
  const areas = buildTerritoryAreaIndex(stateId);
  const root =
    level === "country" || (profile.scope === "state" && !provinceId)
      ? buildStateTree(stateId, profile, provinceId, ledger, areas)
      : buildProvinceTree(provinceId, stateId, profile, provinceId, ledger, areas);
  if (!root) {
    showResultMessage(result, t("Choose a territory to calculate income."));
    return null;
  }
  const calculation = calculateIncomeTree(root);
  renderSummary(result, calculation);
  return calculation;
}

function calculateBurg(result: HTMLElement, profile: Profile): IncomeTreeResult | null {
  const burgId = +ensureEl<HTMLSelectElement>("incomeBurg").value;
  const burg = pack.burgs[burgId];
  if (!burg || burg.removed) {
    showResultMessage(result, t("Choose a settlement to calculate income."));
    return null;
  }
  if (!Accounts.ofState(burg.state || 0)) {
    showResultMessage(result, t("Run the economy regeneration before calculating income."));
    return null;
  }
  const provinceId = pack.cells.province[burg.cell];
  const territoryId = +ensureEl<HTMLSelectElement>("incomeProvince").value || 0;
  const node = buildSettlementNode(
    burgId,
    profile,
    isDirectTerritory(provinceId, territoryId, burg.state || 0),
    "",
    buildSettlementLedger(),
    buildTerritoryAreaIndex(burg.state || 0)
  );
  const calculation = calculateIncomeTree(node);
  renderSummary(result, calculation);
  return calculation;
}

function buildStateTree(
  stateId: number,
  profile: Profile,
  directProvinceId: number,
  ledger: Map<number, SettlementLedger>,
  areas: Map<number, number>
): IncomeTreeNode {
  const state = pack.states[stateId];
  const stateAccounts = Accounts.ofState(stateId)!;
  const provinces = pack.provinces.filter(province => province?.i && !province.removed && province.state === stateId);
  const roots = provinces.filter(province => !provinces.some(other => other.i === province.liege));
  const children = roots
    .map(province => buildProvinceTree(province.i, stateId, profile, directProvinceId, ledger, areas))
    .filter((node): node is IncomeTreeNode => Boolean(node));
  const provinceAccounts = provinces
    .map(province => Accounts.ofProvince(province.i))
    .filter((account): account is NonNullable<typeof account> => Boolean(account));
  const assignedProduct = provinceAccounts.reduce((total, account) => total + account.product, 0);
  const provinceTaxes = sumTaxBreakdown(provinceAccounts.map(account => account.taxes));
  const budget = Accounts.getBudget(stateId);
  const remainder = {
    salesTax: budget.salesTax - provinceTaxes.salesTax,
    tariffs: budget.tariffs - provinceTaxes.tariffs,
    pollTax: budget.pollTax - provinceTaxes.pollTax,
    marketFees: budget.marketFees - provinceTaxes.marketFees
  };
  const landArea = roots.reduce((total, province) => total + (areas.get(province.i) || 0), 0);
  const stateArea = state.area || 0;
  return {
    name: state.fullName || state.name,
    kind: t("Country"),
    parent: "",
    productBase: stateAccounts.product - assignedProduct,
    productSource: t("State accounts less recursively calculated regions"),
    productRate: profile.totalProduct || 0,
    taxesBase: sumTaxParts([remainder]),
    taxSource: taxBreakdown(remainder),
    taxRate: profile.taxShare || 0,
    explanation: t("State income is the recursive sum of its regions and the unassigned state balance."),
    details: [
      t(
        "Territory shares are based on mapped land area; settlements are valued by their own recorded product, not by the count of settlements."
      ),
      `${t("Area covered by provinces")}: ${rn(landArea, 2)} / ${rn(stateArea, 2)}`
    ],
    children
  };
}

function buildProvinceTree(
  provinceId: number,
  stateId: number,
  profile: Profile,
  directProvinceId: number,
  ledger: Map<number, SettlementLedger>,
  areas: Map<number, number>
): IncomeTreeNode | null {
  const province = pack.provinces[provinceId];
  const accounts = Accounts.ofProvince(provinceId);
  if (!province || province.removed || !accounts) return null;
  const subProvinces = pack.provinces.filter(
    child => child?.i && !child.removed && child.state === stateId && child.liege === provinceId
  );
  const burgs = pack.burgs.filter(burg => burg?.i && !burg.removed && pack.cells.province[burg.cell] === provinceId);
  const children = [
    ...burgs.map(burg =>
      buildSettlementNode(
        burg.i,
        profile,
        isDirectTerritory(provinceId, directProvinceId, stateId),
        province.fullName || province.name,
        ledger,
        areas
      )
    ),
    ...subProvinces
      .map(child => buildProvinceTree(child.i, stateId, profile, directProvinceId, ledger, areas))
      .filter((node): node is IncomeTreeNode => Boolean(node))
  ];
  const burgProduct = burgs.reduce((total, burg) => total + (ledger.get(burg.i)?.product || 0), 0);
  const burgTaxes = sumTaxBreakdown(burgs.map(burg => ledger.get(burg.i)));
  const localTaxes = {
    salesTax: accounts.taxes.salesTax - burgTaxes.salesTax,
    tariffs: accounts.taxes.tariffs - burgTaxes.tariffs,
    pollTax: accounts.taxes.pollTax - burgTaxes.pollTax,
    marketFees: accounts.taxes.marketFees - burgTaxes.marketFees
  };
  const direct = isDirectTerritory(provinceId, directProvinceId, stateId);
  const rates = ratesFor(profile, direct);
  const area = areas.get(provinceId) || 0;
  const parentArea = province.liege ? areas.get(province.liege) || 0 : pack.states[stateId].area || 0;
  return {
    name: province.fullName || province.name,
    kind: t("Region"),
    parent: province.liege
      ? pack.provinces[province.liege]?.fullName || pack.provinces[province.liege]?.name || ""
      : "",
    productBase: accounts.product - burgProduct,
    productSource: t("Province accounts less settlement product; residual includes rural production."),
    productRate: rates.product,
    taxesBase: sumTaxParts([localTaxes]),
    taxSource: taxBreakdown(localTaxes),
    taxRate: rates.tax,
    explanation: t("Region income is calculated locally, then added to subordinate regions recursively."),
    details: [
      t("Rural income and rural poll tax remain in the region balance and are not duplicated in settlement rows."),
      t(
        "Sales tax belongs to the seller state, tariffs to the importer, unpaid poll tax is excluded, and market fees belong to the market-center state."
      ),
      `${t("Area share within liege territory")}: ${rn(parentArea ? (area / parentArea) * 100 : 0, 2)}%`,
      t("Settlement rows use their own product and credited taxes; no equal-per-settlement division is used.")
    ],
    children
  };
}

function buildTerritoryAreaIndex(stateId: number): Map<number, number> {
  const provinces = pack.provinces.filter(province => province?.i && !province.removed && province.state === stateId);
  const provinceIds = new Set(provinces.map(province => province.i));
  const directArea = new Map<number, number>();
  for (const cellId of pack.cells.i) {
    const provinceId = pack.cells.province[cellId];
    if (provinceIds.has(provinceId))
      directArea.set(provinceId, (directArea.get(provinceId) || 0) + pack.cells.area[cellId]);
  }
  const children = new Map<number, number[]>();
  for (const province of provinces) {
    if (!province.liege || !provinceIds.has(province.liege)) continue;
    const ids = children.get(province.liege) || [];
    ids.push(province.i);
    children.set(province.liege, ids);
  }
  const totals = new Map<number, number>();
  const sumArea = (provinceId: number, visiting: Set<number>): number => {
    if (totals.has(provinceId)) return totals.get(provinceId)!;
    if (visiting.has(provinceId)) return 0;
    visiting.add(provinceId);
    const total =
      (directArea.get(provinceId) || 0) +
      (children.get(provinceId) || []).reduce((sum, childId) => sum + sumArea(childId, visiting), 0);
    visiting.delete(provinceId);
    totals.set(provinceId, total);
    return total;
  };
  for (const province of provinces) sumArea(province.i, new Set());
  return totals;
}

function buildSettlementNode(
  burgId: number,
  profile: Profile,
  direct: boolean,
  parent: string,
  ledger: Map<number, SettlementLedger>,
  areas: Map<number, number>
): IncomeTreeNode {
  const burg = pack.burgs[burgId];
  const settlement = ledger.get(burgId)!;
  const rates = ratesFor(profile, direct);
  const cellArea = pack.cells.area[burg.cell] || 0;
  const provinceId = pack.cells.province[burg.cell];
  const area = provinceId ? areas.get(provinceId) || 0 : pack.states[burg.state || 0]?.area || 0;
  return {
    name: burg.name || `Burg ${burgId}`,
    kind: t("Settlement"),
    parent,
    productBase: settlement.product,
    productSource: t("Settlement net product and market margins credited to its market center."),
    productRate: rates.product,
    taxesBase: settlement.taxes,
    taxSource: taxBreakdown(settlement),
    taxRate: rates.tax,
    explanation: t("Settlement income uses its own last-run product and taxes credited by the economy model."),
    details: [
      `${t("Net product from last economy run")}: ${reportNumber(burg.product || 0)} (${t("sales less production inputs")}).`,
      `${t("Settlement cell area")}: ${rn(cellArea, 2)}; ${t("share of territory area")}: ${rn(area ? (cellArea / area) * 100 : 0, 2)}%.`,
      ...settlement.productDetails,
      ...settlement.taxDetails
    ],
    children: []
  };
}

function buildSettlementLedger(): Map<number, SettlementLedger> {
  const ledger = new Map<number, SettlementLedger>();
  const marketMargins = new Map<number, Map<number, { amount: number; deals: number }>>();
  const get = (burgId: number) => {
    let row = ledger.get(burgId);
    if (!row) {
      row = {
        product: pack.burgs[burgId]?.product || 0,
        salesTax: 0,
        tariffs: 0,
        pollTax: pack.burgs[burgId]?.pollTaxPaid || 0,
        marketFees: 0,
        taxes: 0,
        productDetails: [],
        taxDetails: []
      };
      ledger.set(burgId, row);
    }
    return row;
  };
  for (const burg of pack.burgs) if (burg?.i && !burg.removed) get(burg.i);

  for (const [index, deal] of pack.deals.entries()) {
    const [traderId, marketId, goodId, , , , tax, tariff] = deal;
    const trader = pack.burgs[traderId];
    const market = Markets.get(marketId);
    const centerId = market?.centerBurgId || 0;
    const margin = Deals.getMargin(deal);
    if (margin && centerId) {
      get(centerId).product += margin;
      const byMarket = marketMargins.get(centerId) || new Map<number, { amount: number; deals: number }>();
      const item = byMarket.get(marketId) || { amount: 0, deals: 0 };
      item.amount += margin;
      item.deals++;
      byMarket.set(marketId, item);
      marketMargins.set(centerId, byMarket);
    }
    if (!tax && !tariff) continue;
    const { taxState, tariffState } = Taxes.getTaxStates(deal);
    const traderState = trader?.state || 0;
    const taxRecipient = getTaxSettlementRecipient(traderId, traderState, taxState, centerId);
    const tariffRecipient = getTaxSettlementRecipient(traderId, traderState, tariffState, centerId);
    if (tax && taxRecipient) {
      const recipient = get(taxRecipient);
      recipient.salesTax += tax;
      recipient.taxDetails.push(
        `${t("Deal")} ${index + 1}, ${Goods.get(goodId)?.name || `${t("Good")} ${goodId}`}: ${t("Sales tax")}: ${reportNumber(tax)}. ${traderState === taxState ? t("Credited to the seller burg in its own state.") : t("Credited to the market center for the seller state.")}`
      );
    }
    if (tariff && tariffRecipient) {
      const recipient = get(tariffRecipient);
      recipient.tariffs += tariff;
      recipient.taxDetails.push(
        `${t("Deal")} ${index + 1}, ${Goods.get(goodId)?.name || `${t("Good")} ${goodId}`}: ${t("Tariff")}: ${reportNumber(tariff)}. ${traderState === tariffState ? t("Credited to the burg in the importing state.") : t("Credited to the market center for the importing state.")}`
      );
    }
  }

  for (const [burgId, byMarket] of marketMargins) {
    for (const [marketId, item] of byMarket) {
      const market = Markets.get(marketId);
      get(burgId).productDetails.push(
        `${t("Market margin")}: ${market?.name || marketId}, ${item.deals} ${t("deals")}, ${reportNumber(item.amount)}; ${t("credited to the market-center settlement")}.`
      );
    }
  }
  for (const market of pack.markets) {
    const centerId = market?.centerBurgId;
    if (!centerId) continue;
    const row = get(centerId);
    const ruralMargin = market.rural?.margin || 0;
    const fee = market.feePaid || 0;
    row.product += ruralMargin;
    row.marketFees += fee;
    if (ruralMargin)
      row.productDetails.push(
        `${t("Rural market margin")}: ${market.name || market.i}, ${reportNumber(ruralMargin)}; ${t("credited to the market-center settlement")}.`
      );
    if (fee)
      row.taxDetails.push(
        `${t("Market fee")}: ${market.name || market.i}, ${reportNumber(fee)}; ${t("credited to the market-center state")}.`
      );
  }
  for (const row of ledger.values()) {
    if (row.pollTax)
      row.taxDetails.push(`${t("Poll tax paid")}: ${reportNumber(row.pollTax)}; ${t("unpaid amounts are excluded")}.`);
    row.taxes = row.salesTax + row.tariffs + row.pollTax + row.marketFees;
  }
  return ledger;
}

function sumTaxParts(parts: Array<TaxParts | undefined>): number {
  return parts.reduce(
    (total, row) => total + (row?.salesTax || 0) + (row?.tariffs || 0) + (row?.pollTax || 0) + (row?.marketFees || 0),
    0
  );
}

function sumTaxBreakdown(parts: Array<TaxParts | undefined>): TaxParts {
  const total = { salesTax: 0, tariffs: 0, pollTax: 0, marketFees: 0 };
  for (const row of parts) {
    if (!row) continue;
    total.salesTax += row.salesTax;
    total.tariffs += row.tariffs;
    total.pollTax += row.pollTax;
    total.marketFees += row.marketFees;
  }
  return total;
}

function taxBreakdown(row: TaxParts): string {
  return `${t("Sales tax")}: ${reportNumber(row.salesTax)}; ${t("Tariffs")}: ${reportNumber(row.tariffs)}; ${t("Poll tax")}: ${reportNumber(row.pollTax)}; ${t("Market fees")}: ${reportNumber(row.marketFees)}`;
}

function reportNumber(value: number): string {
  return formatRpCoins(value);
}

function ratesFor(profile: Profile, direct: boolean): { product: number; tax: number } {
  const product =
    profile.scope === "burg"
      ? 1
      : profile.scope === "state"
        ? (profile.totalProduct || 0) + (direct ? profile.directProduct || 0 : 0)
        : profile.territoryProduct || 0;
  return { product, tax: profile.scope === "burg" ? 1 : profile.taxShare || 0 };
}

function isInTerritory(provinceId: number, territoryId: number, stateId: number): boolean {
  if (!territoryId) return false;
  let current: (typeof pack.provinces)[number] | undefined = pack.provinces[provinceId];
  const visited = new Set<number>();
  while (current && !current.removed && current.state === stateId && !visited.has(current.i)) {
    visited.add(current.i);
    if (current.i === territoryId) return true;
    current = current.liege ? pack.provinces[current.liege] : undefined;
  }
  return false;
}

function isDirectTerritory(provinceId: number, territoryId: number, stateId: number): boolean {
  return isInTerritory(provinceId, territoryId, stateId) && !pack.provinces[provinceId]?.liege;
}

function renderSummary(result: HTMLElement, calculation: IncomeTreeResult): void {
  const total = calculation.total;
  result.innerHTML = [
    row(t("Product base from recursive sum"), total.productBase),
    row(t("Tax base from recursive sum"), total.taxesBase),
    row(t("Product income from all rows"), total.productIncome),
    row(t("Tax income from all rows"), total.taxIncome),
    totalRow(t("Income per day"), total.daily),
    totalRow(t("Income per game month"), total.monthly),
    note(t("The report explains settlement, region and state rows, area shares, rates and tax attribution."))
  ].join("");
}

function createReport(calculation: IncomeTreeResult): string {
  const rows: string[][] = [];
  const addNode = (result: IncomeTreeResult, depth = 0) => {
    const { node, own, total } = result;
    rows.push([
      node.kind,
      `${"  ".repeat(depth)}${node.name}`,
      node.parent,
      reportNumber(own.productBase),
      node.productSource,
      `${rn(node.productRate * 100, 2)}%`,
      reportNumber(own.productIncome),
      reportNumber(own.taxesBase),
      node.taxSource,
      `${rn(node.taxRate * 100, 2)}%`,
      reportNumber(own.taxIncome),
      reportNumber(own.daily),
      reportNumber(own.monthly),
      node.explanation
    ]);
    for (const detail of node.details || [])
      rows.push([
        t("Calculation source"),
        `${"  ".repeat(depth + 1)}${detail}`,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        ""
      ]);
    for (const child of result.children) addNode(child, depth + 1);
    if (node.children.length)
      rows.push([
        t("Recursive subtotal"),
        node.name,
        "",
        reportNumber(total.productBase),
        "",
        "",
        reportNumber(total.productIncome),
        reportNumber(total.taxesBase),
        "",
        "",
        reportNumber(total.taxIncome),
        reportNumber(total.daily),
        reportNumber(total.monthly),
        t("Subtotal adds the local row and all recursively calculated children.")
      ]);
  };
  addNode(calculation);
  const profile = getProfile();
  const level = ensureEl<HTMLSelectElement>("incomeLevel").value as TargetMode;
  const stateName = ensureEl<HTMLSelectElement>("incomeState").selectedOptions[0]?.textContent || "";
  const territoryName = ensureEl<HTMLSelectElement>("incomeProvince").selectedOptions[0]?.textContent || "";
  const burgName = ensureEl<HTMLSelectElement>("incomeBurg").selectedOptions[0]?.textContent || "";
  const headers = [
    t("Row type"),
    t("Entity"),
    t("Parent entity"),
    t("Product base"),
    t("Product source"),
    t("Product rate"),
    t("Product income"),
    t("Tax base"),
    t("Tax source and attribution"),
    t("Tax rate"),
    t("Tax income"),
    t("Total per day"),
    t("Total per game month"),
    t("Why this value is included")
  ];
  return [
    [t("Income report"), ""],
    [t("Role"), profileName(profile)],
    [t("State"), stateName],
    [t("Territory"), territoryName],
    [t("Settlement"), level === "settlement" || profile.scope === "burg" ? burgName : ""],
    [
      t("Calculation target"),
      profile.scope === "burg" || level === "settlement"
        ? t("Individual settlement")
        : level === "country" || (profile.scope === "state" && !territoryName)
          ? t("Entire state")
          : t("Entire region")
    ],
    [t("Currency units"), t("Amounts are RP coin counts: 1 gold coin = 100 silver coins = 10,000 copper coins.")],
    [
      t("Economy run"),
      t("The report uses the most recent economy regeneration and the model's tax attribution rules.")
    ],
    headers,
    ...rows
  ]
    .map(row => row.map(csvCell).join(";"))
    .join("\r\n");
}

function csvCell(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function downloadReport(report: string): void {
  if (!report) return;
  const url = URL.createObjectURL(new Blob(["\uFEFF", report], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "income-calculation-report.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getProfile(): Profile {
  return PROFILES.find(profile => profile.id === ensureEl<HTMLSelectElement>("incomeProfile").value) || PROFILES[0];
}

function profileName(profile: Profile): string {
  const labels: Record<string, string> = {
    feudalRuler: "Feudal ruler",
    nonfeudalRuler: "Non-feudal ruler",
    feudalCounty: "Feudal count",
    feudalBaron: "Feudal baron",
    feudalLord: "Feudal lord",
    governorCounty: "Governor (county)",
    governorBaron: "Governor (barony)",
    governorLord: "Governor (lordship)",
    burgOwner: "Burg owner"
  };
  return t(labels[profile.id]);
}

function row(label: string, value: number): string {
  return `<p><span>${escapeHtml(label)}</span><strong style="float:right">${escapeHtml(formatRpCoins(value))}</strong></p>`;
}

function totalRow(label: string, value: number): string {
  return `<p class="total"><span>${escapeHtml(label)}</span><strong style="float:right">${escapeHtml(formatRpCoins(value))}</strong></p>`;
}

function note(message: string): string {
  return `<p class="muted">${escapeHtml(message)}</p>`;
}

function showResultMessage(result: HTMLElement, message: string): void {
  result.innerHTML = note(message);
}

export const IncomeCalculator = { open };
