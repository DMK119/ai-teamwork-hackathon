// Clean, calm, high-contrast - built for aged care/clinical use.
// Large touch targets, minimal clutter, per implementation-plan.md Section 7.

import type { TextStyle, ViewStyle } from 'react-native';

export const colors = {
  background: '#F4F6F5',
  surface: '#FFFFFF',
  primary: '#1F5E4B',
  primaryText: '#FFFFFF',
  text: '#1B1F1E',
  muted: '#5B6664',
  border: '#DCE3E0',
  danger: '#B3261E',
  warning: '#8A6D00',
  familyAccent: '#5B4B8A',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

export const typography: Record<'title' | 'subtitle' | 'body' | 'caption', TextStyle> = {
  title: { fontSize: 24, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: 18, fontWeight: '600', color: colors.text },
  body: { fontSize: 16, color: colors.text, lineHeight: 22 },
  caption: { fontSize: 13, color: colors.muted },
};

export const touchTarget: ViewStyle = { minHeight: 52 };
