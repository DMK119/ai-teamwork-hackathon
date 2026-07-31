import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import LanguagePicker from '../components/LanguagePicker';
import SafetyBanner from '../components/SafetyBanner';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type { CareMode, CareSession, Language } from '../types';

const MODES: ReadonlyArray<{ value: CareMode; label: string; description: string }> = [
  {
    value: 'self',
    label: 'I am managing my care',
    description: 'Bring paperwork from different appointments into one clear, source-backed view.',
  },
  {
    value: 'caregiver',
    label: 'I am helping someone',
    description: 'Help a family member understand records and prepare questions for their care team.',
  },
];

export default function WelcomeScreen({ onStart }: { onStart: (session: CareSession) => void }) {
  const [mode, setMode] = useState<CareMode>('self');
  const [preferredLanguage, setPreferredLanguage] = useState<Language>('en');
  const [focusedControl, setFocusedControl] = useState<string | null>(null);

  return (
    <View style={styles.page}>
      <SafetyBanner />
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <Text style={styles.eyebrow}>CARE CIRCLE TRANSLATOR</Text>
          <Text accessibilityRole="header" style={typography.display}>
            Make sense of care paperwork—together.
          </Text>
          <Text style={styles.lede}>
            Turn documents from different clinicians into clear explanations, a source-based checklist, and
            questions to confirm with a doctor or pharmacist.
          </Text>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Who is using this workspace?</Text>
            <View style={styles.modeList}>
              {MODES.map((option) => {
                const selected = mode === option.value;
                return (
                  <Pressable
                    key={option.value}
                    aria-checked={selected}
                    accessibilityLabel={`${option.label}. ${option.description}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onBlur={() => setFocusedControl(null)}
                    onFocus={() => setFocusedControl(`mode-${option.value}`)}
                    onPress={() => setMode(option.value)}
                    style={[
                      styles.modeCard,
                      selected && styles.modeCardSelected,
                      focusedControl === `mode-${option.value}` && styles.focused,
                    ]}
                    testID={`mode-${option.value}`}
                  >
                    <View style={[styles.radio, selected && styles.radioSelected]}>
                      {selected && <View style={styles.radioDot} />}
                    </View>
                    <View style={styles.modeCopy}>
                      <Text style={styles.modeTitle}>{option.label}</Text>
                      <Text style={styles.modeDescription}>{option.description}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.section}>
            <LanguagePicker value={preferredLanguage} onChange={setPreferredLanguage} />
          </View>

          <Pressable
            accessibilityRole="button"
            onBlur={() => setFocusedControl(null)}
            onFocus={() => setFocusedControl('continue')}
            onPress={() => onStart({ mode, preferredLanguage })}
            style={({ pressed }) => [
              styles.continueButton,
              pressed && styles.continuePressed,
              focusedControl === 'continue' && styles.buttonFocused,
            ]}
          >
            <Text style={styles.continueText}>Continue to synthetic cases</Text>
          </Pressable>

          <Text style={styles.boundary}>
            Care Circle Translator does not diagnose, prescribe, or tell anyone to change a medicine. Confirm
            medication questions with a doctor or pharmacist.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollBody: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  content: {
    ...contentWidth,
    maxWidth: 780,
  },
  eyebrow: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: 1.1,
    marginBottom: spacing.sm,
  },
  lede: {
    ...typography.body,
    color: colors.muted,
    maxWidth: 720,
    marginTop: spacing.md,
  },
  section: {
    marginTop: spacing.xl,
  },
  sectionLabel: {
    ...typography.subtitle,
    marginBottom: spacing.sm,
  },
  modeList: {
    gap: spacing.sm,
  },
  modeCard: {
    ...touchTarget,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.surface,
    padding: spacing.md,
  },
  modeCardSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceMuted,
  },
  focused: {
    borderColor: colors.focus,
    borderWidth: 3,
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  radioSelected: {
    borderColor: colors.primary,
  },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.primary,
  },
  modeCopy: {
    flex: 1,
  },
  modeTitle: {
    ...typography.subtitle,
  },
  modeDescription: {
    ...typography.body,
    color: colors.muted,
    marginTop: spacing.xs,
  },
  continueButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingHorizontal: spacing.lg,
    marginTop: spacing.xl,
    borderWidth: 3,
    borderColor: colors.primary,
  },
  continuePressed: {
    backgroundColor: colors.primaryStrong,
  },
  buttonFocused: {
    borderColor: colors.focus,
  },
  continueText: {
    color: colors.primaryText,
    fontSize: 18,
    lineHeight: 25,
    fontWeight: '700',
  },
  boundary: {
    ...typography.caption,
    maxWidth: 700,
    marginTop: spacing.lg,
    paddingBottom: spacing.lg,
  },
});
