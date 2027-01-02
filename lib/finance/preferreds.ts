export type PreferredHolding = {
  shares: number;
  price: number;
  basis: number | null;
};

export type SaleSlice = {
  sell: number;
  keep: number;
  proceeds: number;
};

export function capitalNeeded(monthlyTakeHome: number, yieldRate: number, distributionTax: number): number | null {
  const netYield = yieldRate * (1 - distributionTax);
  if (!(monthlyTakeHome >= 0) || !(netYield > 0)) return null;
  return (monthlyTakeHome * 12) / netYield;
}

export function gainTax(shares: number, price: number, basis: number | null, gainsTaxRate: number): number {
  if (basis == null || !(shares > 0) || !(price > basis)) return 0;
  return (price - basis) * shares * Math.max(0, gainsTaxRate);
}

export function netProceeds(holding: PreferredHolding, gainsTaxRate: number): number {
  const shares = Math.max(0, holding.shares);
  const price = Math.max(0, holding.price);
  return shares * price - gainTax(shares, price, holding.basis, gainsTaxRate);
}

export function netPerShare(holding: PreferredHolding, gainsTaxRate: number): number {
  if (!(holding.shares > 0)) {
    const price = Math.max(0, holding.price);
    if (!(price > 0)) return 0;
    return netProceeds({ ...holding, shares: 1 }, gainsTaxRate);
  }
  return netProceeds(holding, gainsTaxRate) / holding.shares;
}

function sellForTarget(holding: PreferredHolding, target: number, gainsTaxRate: number): SaleSlice {
  const shares = Math.max(0, holding.shares);
  const perShare = netPerShare(holding, gainsTaxRate);
  const sell = perShare > 0 ? Math.min(shares, Math.max(0, target) / perShare) : 0;
  return { sell, keep: shares - sell, proceeds: sell * perShare };
}

export function saleSequence(
  needed: number,
  first: PreferredHolding,
  second: PreferredHolding,
  gainsTaxRate: number,
): { first: SaleSlice; second: SaleSlice; shortfall: number } {
  const firstSale = sellForTarget(first, needed, gainsTaxRate);
  const secondSale = sellForTarget(second, Math.max(0, needed - firstSale.proceeds), gainsTaxRate);
  const raised = firstSale.proceeds + secondSale.proceeds;
  return { first: firstSale, second: secondSale, shortfall: Math.max(0, needed - raised) };
}

export function saleSplit(
  needed: number,
  asst: PreferredHolding,
  mstr: PreferredHolding,
  asstShare: number,
  gainsTaxRate: number,
): { asst: SaleSlice; mstr: SaleSlice; shortfall: number } {
  const weight = Math.min(1, Math.max(0, asstShare));
  const asstSale = sellForTarget(asst, needed * weight, gainsTaxRate);
  const mstrSale = sellForTarget(mstr, needed * (1 - weight), gainsTaxRate);
  return { asst: asstSale, mstr: mstrSale, shortfall: Math.max(0, needed - asstSale.proceeds - mstrSale.proceeds) };
}

export function monthlyIncomeFromProceeds(netProceedsValue: number, yieldRate: number, distributionTax: number): number {
  return Math.max(0, netProceedsValue) * yieldRate * (1 - distributionTax) / 12;
}

export function coverage(netProceedsValue: number, needed: number | null): { ratio: number | null; gap: number | null } {
  if (needed == null || !(needed > 0)) return { ratio: null, gap: null };
  return { ratio: netProceedsValue / needed, gap: netProceedsValue - needed };
}
