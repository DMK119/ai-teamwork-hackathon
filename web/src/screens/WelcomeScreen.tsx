import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import LanguagePicker from '../components/LanguagePicker';
import { fetchDemoActors } from '../api/client';
import { disciplineRoleLabel, uiText } from '../i18n';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type { CareMode, CareSession, DemoActor, Discipline, Language } from '../types';

export default function WelcomeScreen({ onStart }: { onStart: (session: CareSession) => void }) {
  const [mode, setMode] = useState<CareMode>('self');
  const [discipline, setDiscipline] = useState<Discipline>('registered_nurse');
  const [preferredLanguage, setPreferredLanguage] = useState<Language>('en');
  const [focusedControl, setFocusedControl] = useState<string | null>(null);
  const [actors, setActors] = useState<DemoActor[]>([]);
  const [actorError, setActorError] = useState(false);

  useEffect(() => {
    fetchDemoActors().then(setActors).catch(() => setActorError(true));
  }, []);

  const selectedActor = useMemo(
    () =>
      actors.find(
        (actor) =>
          actor.mode === mode && (mode !== 'specialist' || actor.discipline === discipline)
      ),
    [actors, discipline, mode]
  );

  const continueLabel =
    mode === 'self'
      ? uiText(preferredLanguage, 'Open care dashboard', '打开照护仪表板')
      : mode === 'caregiver'
        ? uiText(preferredLanguage, 'View people I support', '查看我支持的人')
        : uiText(preferredLanguage, 'View assigned residents', '查看分配的住民');

  const modes: ReadonlyArray<{ value: CareMode; label: string; description: string }> = [
    {
      value: 'self',
      label: uiText(preferredLanguage, 'Myself and family', '我和家人'),
      description: uiText(
        preferredLanguage,
        'Bring paperwork from different appointments into one clear, source-backed view, and help family members understand records and prepare questions for their care team.',
        '将自己和家人不同就诊的文件整理成清晰、可追溯来源的记录，帮助家人理解记录，并为照护团队准备问题。'
      ),
    },
    {
      value: 'caregiver',
      label: uiText(preferredLanguage, 'I am a caregiver', '我是照护者'),
      description: uiText(
        preferredLanguage,
        'Open records you are authorised to support and get plain-language, source-backed answers for day-to-day care.',
        '打开您获授权支持的记录，并获取用于日常照护的通俗、有来源依据的回答。'
      ),
    },
    {
      value: 'specialist',
      label: uiText(preferredLanguage, 'I am a care specialist', '我是照护专业人员'),
      description: uiText(
        preferredLanguage,
        'Open assigned residents and capture observations while they are fresh.',
        '查看已分配的住民，并在观察记忆清晰时随手记录。'
      ),
    },
  ];

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <Text style={styles.eyebrow}>CARE CIRCLE TRANSLATOR</Text>
          <Text accessibilityRole="header" style={typography.display}>
            {uiText(preferredLanguage, 'Make sense of care paperwork—together.', '一起看懂照护文件。')}
          </Text>
          <Text style={styles.lede}>
            {uiText(
              preferredLanguage,
              'Turn documents from different clinicians into clear explanations, a source-based checklist, and questions to confirm with a doctor or pharmacist.',
              '将不同临床人员的文件整理成清晰解释、有来源依据的清单，以及需向医生或药剂师确认的问题。'
            )}
          </Text>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>
              {uiText(preferredLanguage, 'Who is using this workspace?', '谁在使用这个工作区？')}
            </Text>
            <View style={styles.modeList}>
              {modes.map((option) => {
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

          {mode === 'specialist' ? (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>
                {uiText(preferredLanguage, 'Your discipline', '您的专业')}
              </Text>
              <View accessibilityRole="radiogroup" style={styles.disciplineList}>
                {(['registered_nurse', 'physiotherapy', 'dietetics', 'general_practice', 'pharmacy', 'coordinator'] as Discipline[]).map((value) => {
                  const selected = discipline === value;
                  return (
                    <Pressable
                      key={value}
                      aria-checked={selected}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => setDiscipline(value)}
                      style={[
                        styles.disciplineButton,
                        selected && styles.disciplineButtonSelected,
                      ]}
                      testID={`discipline-${value}`}
                    >
                      <Text
                        style={[
                          styles.disciplineText,
                          selected && styles.disciplineTextSelected,
                        ]}
                      >
                        {disciplineRoleLabel(preferredLanguage, value)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          <View style={styles.section}>
            <LanguagePicker value={preferredLanguage} onChange={setPreferredLanguage} />
          </View>

          <Pressable
            accessibilityRole="button"
            onBlur={() => setFocusedControl(null)}
            onFocus={() => setFocusedControl('continue')}
            disabled={!selectedActor}
            onPress={() =>
              selectedActor &&
              onStart({
                actorId: selectedActor.id,
                mode,
                discipline: selectedActor.discipline,
                preferredLanguage,
              })
            }
            style={({ pressed }) => [
              styles.continueButton,
              pressed && styles.continuePressed,
              focusedControl === 'continue' && styles.buttonFocused,
              !selectedActor && styles.buttonDisabled,
            ]}
          >
            <Text style={styles.continueText}>{continueLabel}</Text>
          </Pressable>

          {actorError ? (
            <Text accessibilityLiveRegion="polite" style={styles.loadError}>
              {uiText(
                preferredLanguage,
                'Demo roles could not be loaded. Check that the local server is running.',
                '无法加载演示角色。请检查本地服务器是否正在运行。'
              )}
            </Text>
          ) : null}

          <Text style={styles.boundary}>
            {uiText(
              preferredLanguage,
              'Care Circle Translator does not diagnose, prescribe, or tell anyone to change a medicine. Confirm medication questions with a doctor or pharmacist.',
              '照护圈翻译器不进行诊断、开药，也不会要求任何人更改用药。用药问题请向医生或药剂师确认。'
            )}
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
  disciplineList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  disciplineButton: {
    ...touchTarget,
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
  },
  disciplineButtonSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceMuted,
  },
  disciplineText: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
  disciplineTextSelected: {
    color: colors.primary,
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
  buttonDisabled: {
    opacity: 0.55,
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
  loadError: {
    ...typography.caption,
    color: colors.warningText,
    marginTop: spacing.sm,
  },
});
