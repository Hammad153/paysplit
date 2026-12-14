import type { WalletColor } from '@paysplit/contracts';

export const WALLET_TONE: Record<WalletColor, { tile: string; soft: string }> = {
  GREEN: { tile: '#0f9523', soft: '#eaffed' },
  ORANGE: { tile: '#fc4f24', soft: '#ffede8' },
  PURPLE: { tile: '#8a38f5', soft: '#f0e5ff' },
  BLUE: { tile: '#33a7f5', soft: '#eaf6ff' },
  RED: { tile: '#e5383b', soft: '#ffeaea' },
  YELLOW: { tile: '#e0a100', soft: '#fff6dc' },
  GREY: { tile: '#667085', soft: '#f1f2f4' },
};

const CATEGORY_ICON_MAP: Record<string, string> = {
  TRAVEL: 'wcat-travel',
  EMERGENCY: 'wcat-emergency',
  INVESTMENT: 'wcat-investment',
};

export function walletIcon(category: string): string {
  const iconName = CATEGORY_ICON_MAP[category] ?? 'wcat-investment';
  return `/figma/${iconName}.svg`;
}
