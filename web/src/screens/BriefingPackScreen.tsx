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
} from '../api/client';
import { disciplineCaseFileLabel, formatAppDateTime, uiText } from '../i18n';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type {
  BriefingItem,
  BriefingPack,
  Language,
} from '../types';

function BriefingItems({
  items,
  emptyText,
  onOpenDocument,
}: {
  items: BriefingItem[];
  emptyText: string;
  onOpenDocument: (documentId: string) => void;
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
            {item.citations.filter((citation) => citation.sourceType === 'capture').map((citation) => (
              <Pressable
                accessibilityRole="button"
                key={[
                  citation.sourceType,
                  citation.documentId,
                  citation.claimId,
                  citation.conferenceId,
                  citation.conferenceItemId,
                ].join('-')}
                onPress={() => onOpenDocument(citation.documentId!)}
                style={styles.citationButton}
              >
                <Text style={styles.citationText}>
                  {`Capture ${citation.documentId!.slice(0, 8)}${citation.claimId ? ` · Claim ${citation.claimId.slice(-12)}` : ''}`}{' '}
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
  preferredLanguage,
  onBack,
  onOpenDocument,
}: {
  packId: string;
  actorId: string;
  preferredLanguage: Language;
  onBack: () => void;
  onOpenDocument: (documentId: string) => void;
}) {
  const [pack, setPack] = useState<BriefingPack | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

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
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <Text style={styles.backText}>← Back to resident</Text>
          </Pressable>
          <Text style={styles.eyebrow}>
            {uiText(preferredLanguage, 'SAVED PRE-CONFERENCE SNAPSHOT', '已保存的会议前快照')}
          </Text>
          <Text accessibilityRole="header" style={typography.title}>
            {snapshot.resident.displayName}
          </Text>
          <Text style={styles.meta}>
            {snapshot.resident.roomLabel} · {uiText(preferredLanguage, 'Generated', '生成于')}{' '}
            {formatAppDateTime(snapshot.generatedAt, preferredLanguage)}
          </Text>
          <View style={styles.notice}>
            <Text style={styles.noticeText}>{snapshot.summaryNotice}</Text>
          </View>
          <View style={styles.aiSummaryCard} testID="briefing-ai-summary">
            <Text style={styles.aiEyebrow}>
              {uiText(preferredLanguage, 'AI REPORT SUMMARY', 'AI 报告摘要')}
            </Text>
            <Text selectable style={styles.aiOverview}>{snapshot.aiSummary.overview}</Text>
            <Text accessibilityRole="header" style={styles.positiveTitle}>
              {uiText(preferredLanguage, 'What looks positive', '积极方面')}
            </Text>
            <BriefingItems
              emptyText={uiText(
                preferredLanguage,
                'No clearly positive finding was identified in the available record.',
                '现有记录中未发现明确的积极信息。'
              )}
              items={snapshot.aiSummary.positives}
              onOpenDocument={onOpenDocument}
            />
            <Text accessibilityRole="header" style={styles.concernTitle}>
              {uiText(preferredLanguage, 'Concerns and items needing attention', '需要关注的问题')}
            </Text>
            <BriefingItems
              emptyText={uiText(
                preferredLanguage,
                'No concern was identified in the available record.',
                '现有记录中未发现需要关注的问题。'
              )}
              items={snapshot.aiSummary.concerns}
              onOpenDocument={onOpenDocument}
            />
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
            <Text style={styles.primaryButtonText}>
              {uiText(preferredLanguage, 'Open local PDF ↗', '打开本地 PDF ↗')}
            </Text>
          </Pressable>
          {pdfError ? <Text style={styles.pdfError}>{pdfError}</Text> : null}

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              {uiText(preferredLanguage, 'Recent Confirmed Changes', '最近确认的变化')}
            </Text>
            <Text style={styles.sectionDescription}>
              {snapshot.changesSincePreviousConference.sinceLabel}
            </Text>
            <BriefingItems
              emptyText={uiText(preferredLanguage, 'No confirmed change is recorded.', '暂无已确认的变化。')}
              items={snapshot.changesSincePreviousConference.items}
              onOpenDocument={onOpenDocument}
            />
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              {uiText(preferredLanguage, 'Summary by Discipline', '按专业分类的摘要')}
            </Text>
            {snapshot.disciplineSections.map((section) => (
              <View key={section.discipline ?? 'patient'} style={styles.disciplineSection}>
                <Text accessibilityRole="header" style={styles.disciplineTitle}>
                  {disciplineCaseFileLabel(preferredLanguage, section.discipline)}
                </Text>
                <BriefingItems
                  emptyText={uiText(preferredLanguage, 'No confirmed item is recorded.', '暂无已确认项目。')}
                  items={section.items}
                  onOpenDocument={onOpenDocument}
                />
              </View>
            ))}
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              {uiText(preferredLanguage, 'Documented Medicines', '已记录药品')}
            </Text>
            <BriefingItems
              emptyText={uiText(preferredLanguage, 'No medicine claim is recorded.', '暂无药品记录。')}
              items={snapshot.documentedMedicines}
              onOpenDocument={onOpenDocument}
            />
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              {uiText(preferredLanguage, 'Questions and Missing Follow-Ups to Confirm', '需确认的疑问与缺失随访')}
            </Text>
            {snapshot.openSignals.length === 0 ? (
              <Text style={styles.emptyText}>
                {uiText(preferredLanguage, 'No open rule-based signal is recorded.', '暂无待确认的规则信号。')}
              </Text>
            ) : (
              <View style={styles.itemList}>
                {snapshot.openSignals.map((signal) => (
                  <View
                    key={signal.id}
                    style={styles.signalCard}
                    testID={`briefing-signal-${signal.type}`}
                  >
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
                          {disciplineCaseFileLabel(preferredLanguage, evidence.discipline)} · “{evidence.originalWording}” →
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
              {uiText(preferredLanguage, 'Overdue and Upcoming Actions', '逾期与即将到期的事项')}
            </Text>
            <BriefingItems
              emptyText={uiText(preferredLanguage, 'No unconflicted action is recorded.', '暂无无冲突的待办事项。')}
              items={snapshot.overdueAndUpcomingActions}
              onOpenDocument={onOpenDocument}
            />
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              {uiText(preferredLanguage, 'Questions Requiring Team Confirmation', '需团队确认的问题')}
            </Text>
            <BriefingItems
              emptyText={uiText(preferredLanguage, 'No open signal question is recorded.', '暂无待确认问题。')}
              items={snapshot.questionsForTeam}
              onOpenDocument={onOpenDocument}
            />
          </View>

          <View style={styles.section}>
            <Text accessibilityRole="header" style={typography.subtitle}>
              {uiText(preferredLanguage, 'Source Appendix', '来源附录')}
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
                    {disciplineCaseFileLabel(preferredLanguage, source.discipline)}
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
  aiSummaryCard: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 18,
    padding: spacing.lg,
    marginTop: spacing.md,
    marginBottom: spacing.lg,
  },
  aiEyebrow: {
    color: colors.primary,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  aiOverview: { ...typography.body, fontWeight: '800', marginTop: spacing.sm },
  positiveTitle: { ...typography.subtitle, color: colors.primary, marginTop: spacing.lg },
  concernTitle: { ...typography.subtitle, color: colors.warningText, marginTop: spacing.lg },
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
