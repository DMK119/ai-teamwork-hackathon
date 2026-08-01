import React, { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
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
  fetchBriefingPacks,
  fetchCaseFile,
  fetchDocuments,
  fetchResident,
  fetchResidentSummary,
  generateBriefingPack,
  runReconciliation,
} from '../api/client';
import {
  disciplineCaseFileLabel,
  formatAppDateTime,
  languageLabel,
  residentDescription,
  uiText,
} from '../i18n';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type {
  BriefingPack,
  CaseFileEntry,
  ConfirmedDocument,
  Discipline,
  DocumentType,
  Language,
  Resident,
  ResidentCaseFile,
  ResidentSummary,
} from '../types';

const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  after_visit_summary: 'After-visit summary',
  discharge_summary: 'Discharge summary',
  prescription_label: 'Prescription label',
  pill_bottle_label: 'Pill bottle label',
  laboratory_result: 'Laboratory result',
  referral_follow_up: 'Referral or follow-up',
  other: 'Other care document',
};

const CATEGORY_LABELS: Record<string, string> = {
  medication: 'Medication',
  nutrition_weight: 'Nutrition & weight',
  mobility_falls: 'Mobility & falls',
  symptoms_general: 'Symptoms & general',
  tests_monitoring: 'Tests & monitoring',
  appointments_referrals: 'Appointments & referrals',
  care_instruction: 'Care instruction',
  monitoring: 'Tests & monitoring',
  appointment: 'Appointments & referrals',
  test: 'Tests & monitoring',
  referral: 'Appointments & referrals',
  other: 'Other observation',
};

function sourceLabel(entry: CaseFileEntry): string {
  if (entry.sourceStartSeconds !== null) {
    return `audio ${entry.sourceStartSeconds.toFixed(0)}–${entry.sourceEndSeconds?.toFixed(0) ?? '?'} sec`;
  }
  const references = [
    entry.sourcePage !== null ? `page ${entry.sourcePage + 1}` : null,
    ...entry.sourceBlockIds,
  ].filter(Boolean);
  return references.length > 0 ? references.join(' · ') : 'confirmed source';
}

export default function CaseHomeScreen({
  residentId,
  actorId,
  preferredLanguage,
  onBack,
  onAddDocument,
  onOpenDocument,
  onOpenBriefingPack,
  onOpenClinicalChat,
  backLabel,
}: {
  residentId: string;
  actorId: string;
  preferredLanguage: Language;
  onBack: () => void;
  onAddDocument: () => void;
  onOpenDocument: (documentId: string) => void;
  onOpenBriefingPack: (packId: string) => void;
  onOpenClinicalChat: () => void;
  backLabel?: string;
}) {
  const [resident, setResident] = useState<Resident | null>(null);
  const [documents, setDocuments] = useState<ConfirmedDocument[]>([]);
  const [caseFile, setCaseFile] = useState<ResidentCaseFile | null>(null);
  const [summary, setSummary] = useState<ResidentSummary | null>(null);
  const [briefingPacks, setBriefingPacks] = useState<BriefingPack[]>([]);
  const [disciplineFilter, setDisciplineFilter] = useState<Discipline | 'all'>('all');
  const [error, setError] = useState(false);
  const [generatingBriefing, setGeneratingBriefing] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(false);
    setResident(null);
    Promise.all([
      fetchResident(residentId, actorId),
      fetchDocuments(residentId, actorId),
      fetchCaseFile(residentId, actorId),
      fetchResidentSummary(residentId, actorId),
      fetchBriefingPacks(residentId, actorId),
    ])
      .then(
        ([
          loadedResident,
          loadedDocuments,
          loadedCaseFile,
          loadedSummary,
          loadedBriefingPacks,
        ]) => {
          setResident(loadedResident);
          setDocuments(loadedDocuments);
          setCaseFile(loadedCaseFile);
          setSummary(loadedSummary);
          setBriefingPacks(loadedBriefingPacks);
        }
      )
      .catch(() => setError(true));
  }, [actorId, residentId]);

  useFocusEffect(load);
  const disciplineFilters: Array<{ value: Discipline | 'all'; label: string }> = [
    { value: 'all', label: uiText(preferredLanguage, 'All Disciplines', '全部专业') },
    ...(
      [
        'registered_nurse',
        'general_practice',
        'dietetics',
        'physiotherapy',
        'pharmacy',
        'coordinator',
      ] as Discipline[]
    ).map((discipline) => ({
      value: discipline,
      label: disciplineCaseFileLabel(preferredLanguage, discipline),
    })),
  ];
  const visibleEntries =
    caseFile?.entries.filter(
      (entry) =>
        entry.sourceType === 'capture' &&
        (disciplineFilter === 'all' || entry.discipline === disciplineFilter)
    ) ?? [];

  const createBriefing = async () => {
    setGeneratingBriefing(true);
    setBriefingError(null);
    try {
      if (summary?.reconciliationStatus !== 'complete') {
        await runReconciliation(residentId, actorId);
        const [loadedSummary, loadedResident] = await Promise.all([
          fetchResidentSummary(residentId, actorId),
          fetchResident(residentId, actorId),
        ]);
        setSummary(loadedSummary);
        setResident(loadedResident);
      }
      const briefingPack = await generateBriefingPack(residentId, actorId);
      setBriefingPacks((current) => [
        briefingPack,
        ...current.filter((item) => item.id !== briefingPack.id),
      ]);
      onOpenBriefingPack(briefingPack.id);
    } catch (requestError) {
      setBriefingError(
        apiErrorMessage(
          requestError,
          uiText(
            preferredLanguage,
            'The pre-conference briefing pack could not be generated.',
            '无法生成会议前简报。'
          )
        )
      );
    } finally {
      setGeneratingBriefing(false);
    }
  };

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <Text style={styles.backText}>
              {backLabel ?? uiText(preferredLanguage, '← Back to residents', '← 返回住民列表')}
            </Text>
          </Pressable>

          {resident === null && !error ? (
            <View accessibilityLiveRegion="polite" style={styles.stateBox}>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.stateText}>
                {uiText(preferredLanguage, 'Opening resident record…', '正在打开住民记录…')}
              </Text>
            </View>
          ) : error ? (
            <View accessibilityLiveRegion="polite" style={styles.errorBox}>
              <Text style={styles.errorTitle}>
                {uiText(preferredLanguage, 'This resident record could not be opened', '无法打开该住民记录')}
              </Text>
              <Text style={styles.errorText}>
                {uiText(preferredLanguage, 'Check that the local server is running, then try again.', '请检查本地服务器是否正在运行，然后重试。')}
              </Text>
              <Pressable accessibilityRole="button" onPress={load} style={styles.retryButton}>
                <Text style={styles.retryText}>{uiText(preferredLanguage, 'Try again', '重试')}</Text>
              </Pressable>
            </View>
          ) : resident ? (
            <>
              <Text style={styles.eyebrow}>{resident.roomLabel}</Text>
              <Text accessibilityRole="header" style={typography.title}>
                {resident.displayName}
              </Text>
              <Text style={styles.description}>
                {residentDescription(preferredLanguage, resident.description)}
              </Text>

              <View style={styles.statusRow}>
                <View style={styles.statusCard}>
                  <Text style={styles.statusValue}>{resident.documentCount}</Text>
                  <Text style={styles.statusLabel}>
                    {uiText(preferredLanguage, 'Confirmed captures', '已确认记录')}
                  </Text>
                </View>
                <View style={styles.statusCard}>
                  <Text style={styles.statusValue}>{resident.medicationCount}</Text>
                  <Text style={styles.statusLabel}>
                    {uiText(preferredLanguage, 'Medicines as documented', '已记录药品')}
                  </Text>
                </View>
                <View style={styles.statusCard}>
                  <Text style={styles.statusValue}>{resident.openFlagCount}</Text>
                  <Text style={styles.statusLabel}>
                    {uiText(preferredLanguage, 'Open signals', '待确认信号')}
                  </Text>
                </View>
              </View>

              <View style={styles.callout}>
                <Text style={styles.calloutLabel}>
                  {uiText(preferredLanguage, 'EXPLANATION LANGUAGE', '解释语言')}
                </Text>
                <Text style={styles.calloutValue} testID="resident-language-value">
                  {languageLabel(preferredLanguage)}
                </Text>
              </View>

              <View style={styles.agentCard}>
                <View style={styles.sectionCopy}>
                  <Text style={styles.agentEyebrow}>
                    {uiText(preferredLanguage, 'MISTRAL-POWERED RECORD AGENT', 'MISTRAL 记录助手')}
                  </Text>
                  <Text accessibilityRole="header" style={typography.subtitle}>
                    {uiText(preferredLanguage, 'Ask about this resident’s record', '询问此住民的记录')}
                  </Text>
                  <Text style={styles.sectionDescription}>
                    {uiText(
                      preferredLanguage,
                      'Get a role-specific answer grounded in retrieved medicines, results, observations, notes, care plans, appointments, and source documents.',
                      '获取基于药物、检查结果、观察、记录、照护计划、预约和来源文件的角色专属回答。'
                    )}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={onOpenClinicalChat}
                  style={styles.addButton}
                  testID="open-clinical-agent"
                >
                  <Text style={styles.addButtonText}>
                    {uiText(preferredLanguage, 'Ask the record agent', '询问记录助手')}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.section}>
                <Text style={typography.subtitle}>
                  {uiText(preferredLanguage, 'Resident Case File', '住民照护档案')}
                </Text>
                <ScrollView
                  accessibilityLabel={uiText(preferredLanguage, 'Filter case file by discipline', '按专业筛选照护档案')}
                  accessibilityRole="radiogroup"
                  contentContainerStyle={styles.filterRow}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                >
                  {disciplineFilters.map((filter) => {
                    const selected = disciplineFilter === filter.value;
                    return (
                      <Pressable
                        aria-checked={selected}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        key={filter.value}
                        onPress={() => setDisciplineFilter(filter.value)}
                        style={[styles.filterButton, selected && styles.filterButtonSelected]}
                        testID={`case-file-filter-${filter.value}`}
                      >
                        <Text
                          style={[
                            styles.filterButtonText,
                            selected && styles.filterButtonTextSelected,
                          ]}
                        >
                          {filter.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {visibleEntries.length === 0 ? (
                  <View accessibilityLiveRegion="polite" style={styles.emptyState}>
                    <Text style={styles.emptyTitle}>
                      {caseFile?.entries.length
                        ? uiText(
                            preferredLanguage,
                            `No confirmed ${disciplineCaseFileLabel(preferredLanguage, disciplineFilter === 'all' ? null : disciplineFilter)} entries`,
                            `暂无已确认的${disciplineCaseFileLabel(preferredLanguage, disciplineFilter === 'all' ? null : disciplineFilter)}记录`
                          )
                        : uiText(preferredLanguage, 'No confirmed case-file entries yet', '暂无已确认的照护档案记录')}
                    </Text>
                    <Text style={styles.emptyText}>
                      {uiText(preferredLanguage, 'Confirm a capture before it can appear in this timeline.', '记录须经确认后才会出现在此时间线中。')}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.caseFileList} testID="case-file-timeline">
                    {visibleEntries.map((entry) => (
                      <Pressable
                        accessibilityLabel={`Open source for ${entry.originalWording}`}
                        accessibilityRole="button"
                        key={entry.id}
                        onPress={() => onOpenDocument(entry.captureId)}
                        style={({ pressed }) => [
                          styles.caseFileCard,
                          pressed && styles.documentCardPressed,
                        ]}
                        testID={`case-file-entry-${entry.id}`}
                      >
                        <View style={styles.caseFileHeading}>
                          <Text style={styles.categoryLabel}>
                            {CATEGORY_LABELS[entry.category] ?? entry.category.replaceAll('_', ' ')}
                          </Text>
                          <Text style={styles.disciplineTag}>
                            {disciplineCaseFileLabel(preferredLanguage, entry.discipline)}
                          </Text>
                        </View>
                        <Text selectable style={styles.caseFileWording}>
                          {entry.originalWording}
                        </Text>
                        {entry.valueAsWritten ? (
                          <Text selectable style={styles.exactValue}>
                            {[entry.valueAsWritten, entry.unitAsWritten].filter(Boolean).join(' ')}
                            {entry.observedDateAsWritten
                              ? ` · ${entry.observedDateAsWritten}`
                              : ''}
                          </Text>
                        ) : entry.observedDateAsWritten ? (
                          <Text selectable style={styles.exactValue}>
                            {entry.observedDateAsWritten}
                          </Text>
                        ) : null}
                        <Text style={styles.caseFileMeta}>
                          {entry.authorDisplayName} ·{' '}
                          {formatAppDateTime(entry.confirmedAt, preferredLanguage)}
                        </Text>
                        <Text style={styles.sourceReference}>
                          {preferredLanguage === 'zh-CN'
                            ? `${entry.confidence.toUpperCase()} 置信度 · ${sourceLabel(entry)} · 打开来源 →`
                            : `${entry.confidence.toUpperCase()} CONFIDENCE · ${sourceLabel(entry)} · Open source →`}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>

              <View style={styles.section}>
                <View style={styles.sectionHeading}>
                  <View style={styles.sectionCopy}>
                    <Text style={typography.subtitle}>
                      {uiText(preferredLanguage, 'Captured Updates and Source Documents', '已记录的更新与来源文件')}
                    </Text>
                    <Text style={styles.sectionDescription}>
                      {uiText(preferredLanguage, 'Every photo, voice memo, note, and document is reviewed before it joins this resident record.', '每张照片、语音备忘、笔记和文件都要经过审核，才会加入住民记录。')}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={onAddDocument}
                    style={styles.addButton}
                  >
                    <Text style={styles.addButtonText}>
                      {uiText(preferredLanguage, 'Capture observation', '记录观察')}
                    </Text>
                  </Pressable>
                </View>
                {documents.length === 0 ? (
                  <View style={styles.emptyState}>
                    <Text style={styles.emptyTitle}>
                      {uiText(preferredLanguage, 'No confirmed captures yet', '暂无已确认的记录')}
                    </Text>
                    <Text style={styles.emptyText}>
                      {uiText(preferredLanguage, 'Capture an observation, review its wording, then confirm it.', '记录一项观察，审核文字后再确认。')}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.documentList}>
                    {documents.map((document) => (
                      <Pressable
                        accessibilityLabel={`Open ${document.originalFilename}, ${DOCUMENT_TYPE_LABELS[document.documentType]}`}
                        accessibilityRole="button"
                        key={document.id}
                        onPress={() => onOpenDocument(document.id)}
                        style={({ pressed }) => [
                          styles.documentCard,
                          pressed && styles.documentCardPressed,
                        ]}
                        testID={`document-card-${document.id}`}
                      >
                        <View style={styles.documentHeading}>
                          <View style={styles.documentTitleGroup}>
                            <Text style={styles.documentType}>
                              {document.captureKind === 'voice'
                                ? uiText(preferredLanguage, 'Voice memo', '语音备忘')
                                : document.captureKind === 'photo'
                                  ? uiText(preferredLanguage, 'Photo', '照片')
                                  : document.captureKind === 'typed'
                                    ? uiText(preferredLanguage, 'Typed observation', '文字观察')
                                    : DOCUMENT_TYPE_LABELS[document.documentType]}
                            </Text>
                            <Text style={styles.documentName}>{document.originalFilename}</Text>
                          </View>
                          <Text style={styles.confirmedTag}>
                            {uiText(preferredLanguage, 'CONFIRMED', '已确认')}
                          </Text>
                        </View>
                        {document.captureKind !== 'voice' ? (
                          <Text style={styles.documentMeta}>
                            {document.providerAsWritten || uiText(preferredLanguage, 'Provider not recorded', '未记录提供者')}
                            {document.discipline
                              ? ` · ${disciplineCaseFileLabel(preferredLanguage, document.discipline)}`
                              : ''}
                            {document.documentDateAsWritten
                              ? ` · ${document.documentDateAsWritten}`
                              : ''}
                          </Text>
                        ) : null}
                        <Text style={styles.documentClaims}>
                          {preferredLanguage === 'zh-CN'
                            ? `${document.claims.medications.length} 种药品 · ${document.claims.instructions.length} 项指示 · ${document.claims.labResults.length} 项化验结果 · ${document.observations.length} 项观察`
                            : `${document.claims.medications.length} medicines · ${document.claims.instructions.length} instructions · ${document.claims.labResults.length} lab results · ${document.observations.length} observations`}
                        </Text>
                        <Text style={styles.openDocument}>
                          {uiText(preferredLanguage, 'Open source and explanation →', '打开来源与解释 →')}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>

              <View style={styles.section}>
                <View style={styles.sectionHeading}>
                  <View style={styles.sectionCopy}>
                    <Text accessibilityRole="header" style={typography.subtitle}>
                      {uiText(preferredLanguage, 'Pre-Conference Briefing Pack', '会议前简报')}
                    </Text>
                    <Text style={styles.sectionDescription}>
                      {uiText(preferredLanguage, 'Create a fixed, source-backed snapshot for the coordinator. Later captures do not silently change an existing pack.', '为协调员创建有来源依据的固定快照。之后新增的记录不会自动改变已保存的简报。')}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    disabled={documents.length === 0 || generatingBriefing}
                    onPress={createBriefing}
                    style={[
                      styles.addButton,
                      (documents.length === 0 || generatingBriefing) && styles.disabledButton,
                    ]}
                    testID="generate-briefing-pack"
                  >
                    {generatingBriefing ? (
                      <ActivityIndicator color={colors.primaryText} />
                    ) : (
                      <Text style={styles.addButtonText}>
                        {uiText(preferredLanguage, 'Generate briefing pack', '生成简报')}
                      </Text>
                    )}
                  </Pressable>
                </View>
                {briefingError ? (
                  <View accessibilityLiveRegion="polite" style={styles.reconciliationError}>
                    <Text style={styles.errorText}>{briefingError}</Text>
                  </View>
                ) : null}
                {briefingPacks.length === 0 ? (
                  <View style={styles.noSignals}>
                    <Text style={styles.emptyTitle}>
                      {uiText(preferredLanguage, 'No saved briefing pack yet', '暂无已保存的简报')}
                    </Text>
                    <Text style={styles.emptyText}>
                      {uiText(preferredLanguage, 'Generate one from the current confirmed records.', '使用当前已确认的记录生成简报。')}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.itemList}>
                    {briefingPacks.map((pack, index) => (
                      <Pressable
                        accessibilityRole="button"
                        key={pack.id}
                        onPress={() => onOpenBriefingPack(pack.id)}
                        style={styles.briefingCard}
                        testID={`briefing-pack-${pack.id}`}
                      >
                        <Text style={styles.categoryLabel}>
                          {index === 0
                            ? uiText(preferredLanguage, 'LATEST SAVED PACK', '最新保存的简报')
                            : uiText(preferredLanguage, 'SAVED PACK', '已保存的简报')}
                        </Text>
                        <Text style={styles.briefingTitle}>
                          {formatAppDateTime(pack.createdAt, preferredLanguage)}
                        </Text>
                        <Text style={styles.documentClaims}>
                          {preferredLanguage === 'zh-CN'
                            ? `${pack.snapshot.inputDocumentIds.length} 个已确认来源 · ${pack.snapshot.openSignals.length} 项待确认信号`
                            : `${pack.snapshot.inputDocumentIds.length} confirmed sources · ${pack.snapshot.openSignals.length} open signals`}
                        </Text>
                        <Text style={styles.openDocument}>
                          {uiText(preferredLanguage, 'Open saved snapshot →', '打开已保存的快照 →')}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            </>
          ) : null}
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
    paddingVertical: spacing.lg,
  },
  content: {
    ...contentWidth,
  },
  backButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.lg,
    borderRadius: 10,
  },
  backText: {
    color: colors.primary,
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
  },
  eyebrow: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: spacing.xs,
  },
  description: {
    ...typography.body,
    color: colors.muted,
    maxWidth: 720,
    marginTop: spacing.sm,
  },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.xl,
  },
  statusCard: {
    flexGrow: 1,
    minWidth: 190,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: spacing.md,
  },
  statusValue: {
    color: colors.primary,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
  },
  statusLabel: {
    ...typography.caption,
    fontWeight: '700',
    marginTop: spacing.xs,
  },
  callout: {
    backgroundColor: colors.softBlue,
    borderRadius: 16,
    padding: spacing.md,
    marginTop: spacing.xl,
  },
  calloutLabel: {
    color: colors.blueText,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  calloutValue: {
    color: colors.blueText,
    fontSize: 20,
    lineHeight: 27,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  calloutText: {
    ...typography.body,
    color: colors.blueText,
    marginTop: spacing.xs,
  },
  section: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  sectionHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  sectionCopy: {
    flex: 1,
    minWidth: 240,
  },
  sectionDescription: {
    ...typography.body,
    color: colors.muted,
    marginTop: spacing.xs,
  },
  filterRow: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  filterButton: {
    ...touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 999,
    backgroundColor: colors.surface,
  },
  filterButtonSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterButtonText: {
    color: colors.primary,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
  },
  filterButtonTextSelected: {
    color: colors.primaryText,
  },
  caseFileList: {
    gap: spacing.md,
  },
  caseFileCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: spacing.md,
  },
  caseFileHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  categoryLabel: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  disciplineTag: {
    color: colors.blueText,
    backgroundColor: colors.softBlue,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
  },
  caseFileWording: {
    ...typography.body,
    fontWeight: '700',
    marginTop: spacing.sm,
  },
  exactValue: {
    ...typography.body,
    color: colors.primary,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  caseFileMeta: {
    ...typography.caption,
    marginTop: spacing.sm,
  },
  sourceReference: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '700',
    marginTop: spacing.xs,
  },
  addButton: {
    ...touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  agentCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.softBlue,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  agentEyebrow: {
    color: colors.blueText,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginBottom: spacing.xs,
  },
  addButtonText: {
    color: colors.primaryText,
    fontSize: 17,
    fontWeight: '800',
  },
  disabledButton: {
    opacity: 0.5,
  },
  reconciliationStatus: {
    color: colors.primary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginTop: spacing.md,
  },
  reconciliationError: {
    backgroundColor: colors.warningBackground,
    borderRadius: 12,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  noSignals: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 14,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  signalList: {
    gap: spacing.lg,
    marginTop: spacing.lg,
  },
  signalCard: {
    borderWidth: 2,
    borderColor: colors.warningBorder,
    backgroundColor: colors.warningBackground,
    borderRadius: 16,
    padding: spacing.lg,
  },
  signalHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  signalTitleGroup: {
    flex: 1,
    minWidth: 220,
  },
  signalPriority: {
    color: colors.warningText,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  signalTitle: {
    ...typography.subtitle,
    color: colors.warningText,
    marginTop: spacing.xs,
  },
  confirmTag: {
    color: colors.warningText,
    backgroundColor: colors.surface,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '800',
  },
  signalExplanation: {
    ...typography.body,
    color: colors.warningText,
    marginTop: spacing.md,
  },
  questionBox: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  questionLabel: {
    color: colors.primary,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  questionText: {
    ...typography.body,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  evidenceLabel: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginTop: spacing.md,
  },
  evidenceList: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  evidenceCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: spacing.md,
  },
  evidenceDiscipline: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
  },
  evidenceWording: {
    ...typography.body,
    fontWeight: '700',
    marginTop: spacing.xs,
  },
  ruleLink: {
    ...touchTarget,
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  ruleLinkText: {
    color: colors.primary,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '800',
  },
  flagActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  outlineAction: {
    ...touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  outlineActionText: {
    color: colors.primary,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
  },
  textAction: {
    ...touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  textActionText: {
    color: colors.primary,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  reviewMeaning: {
    ...typography.caption,
    marginTop: spacing.sm,
  },
  checklist: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: spacing.lg,
  },
  checklistItem: {
    backgroundColor: colors.background,
    borderRadius: 12,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  checklistText: {
    ...typography.body,
    fontWeight: '700',
  },
  itemList: {
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  briefingCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: spacing.md,
  },
  briefingTitle: {
    ...typography.subtitle,
    marginTop: spacing.xs,
  },
  emptyState: {
    backgroundColor: colors.background,
    borderRadius: 14,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  emptyTitle: {
    ...typography.subtitle,
  },
  emptyText: {
    ...typography.body,
    color: colors.muted,
    marginTop: spacing.xs,
  },
  documentList: { gap: spacing.md, marginTop: spacing.lg },
  documentCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: spacing.md,
  },
  documentCardPressed: { borderColor: colors.primary, backgroundColor: colors.surfaceMuted },
  documentHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  documentTitleGroup: { flex: 1, minWidth: 220 },
  documentType: {
    color: colors.primary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  documentName: { ...typography.subtitle, marginTop: spacing.xs },
  confirmedTag: {
    color: colors.primary,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '800',
  },
  documentMeta: { ...typography.body, color: colors.muted, marginTop: spacing.sm },
  documentClaims: { ...typography.caption, fontWeight: '700', marginTop: spacing.sm },
  openDocument: {
    color: colors.primary,
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '800',
    marginTop: spacing.md,
  },
  stateBox: {
    minHeight: 320,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  stateText: {
    ...typography.body,
    color: colors.muted,
  },
  errorBox: {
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
});
