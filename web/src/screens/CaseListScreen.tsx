import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { fetchResidents } from '../api/client';
import LanguagePicker from '../components/LanguagePicker';
import SafetyBanner from '../components/SafetyBanner';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type { CareSession, Language, Resident } from '../types';

function modeLabel(session: CareSession): string {
  if (session.mode === 'self') return 'Managing my care';
  if (session.mode === 'caregiver') return 'Helping people I support';
  const discipline = session.discipline?.replaceAll('_', ' ') ?? 'care specialist';
  return `Care specialist · ${discipline}`;
}

function listTitle(session: CareSession): string {
  if (session.mode === 'self') return 'My care record';
  if (session.mode === 'caregiver') return 'People I support';
  return 'Assigned residents';
}

function formatDate(value: string | null): string {
  if (!value) return 'Not scheduled';
  return new Intl.DateTimeFormat('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

export default function CaseListScreen({
  session,
  preferredLanguage,
  onChangeLanguage,
  onReset,
  onOpenResident,
}: {
  session: CareSession;
  preferredLanguage: Language;
  onChangeLanguage: (language: Language) => void;
  onReset: () => void;
  onOpenResident: (resident: Resident) => void;
}) {
  const [residents, setResidents] = useState<Resident[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setResidents(null);
    setError(null);
    fetchResidents(session.actorId)
      .then(setResidents)
      .catch(() => {
        setResidents([]);
        setError('The assigned residents could not be loaded. Check that the local server is running.');
      });
  }, [session.actorId]);

  useEffect(load, [load]);

  return (
    <View style={styles.page}>
      <SafetyBanner />
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <View style={styles.topRow}>
            <View style={styles.headingGroup}>
              <Text style={styles.eyebrow}>CARE CIRCLE WORKSPACE</Text>
              <Text accessibilityRole="header" style={typography.title}>
                {listTitle(session)}
              </Text>
              <Text style={styles.intro}>
                Synthetic demo residents only. Open a resident to review sources or capture an update.
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={onReset}
              style={({ pressed }) => [styles.textButton, pressed && styles.textButtonPressed]}
            >
              <Text style={styles.textButtonLabel}>Change setup</Text>
            </Pressable>
          </View>

          <View style={styles.preferencePanel}>
            <View style={styles.preferenceCopy}>
              <Text style={styles.preferenceLabel}>Viewing as</Text>
              <Text style={styles.preferenceValue}>{modeLabel(session)}</Text>
            </View>
            <View style={styles.languageBlock}>
              <Text style={styles.preferenceLabel}>Explanation language</Text>
              <LanguagePicker compact value={preferredLanguage} onChange={onChangeLanguage} />
            </View>
          </View>

          {residents === null ? (
            <View accessibilityLiveRegion="polite" style={styles.stateBox}>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.stateText}>Loading residents…</Text>
            </View>
          ) : error ? (
            <View accessibilityLiveRegion="polite" style={styles.errorBox}>
              <Text style={styles.errorTitle}>Residents unavailable</Text>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={load} style={styles.retryButton}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.caseList}>
              <Text style={styles.listLabel}>
                {residents.length} {residents.length === 1 ? 'RESIDENT' : 'RESIDENTS'}
              </Text>
              {residents.map((resident) => (
                <Pressable
                  key={resident.id}
                  accessibilityLabel={`${resident.displayName}. ${resident.roomLabel}. ${resident.description}`}
                  accessibilityRole="button"
                  onPress={() => onOpenResident(resident)}
                  style={({ pressed }) => [styles.caseCard, pressed && styles.caseCardPressed]}
                  testID={`resident-card-${resident.id}`}
                >
                  <View style={styles.caseHeader}>
                    <Text style={styles.caseTag}>{resident.roomLabel}</Text>
                    <Text style={styles.openLabel}>Open resident →</Text>
                  </View>
                  <Text style={styles.caseTitle}>{resident.displayName}</Text>
                  <Text style={styles.caseDescription}>{resident.description}</Text>
                  <Text style={styles.caseDescription}>
                    Next conference: {formatDate(resident.nextConferenceAt)} · Latest update:{' '}
                    {formatDate(resident.updatedAt)}
                  </Text>
                  <View style={styles.metrics}>
                    <Text style={styles.metric}>{resident.documentCount} documents</Text>
                    <Text style={styles.metric}>{resident.medicationCount} medicines documented</Text>
                    <Text style={styles.metric}>{resident.openFlagCount} open signals</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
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
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  content: {
    ...contentWidth,
  },
  topRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  headingGroup: {
    flex: 1,
    minWidth: 260,
  },
  eyebrow: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: spacing.xs,
  },
  intro: {
    ...typography.body,
    color: colors.muted,
    marginTop: spacing.sm,
  },
  textButton: {
    ...touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  textButtonPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  textButtonLabel: {
    color: colors.primary,
    fontSize: 17,
    fontWeight: '700',
  },
  preferencePanel: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: spacing.md,
    marginTop: spacing.xl,
  },
  preferenceCopy: {
    flexGrow: 1,
    minWidth: 180,
    justifyContent: 'center',
  },
  languageBlock: {
    flexGrow: 1,
    minWidth: 250,
  },
  preferenceLabel: {
    ...typography.caption,
    fontWeight: '700',
    marginBottom: spacing.xs,
  },
  preferenceValue: {
    ...typography.body,
    fontWeight: '700',
  },
  stateBox: {
    minHeight: 240,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  stateText: {
    ...typography.body,
    color: colors.muted,
  },
  errorBox: {
    marginTop: spacing.xl,
    borderWidth: 2,
    borderColor: colors.warningBorder,
    borderRadius: 16,
    backgroundColor: colors.warningBackground,
    padding: spacing.lg,
  },
  errorTitle: {
    ...typography.subtitle,
    color: colors.warningText,
  },
  errorText: {
    ...typography.body,
    color: colors.warningText,
    marginTop: spacing.sm,
  },
  retryButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    backgroundColor: colors.primary,
    borderRadius: 12,
    marginTop: spacing.md,
  },
  retryText: {
    color: colors.primaryText,
    fontSize: 17,
    fontWeight: '700',
  },
  caseList: {
    marginTop: spacing.xl,
    gap: spacing.md,
  },
  listLabel: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  caseCard: {
    ...touchTarget,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 18,
    padding: spacing.lg,
  },
  caseCardPressed: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceMuted,
  },
  caseHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  caseTag: {
    color: colors.blueText,
    backgroundColor: colors.softBlue,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: 8,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
  },
  openLabel: {
    color: colors.primary,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  caseTitle: {
    ...typography.subtitle,
    marginTop: spacing.md,
  },
  caseDescription: {
    ...typography.body,
    color: colors.muted,
    marginTop: spacing.sm,
  },
  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  metric: {
    color: colors.muted,
    backgroundColor: colors.background,
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
});
