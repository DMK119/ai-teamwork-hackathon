import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing, touchTarget, typography } from '../theme';
import { uiText } from '../i18n';
import type { Language } from '../types';

export default function LanguagePicker({
  value,
  onChange,
  compact = false,
}: {
  value: Language;
  onChange: (language: Language) => void;
  compact?: boolean;
}) {
  const [focusedOption, setFocusedOption] = React.useState<Language | null>(null);
  const options: ReadonlyArray<{ value: Language; label: string; hint: string }> = [
    {
      value: 'en',
      label: 'English',
      hint: uiText(value, 'Plain English explanations', '简明英语解释'),
    },
    {
      value: 'zh-CN',
      label: '简体中文',
      hint: uiText(value, 'Simplified Chinese explanations', '简体中文解释'),
    },
  ];

  return (
    <View style={styles.container}>
      {!compact && (
        <Text style={styles.label}>
          {uiText(value, 'Preferred explanation language', '首选解释语言')}
        </Text>
      )}
      <View style={styles.options}>
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <Pressable
              key={option.value}
              aria-checked={selected}
              accessibilityLabel={`${option.label}. ${option.hint}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onBlur={() => setFocusedOption(null)}
              onFocus={() => setFocusedOption(option.value)}
              onPress={() => onChange(option.value)}
              style={[
                styles.option,
                compact && styles.optionCompact,
                selected && styles.optionSelected,
                focusedOption === option.value && styles.focused,
              ]}
              testID={`language-${option.value}`}
            >
              <Text style={[styles.optionText, selected && styles.optionTextSelected]}>{option.label}</Text>
              {!compact && <Text style={[styles.hint, selected && styles.hintSelected]}>{option.hint}</Text>}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  label: {
    ...typography.subtitle,
    marginBottom: spacing.sm,
  },
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  option: {
    ...touchTarget,
    flexGrow: 1,
    minWidth: 180,
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  optionCompact: {
    minWidth: 112,
    flexGrow: 0,
  },
  optionSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  focused: {
    borderColor: colors.focus,
    borderWidth: 3,
  },
  optionText: {
    color: colors.text,
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '700',
  },
  optionTextSelected: {
    color: colors.primaryText,
  },
  hint: {
    ...typography.caption,
    marginTop: 2,
  },
  hintSelected: {
    color: colors.primaryText,
  },
});
