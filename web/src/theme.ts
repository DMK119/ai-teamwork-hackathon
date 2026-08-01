import type { TextStyle, ViewStyle } from 'react-native';

export const colors = {
  background: '#F3F6F2',
  surface: '#FFFFFF',
  surfaceMuted: '#EAF1EC',
  primary: '#174C3C',
  primaryStrong: '#0E382C',
  primaryText: '#FFFFFF',
  text: '#17201D',
  muted: '#4D5B56',
  border: '#C9D5CF',
  focus: '#C56A13',
  warningBackground: '#FFF4D8',
  warningBorder: '#8A6413',
  warningText: '#4D3908',
  softBlue: '#E8F0F5',
  blueText: '#244D65',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

export const typography: Record<'display' | 'title' | 'subtitle' | 'body' | 'caption', TextStyle> = {
  display: { fontSize: 34, lineHeight: 42, fontWeight: '800', color: colors.text },
  title: { fontSize: 28, lineHeight: 35, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: 20, lineHeight: 27, fontWeight: '700', color: colors.text },
  body: { fontSize: 18, lineHeight: 27, color: colors.text },
  caption: { fontSize: 15, lineHeight: 21, color: colors.muted },
};

export const touchTarget: ViewStyle = {
  minHeight: 52,
};

export const contentWidth: ViewStyle = {
  width: '100%',
  maxWidth: 920,
  alignSelf: 'center',
};
