import type { LaborLawItem, WageBoardRow } from '../data/infoHubData';

export function filterLaborLaws(laws: LaborLawItem[], rawQuery: string): LaborLawItem[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return laws;

  return laws.filter((item) => {
    const haystack = [
      item.title_en,
      item.title_bn,
      item.summary_en,
      item.summary_bn,
      item.sectionTag_en,
      item.sectionTag_bn,
      ...item.details_en,
      ...item.details_bn,
      ...item.keywords,
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(query);
  });
}

export function computeWageRowTotal(row: WageBoardRow): number {
  return row.basic + row.houseRent + row.medical + row.transport + row.food;
}

export function isValidWageBoardRow(row: WageBoardRow): boolean {
  const expectedHouseRent = Math.round(row.basic * 0.5);
  return row.houseRent === expectedHouseRent && computeWageRowTotal(row) === row.totalGross;
}
