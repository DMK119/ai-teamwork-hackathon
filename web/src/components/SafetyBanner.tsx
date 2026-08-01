import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, contentWidth, spacing } from '../theme';

export default function SafetyBanner() {
  return (
    <View
      accessible
      accessibilityLabel="Demo data only. Source-backed. Not medical advice."
      style={styles.outer}
      testID="safety-banner"
    >
      <View style={styles.inner}>
        <Text style={styles.label}>DEMO DATA ONLY</Text>
        <Text style={styles.text}>Source-backed · Not medical advice</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    width: '100%',
    backgroundColor: colors.warningBackground,
    borderBottomWidth: 1,
    borderBottomColor: colors.warningBorder,
  },
  inner: {
    ...contentWidth,
    minHeight: 52,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  label: {
    color: colors.warningText,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  text: {
    color: colors.warningText,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
  },
});
