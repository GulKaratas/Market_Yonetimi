export const colors = {
  primary: '#16A34A',
  primaryDark: '#15803D',
  primaryDeep: '#14532D',
  primarySoft: '#E7F6EC',
  primaryTint: '#C8ECD4',
  mint: '#EAF7EF',
  mintStrong: '#DCF2E3',
  bg: '#F5FAF6',
  surface: '#FFFFFF',
  surfaceMuted: '#EDF4EE',
  ink: '#1C2B21',
  inkSoft: '#3E4A43',
  muted: '#8AA08F',
  mutedDark: '#5F7264',
  border: '#E3EEE5',
  borderStrong: '#C4DECC',
  success: '#15803D',
  successSoft: '#DFF5E6',
  warning: '#D97706',
  warningSoft: '#FEF3E2',
  danger: '#DC2626',
  dangerSoft: '#FDECEC',
  gold: '#9A6B12',
  goldSoft: '#FAF0D7',
  overlay: 'rgba(20, 40, 28, 0.55)',
  white: '#FFFFFF',
  scanGreen: '#4ADE80',
  darkTooltip: '#1F2A24',
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  xxxl: 36,
} as const;

export const radius = {
  xs: 8,
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const shadowCard = {
  shadowColor: '#14532D',
  shadowOpacity: 0.06,
  shadowRadius: 18,
  shadowOffset: { width: 0, height: 8 },
  elevation: 3,
} as const;

export const shadowFloating = {
  shadowColor: '#14532D',
  shadowOpacity: 0.18,
  shadowRadius: 24,
  shadowOffset: { width: 0, height: 10 },
  elevation: 10,
} as const;

export const TAB_BAR_HEIGHT = 118;
