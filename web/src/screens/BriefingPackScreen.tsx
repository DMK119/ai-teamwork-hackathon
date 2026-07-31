import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  apiErrorMessage,
  fetchBriefingPack,
  openBriefingPackPdf,
  startConference,
} from '../api/client';
import SafetyBanner from '../components/SafetyBanner';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type {
  BriefingItem,
  BriefingPack,
  Discipline,
} from '../types';

function disciplineLabel(discipline: Discipline | null): string {
  const labels: Record<Discipline, string> = {
    registered_nurse: 'Registered nursing',
    general_practice: 'General practice',
    dietetics: 'Dietetics',
    physiotherapy: 'Physiotherapy',
    pharmacy: 'Pharmacy',
    coordinator: 'Coordinator',
  };
  return discipline ? labels[discipline] : 'Patient or caregiver';
}

function BriefingItems({
  items,
  emptyText,
  onOpenDocument,
  onOpenConference,
}: {
  items: BriefingItem[];
  emptyText: string;
  onOpenDocument: (documentId: string) => void;
  onOpenConference: (conferenceId: string) => void;
}) {
  if (items.length === 0) {
    return <Text style={styles.emptyText}>{emptyText}</Text>;
  }
  return (
    <View style={styles.itemList}>
      {items.map((item, index) => (
        <View key={`${item.text}-${index}`} style={styles.itemCard}>
          <Text selectable style={styles.itemText}>
            {item.text}
          </Text>
          <View style={styles.citationRow}>
            {item.citations.map((citation) => (
              <Pressable
                accessibilityRole="button"
                key={[
                  citation.sourceType,
                  citation.documentId,
                  citation.claimId,
                  citation.conferenceId,
                  citation.conferenceItemId,
                ].join('-')}
                onPress={() =>
                  citation.sourceType === 'conference'
                    ? onOpenConference(citation.conferenceId!)
                    : onOpenDocument(citation.documentId!)
                }
                style={styles.citationButton}
              >
                <Text style={styles.citationText}>
                  {citation.sourceType === 'conference'
                    ? `Conference ${citation.conferenceId!.slice(0, 8)} · Outcome ${citation.conferenceItemId!.slice(-12)}`
                    : `Capture ${citation.documentId!.slice(0, 8)}${citation.claimId ? ` · Claim ${citation.claimId.slice(-12)}` : ''}`}{' '}
                  →
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

export default function BriefingPackScreen({
  packId,
  actorId,
  canCoordinate,
  onBack,
  onOpenDocument,
  onOpenConference,
}: {
  packId: string;
  actorId: string;
  canCoordinate: boolean;
  onBack: () => void;
  onOpenDocument: (documentId: string) => void;
  onOpenConference: (conferenceId: string) => void;
}) {
  const [pack, setPack] = useState<BriefingPack | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [conferenceError, setConferenceError] = useState<string | null>(null);
  const [startingConference, setStartingConference] = useState(false);

  useEffect(() => {
    fetchBriefingPack(packId, actorId)
      .then(setPack)
      .catch((requestError) =>
        setError(apiErrorMessage(requestError, 'The briefing pack could not be opened.'))
      );
  }, [actorId, packId]);

  if (!pack) {
    return (
      <View style={styles.page}>
        <SafetyBanner />
        <View accessibilityLiveRegion="polite" style={styles.loading}>
          {error ? (
            <>
              <Text style={styles.errorTitle}>Briefing pack unavailable</Text>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={onBack} style={styles.outlineButton}>
                <Text style={styles.outlineButtonText}>Back to resident</Text>
              </Pressable>
            </>
          ) : (
            <>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.emptyText}>Opening the saved briefing snapshot…</Text>
            </>
          )}
        </View>
      </View>
    );
  }

  const snapshot = pack.snapshot;
  return (
    <View style={styles.page}>
      <SafetyBanner />
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <Text style={styles.backText}>← Back to resident</Text>
          </Pressable>
          <Text style={styles.eyebrow}>SAVED CARE-CONFERENCE SNAPSHOT</Text>
          <Text accessibilityRole="header" style={typography.title}>
            {snapshot.resident.displayName}
          </Text>
          <Text style={styles.meta}>
            {snapshot.resident.roomLabel} · Generated{' '}
            {new Intl.DateTimeFormat('en-AU', {
              dateStyle: 'medium',
              timeStyle: 'short',
            }).format(new Date(snapshot.generatedAt))}
          </Text>
          <View style={styles.notice}>
            <Text style={styles.noticeText}>{snapshot.summaryNotice}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={async () => {
              setPdfError(null);
              try {
                await openBriefingPackPdf(pack.pdfUrl, actorId);
              } catch (requestError) {
                setPdfError(
                  apiErrorMessage(requestError, 'The local PDF could not be opened.')
                );
              }
            }}
            style={styles.primaryButton}
            testID="open-briefing-pdf"
          >
            <Text style={styles.primaryButtonText}>Open local PDF ↗</Text>
          </Pressable>
          {canCoordinate ? (
            <Pressable
              accessibilityRole="button"
              disabled={startingConference}
              onPress={async () => {
                setStartingConference(true);
                setConferenceError(null);
                try {
                  const conference = await startConference(
                    pack.residentId,
                    actorId,
                    pack.id
                  );
                  onOpenConference(conference.id);
                } catch (requestError) {
                  setConferenceError(
                    apiErrorMessage(
                      requestError,
                      'The conference workspace could not be started.'
                    )
                  );
                } finally {
                  setStartingConference(false);
                }
              }}
              style={styles.secondaryButton}
              testID="start-conference-from-pack"
            >
              {startingConference ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <Text style={styles.secondaryButtonText}>
                  Start conference from this pack
                </Text>
              )}
            </Pressable>
          ) : null}
          {pdfError ? <Text style={styles.pdfError}>{pdfError}</Text> : null}
          {conferenceError ? (
            <Text style={styles.pdfError}>{conferenceError}</Text>
          ) : null}

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              Changes since the previous conference
            </Text>
            <Text style={styles.sectionDescription}>
              {snapshot.changesSincePreviousConference.sinceLabel}
            </Text>
            <BriefingItems
              emptyText="No confirmed change is recorded."
              items={snapshot.changesSincePreviousConference.items}
              onOpenDocument={onOpenDocument}
              onOpenConference={onOpenConference}
            />
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              Discipline-by-discipline summary
            </Text>
            {snapshot.disciplineSections.map((section) => (
              <View key={section.discipline ?? 'patient'} style={styles.disciplineSection}>
                <Text accessibilityRole="header" style={styles.disciplineTitle}>
                  {disciplineLabel(section.discipline)}
                </Text>
                <BriefingItems
                  emptyText="No confirmed item is recorded."
                  items={section.items}
                  onOpenDocument={onOpenDocument}
                  onOpenConference={onOpenConference}
                />
              </View>
            ))}
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              Documented medicines
            </Text>
            <BriefingItems
              emptyText="No medicine claim is recorded."
              items={snapshot.documentedMedicines}
              onOpenDocument={onOpenDocument}
              onOpenConference={onOpenConference}
            />
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              Open contradictions and missing follow-ups
            </Text>
            {snapshot.openSignals.length === 0 ? (
              <Text style={styles.emptyText}>No open rule-based signal is recorded.</Text>
            ) : (
              <View style={styles.itemList}>
                {snapshot.openSignals.map((signal) => (
                  <View key={signal.id} style={styles.signalCard}>
                    <Text style={styles.signalTitle}>{signal.headline}</Text>
                    <Text style={styles.itemText}>{signal.explanation}</Text>
                    <Text style={styles.question}>{signal.questionToAsk}</Text>
                    {signal.evidence.map((evidence) => (
                      <Pressable
                        accessibilityRole="button"
                        key={`${evidence.documentId}-${evidence.claimId}`}
                        onPress={() => onOpenDocument(evidence.documentId)}
                        style={styles.citationButton}
                      >
                        <Text style={styles.citationText}>
                          {disciplineLabel(evidence.discipline)} · “{evidence.originalWording}” →
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ))}
              </View>
            )}
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              Overdue and upcoming actions
            </Text>
            <BriefingItems
              emptyText="No unconflicted action is recorded."
              items={snapshot.overdueAndUpcomingActions}
              onOpenDocument={onOpenDocument}
              onOpenConference={onOpenConference}
            />
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              Previous conference decisions
            </Text>
            <BriefingItems
              emptyText="No previous confirmed conference decision is recorded."
              items={snapshot.previousConferenceDecisions}
              onOpenConference={onOpenConference}
              onOpenDocument={onOpenDocument}
            />
          </View>

          <View
            style={styles.section}
            testID="briefing-unfinished-actions"
          >
            <Text accessibilityRole="header" style={typography.subtitle}>
              Unfinished conference actions
            </Text>
            <BriefingItems
              emptyText="No unfinished confirmed conference action is recorded."
              items={snapshot.unfinishedConferenceActions}
              onOpenConference={onOpenConference}
              onOpenDocument={onOpenDocument}
            />
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              Questions requiring team confirmation
            </Text>
            <BriefingItems
              emptyText="No open signal question is recorded."
              items={snapshot.questionsForTeam}
              onOpenDocument={onOpenDocument}
              onOpenConference={onOpenConference}
            />
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              Source appendix
            </Text>
            <View style={styles.itemList}>
              {snapshot.sources.map((source) => (
                <Pressable
                  accessibilityRole="button"
                  key={source.documentId}
                  onPress={() => onOpenDocument(source.documentId)}
                  style={styles.itemCard}
                >
                  <Text style={styles.itemText}>{source.filename}</Text>
                  <Text style={styles.meta}>
                    {disciplineLabel(source.discipline)}
                    {source.providerAsWritten ? ` · ${source.providerAsWritten}` : ''}
                    {source.documentDateAsWritten ? ` · ${source.documentDateAsWritten}` : ''}
                  </Text>
                  <Text style={styles.citationText}>Capture {source.documentId} →</Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  scrollBody: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg },
  content: { ...contentWidth, maxWidth: 960 },
  loading: {
    minHeight: 420,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  backButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.lg,
  },
  backText: { color: colors.primary, fontSize: 17, lineHeight: 24, fontWeight: '800' },
  eyebrow: {
    color: colors.primary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  meta: { ...typography.caption, marginTop: spacing.xs },
  notice: {
    backgroundColor: colors.warningBackground,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: 14,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  noticeText: { ...typography.body, color: colors.warningText, fontWeight: '700' },
  primaryButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    backgroundColor: colors.primary,
    borderRadius: 12,
    marginTop: spacing.md,
  },
  primaryButtonText: { color: colors.primaryText, fontSize: 17, fontWeight: '800' },
  secondaryButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 12,
    marginTop: spacing.sm,
  },
  secondaryButtonText: { color: colors.primary, fontSize: 17, fontWeight: '800' },
  pdfError: { ...typography.body, color: colors.warningText, marginTop: spacing.sm },
  section: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  sectionDescription: { ...typography.body, color: colors.muted, marginTop: spacing.xs },
  disciplineSection: { marginTop: spacing.lg },
  disciplineTitle: { ...typography.body, color: colors.primary, fontWeight: '800' },
  itemList: { gap: spacing.sm, marginTop: spacing.md },
  itemCard: {
    backgroundColor: colors.background,
    borderRadius: 12,
    padding: spacing.md,
  },
  itemText: { ...typography.body, fontWeight: '700' },
  emptyText: { ...typography.body, color: colors.muted, marginTop: spacing.sm },
  citationRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  citationButton: {
    ...touchTarget,
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  citationText: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
  },
  signalCard: {
    backgroundColor: colors.warningBackground,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: 12,
    padding: spacing.md,
  },
  signalTitle: { ...typography.subtitle, color: colors.warningText },
  question: {
    ...typography.body,
    color: colors.warningText,
    fontWeight: '800',
    marginTop: spacing.sm,
  },
  outlineButton: {
    ...touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 12,
  },
  outlineButtonText: { color: colors.primary, fontSize: 17, fontWeight: '800' },
  errorTitle: { ...typography.subtitle, color: colors.warningText },
  errorText: { ...typography.body, color: colors.warningText },
});
