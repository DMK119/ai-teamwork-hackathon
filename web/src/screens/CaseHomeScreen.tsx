import React, { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  Linking,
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
  fetchConferences,
  fetchDocuments,
  fetchResident,
  fetchResidentSummary,
  generateBriefingPack,
  runReconciliation,
  startConference,
  updateReconciliationFlag,
} from '../api/client';
import SafetyBanner from '../components/SafetyBanner';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type {
  BriefingPack,
  CaseFileEntry,
  Conference,
  ConfirmedDocument,
  Discipline,
  DocumentType,
  Language,
  Resident,
  ResidentCaseFile,
  ResidentSummary,
} from '../types';

function languageLabel(language: Language): string {
  return language === 'zh-CN' ? '简体中文' : 'English';
}

const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  after_visit_summary: 'After-visit summary',
  discharge_summary: 'Discharge summary',
  prescription_label: 'Prescription label',
  pill_bottle_label: 'Pill bottle label',
  laboratory_result: 'Laboratory result',
  referral_follow_up: 'Referral or follow-up',
  other: 'Other care document',
};

const DISCIPLINE_FILTERS: Array<{ value: Discipline | 'all'; label: string }> = [
  { value: 'all', label: 'All disciplines' },
  { value: 'registered_nurse', label: 'RN' },
  { value: 'general_practice', label: 'GP' },
  { value: 'dietetics', label: 'Dietitian' },
  { value: 'physiotherapy', label: 'Physio' },
  { value: 'pharmacy', label: 'Pharmacy' },
  { value: 'coordinator', label: 'Coordinator' },
];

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
  conference_decision: 'Conference decision',
  conference_action: 'Conference action',
  other: 'Other observation',
};

function disciplineLabel(discipline: Discipline | null): string {
  return (
    DISCIPLINE_FILTERS.find((item) => item.value === discipline)?.label ??
    'Patient or caregiver'
  );
}

function sourceLabel(entry: CaseFileEntry): string {
  if (entry.sourceType === 'conference') {
    return entry.actionItemStatus
      ? `conference action · ${entry.actionItemStatus}`
      : 'conference decision';
  }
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
  canCoordinate,
  preferredLanguage,
  onBack,
  onAddDocument,
  onOpenDocument,
  onOpenBriefingPack,
  onOpenConference,
}: {
  residentId: string;
  actorId: string;
  canCoordinate: boolean;
  preferredLanguage: Language;
  onBack: () => void;
  onAddDocument: () => void;
  onOpenDocument: (documentId: string) => void;
  onOpenBriefingPack: (packId: string) => void;
  onOpenConference: (conferenceId: string) => void;
}) {
  const [resident, setResident] = useState<Resident | null>(null);
  const [documents, setDocuments] = useState<ConfirmedDocument[]>([]);
  const [caseFile, setCaseFile] = useState<ResidentCaseFile | null>(null);
  const [summary, setSummary] = useState<ResidentSummary | null>(null);
  const [briefingPacks, setBriefingPacks] = useState<BriefingPack[]>([]);
  const [conferences, setConferences] = useState<Conference[]>([]);
  const [disciplineFilter, setDisciplineFilter] = useState<Discipline | 'all'>('all');
  const [error, setError] = useState(false);
  const [reconciliationError, setReconciliationError] = useState<string | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [updatingFlagId, setUpdatingFlagId] = useState<string | null>(null);
  const [generatingBriefing, setGeneratingBriefing] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);
  const [startingConference, setStartingConference] = useState(false);
  const [conferenceError, setConferenceError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(false);
    setResident(null);
    Promise.all([
      fetchResident(residentId, actorId),
      fetchDocuments(residentId, actorId),
      fetchCaseFile(residentId, actorId),
      fetchResidentSummary(residentId, actorId),
      fetchBriefingPacks(residentId, actorId),
      fetchConferences(residentId, actorId),
    ])
      .then(
        ([
          loadedResident,
          loadedDocuments,
          loadedCaseFile,
          loadedSummary,
          loadedBriefingPacks,
          loadedConferences,
        ]) => {
          setResident(loadedResident);
          setDocuments(loadedDocuments);
          setCaseFile(loadedCaseFile);
          setSummary(loadedSummary);
          setBriefingPacks(loadedBriefingPacks);
          setConferences(loadedConferences);
        }
      )
      .catch(() => setError(true));
  }, [actorId, residentId]);

  useFocusEffect(load);
  const visibleEntries =
    caseFile?.entries.filter(
      (entry) => disciplineFilter === 'all' || entry.discipline === disciplineFilter
    ) ?? [];

  const compareRecords = async () => {
    setReconciling(true);
    setReconciliationError(null);
    try {
      await runReconciliation(residentId, actorId);
      const [loadedSummary, loadedResident] = await Promise.all([
        fetchResidentSummary(residentId, actorId),
        fetchResident(residentId, actorId),
      ]);
      setSummary(loadedSummary);
      setResident(loadedResident);
    } catch (requestError) {
      setReconciliationError(
        apiErrorMessage(
          requestError,
          'The confirmed records could not be compared safely. Try again.'
        )
      );
    } finally {
      setReconciling(false);
    }
  };

  const changeFlagStatus = async (
    flagId: string,
    status: 'open' | 'reviewed' | 'dismissed'
  ) => {
    setUpdatingFlagId(flagId);
    setReconciliationError(null);
    try {
      await updateReconciliationFlag(flagId, status, actorId);
      const [loadedSummary, loadedResident] = await Promise.all([
        fetchResidentSummary(residentId, actorId),
        fetchResident(residentId, actorId),
      ]);
      setSummary(loadedSummary);
      setResident(loadedResident);
    } catch (requestError) {
      setReconciliationError(
        apiErrorMessage(requestError, 'The signal status could not be updated.')
      );
    } finally {
      setUpdatingFlagId(null);
    }
  };

  const createBriefing = async () => {
    setGeneratingBriefing(true);
    setBriefingError(null);
    try {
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
          'The care-conference briefing pack could not be generated.'
        )
      );
    } finally {
      setGeneratingBriefing(false);
    }
  };

  const createConference = async () => {
    setStartingConference(true);
    setConferenceError(null);
    try {
      const conference = await startConference(residentId, actorId);
      setConferences((current) => [
        conference,
        ...current.filter((item) => item.id !== conference.id),
      ]);
      onOpenConference(conference.id);
    } catch (requestError) {
      setConferenceError(
        apiErrorMessage(
          requestError,
          'The care-conference workspace could not be started.'
        )
      );
    } finally {
      setStartingConference(false);
    }
  };

  return (
    <View style={styles.page}>
      <SafetyBanner />
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <Text style={styles.backText}>← Back to residents</Text>
          </Pressable>

          {resident === null && !error ? (
            <View accessibilityLiveRegion="polite" style={styles.stateBox}>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.stateText}>Opening resident record…</Text>
            </View>
          ) : error ? (
            <View accessibilityLiveRegion="polite" style={styles.errorBox}>
              <Text style={styles.errorTitle}>This resident record could not be opened</Text>
              <Text style={styles.errorText}>Check that the local server is running, then try again.</Text>
              <Pressable accessibilityRole="button" onPress={load} style={styles.retryButton}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : resident ? (
            <>
              <Text style={styles.eyebrow}>{resident.roomLabel}</Text>
              <Text accessibilityRole="header" style={typography.title}>
                {resident.displayName}
              </Text>
              <Text style={styles.description}>{resident.description}</Text>
              <Text style={styles.description}>
                Next care conference:{' '}
                {resident.nextConferenceAt
                  ? new Intl.DateTimeFormat('en-AU', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }).format(new Date(resident.nextConferenceAt))
                  : 'Not scheduled'}
              </Text>

              <View style={styles.statusRow}>
                <View style={styles.statusCard}>
                  <Text style={styles.statusValue}>{resident.documentCount}</Text>
                  <Text style={styles.statusLabel}>Confirmed captures</Text>
                </View>
                <View style={styles.statusCard}>
                  <Text style={styles.statusValue}>{resident.medicationCount}</Text>
                  <Text style={styles.statusLabel}>Medicines as documented</Text>
                </View>
                <View style={styles.statusCard}>
                  <Text style={styles.statusValue}>{resident.openFlagCount}</Text>
                  <Text style={styles.statusLabel}>Open signals</Text>
                </View>
              </View>

              <View style={styles.callout}>
                <Text style={styles.calloutLabel}>EXPLANATION LANGUAGE</Text>
                <Text style={styles.calloutValue} testID="resident-language-value">
                  {languageLabel(preferredLanguage)}
                </Text>
                <Text style={styles.calloutText}>
                  Medicine names, doses, dates, and measured values will remain exactly as confirmed in the source.
                </Text>
              </View>

              <View style={styles.section}>
                <Text style={typography.subtitle}>Resident case file</Text>
                <Text style={styles.sectionDescription}>
                  A discipline-organised timeline built only from reviewed, confirmed captures. Open
                  any entry to check its exact source.
                </Text>
                <ScrollView
                  accessibilityLabel="Filter case file by discipline"
                  accessibilityRole="radiogroup"
                  contentContainerStyle={styles.filterRow}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                >
                  {DISCIPLINE_FILTERS.map((filter) => {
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
                        ? `No confirmed ${disciplineLabel(disciplineFilter === 'all' ? null : disciplineFilter)} entries`
                        : 'No confirmed case-file entries yet'}
                    </Text>
                    <Text style={styles.emptyText}>
                      Confirm a capture before it can appear in this timeline.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.caseFileList} testID="case-file-timeline">
                    {visibleEntries.map((entry) => (
                      <Pressable
                        accessibilityLabel={`Open source for ${entry.originalWording}`}
                        accessibilityRole="button"
                        key={entry.id}
                        onPress={() =>
                          entry.sourceType === 'conference'
                            ? onOpenConference(entry.conferenceId!)
                            : onOpenDocument(entry.captureId)
                        }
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
                            {disciplineLabel(entry.discipline)}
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
                          {new Intl.DateTimeFormat('en-AU', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }).format(new Date(entry.confirmedAt))}
                        </Text>
                        <Text style={styles.sourceReference}>
                          {entry.sourceType === 'conference'
                            ? `CONFIRMED · ${sourceLabel(entry)} · Open conference →`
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
                    <Text accessibilityRole="header" style={typography.subtitle}>
                      Conference outcomes
                    </Text>
                    <Text style={styles.sectionDescription}>
                      The coordinator reviews AI proposals before decisions and actions enter
                      this resident record.
                    </Text>
                  </View>
                  {canCoordinate ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={startingConference}
                      onPress={createConference}
                      style={[
                        styles.addButton,
                        startingConference && styles.disabledButton,
                      ]}
                      testID="start-conference-from-resident"
                    >
                      {startingConference ? (
                        <ActivityIndicator color={colors.primaryText} />
                      ) : (
                        <Text style={styles.addButtonText}>Start conference</Text>
                      )}
                    </Pressable>
                  ) : null}
                </View>
                {conferenceError ? (
                  <View accessibilityLiveRegion="polite" style={styles.reconciliationError}>
                    <Text style={styles.errorText}>{conferenceError}</Text>
                  </View>
                ) : null}
                {conferences.length === 0 ? (
                  <View style={styles.noSignals}>
                    <Text style={styles.emptyTitle}>No conference recorded yet</Text>
                    <Text style={styles.emptyText}>
                      A coordinator can start from this profile or from a saved briefing pack.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.itemList}>
                    {conferences.map((conference) => (
                      <Pressable
                        accessibilityRole="button"
                        key={conference.id}
                        onPress={() => onOpenConference(conference.id)}
                        style={styles.briefingCard}
                        testID={`conference-card-${conference.id}`}
                      >
                        <Text style={styles.categoryLabel}>
                          {conference.status.toUpperCase()}
                        </Text>
                        <Text style={styles.briefingTitle}>
                          {new Intl.DateTimeFormat('en-AU', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }).format(new Date(conference.startedAt))}
                        </Text>
                        <Text style={styles.documentClaims}>
                          {conference.decisions.length} confirmed decisions ·{' '}
                          {conference.actionItems.length} confirmed actions
                        </Text>
                        <Text style={styles.openDocument}>Open conference workspace →</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>

              <View style={styles.section}>
                <View style={styles.sectionHeading}>
                  <View style={styles.sectionCopy}>
                    <Text style={typography.subtitle}>Captured updates and source documents</Text>
                    <Text style={styles.sectionDescription}>
                      Every photo, voice memo, note, and document is reviewed before it joins this resident record.
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={onAddDocument}
                    style={styles.addButton}
                  >
                    <Text style={styles.addButtonText}>Capture observation</Text>
                  </Pressable>
                </View>
                {documents.length === 0 ? (
                  <View style={styles.emptyState}>
                    <Text style={styles.emptyTitle}>No confirmed captures yet</Text>
                    <Text style={styles.emptyText}>
                      Capture a synthetic observation, review its wording, then confirm it.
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
                                ? 'Voice memo'
                                : document.captureKind === 'photo'
                                  ? 'Photo'
                                  : document.captureKind === 'typed'
                                    ? 'Typed observation'
                                    : DOCUMENT_TYPE_LABELS[document.documentType]}
                            </Text>
                            <Text style={styles.documentName}>{document.originalFilename}</Text>
                          </View>
                          <Text style={styles.confirmedTag}>CONFIRMED</Text>
                        </View>
                        <Text style={styles.documentMeta}>
                          {document.providerAsWritten || 'Provider not recorded'}
                          {document.discipline
                            ? ` · ${document.discipline.replaceAll('_', ' ')}`
                            : ''}
                          {document.documentDateAsWritten
                            ? ` · ${document.documentDateAsWritten}`
                            : ''}
                        </Text>
                        <Text style={styles.documentClaims}>
                          {document.claims.medications.length} medicines ·{' '}
                          {document.claims.instructions.length} instructions ·{' '}
                          {document.claims.labResults.length} lab results ·{' '}
                          {document.observations.length} observations
                        </Text>
                        <Text style={styles.openDocument}>Open source and explanation →</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>

              <View style={styles.section}>
                <View style={styles.sectionHeading}>
                  <View style={styles.sectionCopy}>
                    <Text style={typography.subtitle}>Cross-discipline signals</Text>
                    <Text style={styles.sectionDescription}>
                      Deterministic rules compare confirmed records. No discipline is treated as the
                      winner, and every signal remains a question for the care team.
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    disabled={documents.length === 0 || reconciling}
                    onPress={compareRecords}
                    style={[
                      styles.addButton,
                      (documents.length === 0 || reconciling) && styles.disabledButton,
                    ]}
                    testID="run-reconciliation"
                  >
                    {reconciling ? (
                      <ActivityIndicator color={colors.primaryText} />
                    ) : (
                      <Text style={styles.addButtonText}>
                        {summary?.reconciliationStatus === 'not_run'
                          ? 'Compare confirmed records'
                          : 'Compare again'}
                      </Text>
                    )}
                  </Pressable>
                </View>

                <Text style={styles.reconciliationStatus} testID="reconciliation-status">
                  {summary?.reconciliationStatus === 'complete'
                    ? `COMPARED · ${summary.evaluationDate}`
                    : summary?.reconciliationStatus === 'stale'
                      ? 'OUT OF DATE · NEW CAPTURES ADDED'
                      : documents.length === 0
                        ? 'WAITING FOR CONFIRMED CAPTURES'
                        : 'NOT YET COMPARED'}
                </Text>

                {reconciliationError ? (
                  <View accessibilityLiveRegion="polite" style={styles.reconciliationError}>
                    <Text style={styles.errorText}>{reconciliationError}</Text>
                  </View>
                ) : null}

                {summary?.reconciliationStatus === 'complete' &&
                summary.flags.length === 0 ? (
                  <View style={styles.noSignals}>
                    <Text style={styles.emptyTitle}>No rule-based signal found</Text>
                    <Text style={styles.emptyText}>
                      This does not verify that the record is complete. The care team still reviews
                      the source material.
                    </Text>
                  </View>
                ) : null}

                {summary?.flags.length ? (
                  <View style={styles.signalList} testID="reconciliation-signals">
                    {summary.flags.map((flag) => (
                      <View key={flag.id} style={styles.signalCard} testID={`signal-${flag.type}`}>
                        <View style={styles.signalHeading}>
                          <View style={styles.signalTitleGroup}>
                            <Text style={styles.signalPriority}>
                              {flag.reviewPriority.toUpperCase()} PRIORITY ·{' '}
                              {flag.status.toUpperCase()}
                            </Text>
                            <Text style={styles.signalTitle}>{flag.headline}</Text>
                          </View>
                          <Text style={styles.confirmTag}>CONFIRM WITH CARE TEAM</Text>
                        </View>
                        <Text style={styles.signalExplanation}>{flag.explanation}</Text>
                        <View style={styles.questionBox}>
                          <Text style={styles.questionLabel}>ASK THE CARE TEAM</Text>
                          <Text style={styles.questionText}>{flag.questionToAsk}</Text>
                        </View>
                        <Text style={styles.evidenceLabel}>CONFIRMED SOURCE WORDING</Text>
                        <View style={styles.evidenceList}>
                          {flag.evidence.map((evidence) => (
                            <Pressable
                              accessibilityLabel={`Open source: ${evidence.originalWording}`}
                              accessibilityRole="button"
                              key={`${evidence.documentId}-${evidence.claimId}`}
                              onPress={() => onOpenDocument(evidence.documentId)}
                              style={({ pressed }) => [
                                styles.evidenceCard,
                                pressed && styles.documentCardPressed,
                              ]}
                            >
                              <Text style={styles.evidenceDiscipline}>
                                {disciplineLabel(evidence.discipline)}
                              </Text>
                              <Text selectable style={styles.evidenceWording}>
                                “{evidence.originalWording}”
                              </Text>
                              <Text style={styles.sourceReference}>
                                Claim {evidence.claimId}
                                {evidence.sourcePage !== null
                                  ? ` · page ${evidence.sourcePage + 1}`
                                  : ''}
                                {evidence.sourceBlockIds.length
                                  ? ` · ${evidence.sourceBlockIds.join(', ')}`
                                  : ''}{' '}
                                · Open source →
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                        {flag.interactionRule ? (
                          <Pressable
                            accessibilityRole="link"
                            onPress={() => Linking.openURL(flag.interactionRule!.sourceUrl)}
                            style={styles.ruleLink}
                          >
                            <Text style={styles.ruleLinkText}>
                              Rule source: {flag.interactionRule.sourceTitle} ·{' '}
                              {flag.interactionRule.sourceVersion} ↗
                            </Text>
                          </Pressable>
                        ) : null}
                        <View style={styles.flagActions}>
                          <Pressable
                            accessibilityRole="button"
                            disabled={updatingFlagId === flag.id}
                            onPress={() =>
                              changeFlagStatus(
                                flag.id,
                                flag.status === 'reviewed' ? 'open' : 'reviewed'
                              )
                            }
                            style={styles.outlineAction}
                          >
                            <Text style={styles.outlineActionText}>
                              {flag.status === 'reviewed' ? 'Mark open' : 'Mark reviewed'}
                            </Text>
                          </Pressable>
                          {flag.status !== 'dismissed' ? (
                            <Pressable
                              accessibilityRole="button"
                              disabled={updatingFlagId === flag.id}
                              onPress={() => changeFlagStatus(flag.id, 'dismissed')}
                              style={styles.textAction}
                            >
                              <Text style={styles.textActionText}>Dismiss from open signals</Text>
                            </Pressable>
                          ) : (
                            <Pressable
                              accessibilityRole="button"
                              disabled={updatingFlagId === flag.id}
                              onPress={() => changeFlagStatus(flag.id, 'open')}
                              style={styles.textAction}
                            >
                              <Text style={styles.textActionText}>Reopen signal</Text>
                            </Pressable>
                          )}
                        </View>
                        <Text style={styles.reviewMeaning}>
                          Reviewed means discussed, not medically verified.
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {summary?.checklistItems.length ? (
                  <View style={styles.checklist}>
                    <Text style={styles.evidenceLabel}>UNCONFLICTED RECORDED ACTIONS</Text>
                    {summary.checklistItems.map((item) => (
                      <Pressable
                        accessibilityRole="button"
                        key={item.id}
                        onPress={() => onOpenDocument(item.documentId)}
                        style={styles.checklistItem}
                      >
                        <Text style={styles.checklistText}>{item.text}</Text>
                        <Text style={styles.sourceReference}>Open confirmed source →</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>

              <View style={styles.section}>
                <View style={styles.sectionHeading}>
                  <View style={styles.sectionCopy}>
                    <Text accessibilityRole="header" style={typography.subtitle}>
                      Care-conference briefing pack
                    </Text>
                    <Text style={styles.sectionDescription}>
                      Save a fixed, source-backed snapshot for the coordinator. Later captures do
                      not silently change an existing pack.
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    disabled={
                      summary?.reconciliationStatus !== 'complete' || generatingBriefing
                    }
                    onPress={createBriefing}
                    style={[
                      styles.addButton,
                      (summary?.reconciliationStatus !== 'complete' ||
                        generatingBriefing) &&
                        styles.disabledButton,
                    ]}
                    testID="generate-briefing-pack"
                  >
                    {generatingBriefing ? (
                      <ActivityIndicator color={colors.primaryText} />
                    ) : (
                      <Text style={styles.addButtonText}>Generate briefing pack</Text>
                    )}
                  </Pressable>
                </View>
                {summary?.reconciliationStatus !== 'complete' ? (
                  <Text style={styles.reviewMeaning}>
                    Compare the current confirmed records before generating a pack.
                  </Text>
                ) : null}
                {briefingError ? (
                  <View accessibilityLiveRegion="polite" style={styles.reconciliationError}>
                    <Text style={styles.errorText}>{briefingError}</Text>
                  </View>
                ) : null}
                {briefingPacks.length === 0 ? (
                  <View style={styles.noSignals}>
                    <Text style={styles.emptyTitle}>No saved briefing pack yet</Text>
                    <Text style={styles.emptyText}>
                      Generate one when the confirmed record comparison is current.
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
                          {index === 0 ? 'LATEST SAVED PACK' : 'SAVED PACK'}
                        </Text>
                        <Text style={styles.briefingTitle}>
                          {new Intl.DateTimeFormat('en-AU', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }).format(new Date(pack.createdAt))}
                        </Text>
                        <Text style={styles.documentClaims}>
                          {pack.snapshot.inputDocumentIds.length} confirmed sources ·{' '}
                          {pack.snapshot.openSignals.length} open signals
                        </Text>
                        <Text style={styles.openDocument}>Open saved snapshot →</Text>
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
