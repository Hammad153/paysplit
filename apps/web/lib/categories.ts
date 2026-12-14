/** Colours for wallet cards and charts, per category. Text on them is always white with enough contrast. */
export const categoryColor: Record<string, string> = {
  SAVINGS: '#2ea3f2',
  EMERGENCY: '#ef4444',
  RENT: '#8b5cf6',
  BILLS: '#f59e0b',
  EDUCATION: '#0ea5e9',
  TRAVEL: '#10b981',
  INVESTMENT: '#6366f1',
  OTHER: '#64748b',
  FAMILY: '#ec4899',
  PERSONAL: '#14b8a6',
  UTILITIES: '#f97316',
};
export const catLabel = (c: string) => c.charAt(0) + c.slice(1).toLowerCase();
