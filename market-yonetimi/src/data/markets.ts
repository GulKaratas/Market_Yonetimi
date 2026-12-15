import type { CompetitorMarket } from '../types';
import { initialsOf } from '../utils/text';

export const OUR_MARKET_ID = 'bizim-market';

export const OUR_MARKET_VISUAL = {
  id: OUR_MARKET_ID,
  color: '#16A34A',
  softColor: '#E7F6EC',
  initials: 'BM',
} as const;

export const COMPETITOR_MARKETS: CompetitorMarket[] = [
  {
    id: 'a101',
    name: 'A101',
    color: '#C8102E',
    softColor: '#FDECEF',
    initials: 'A',
  },
  {
    id: 'bim',
    name: 'BİM',
    color: '#0B6FA4',
    softColor: '#E3F0F7',
    initials: 'B',
  },
  {
    id: 'sok',
    name: 'ŞOK',
    color: '#7C3AED',
    softColor: '#F0EAFB',
    initials: 'Ş',
  },
  {
    id: 'migros',
    name: 'Migros',
    color: '#E85D04',
    softColor: '#FDEEE3',
    initials: 'M',
  },
  {
    id: 'carrefoursa',
    name: 'CarrefourSA',
    color: '#004B8D',
    softColor: '#E4EDF7',
    initials: 'C',
  },
];

export function getMarketVisual(marketName: string) {
  const found = COMPETITOR_MARKETS.find((m) => m.name === marketName);
  if (found) return found;
  return { ...OUR_MARKET_VISUAL, initials: initialsOf(marketName) };
}