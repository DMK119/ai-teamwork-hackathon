import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  apiErrorMessage,
  confirmConferenceOutcomes,
  fetchConference,
  processConferenceNotes,
  sourceUrl,
  updateActionItemStatus,
} from '../api/client';
import { VoiceRecorderInput } from '../components/DeviceCaptureControls';
import SafetyBanner from '../components/SafetyBanner';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type {
  ActionItemStatus,
  Conference,
  ConferenceActionProposal,
  ConferenceDecisionProposal,
  ConferenceNoteKind,
  Discipline,
} from '../types';

const DISCIPLINES: Array<{ value: Discipline | ''; label: string }> = [
  { value: '', label: 'Not recorded' },
  { value: 'registered_nurse', label: 'Registered nursing' },
  { value: 'general_practice', label: 'General practice' },
  { value: 'dietetics', label: 'Dietetics' },
  { value: 'physiotherapy', label: 'Physiotherapy' },
  { value: 'pharmacy', label: 'Pharmacy' },
  { value: 'coordinator', label: 'Coordinator' },
];

const ACTION_STATES: Array<{ value: ActionItemStatus; label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'acknowledged', label: 'Acknowledged' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

const nativeControlStyle: React.CSSProperties = {
  width: '100%',
  minHeight: 52,
  border: `2px solid ${colors.border}`,
  borderRadius: 10,
  background: colors.surface,
  color: colors.text,
  fontSize: 18,
  padding: '10px 12px',
};

function nullable(value: string): string | null {
  return value.trim() || null;
}

function statusLabel(status: Conference['status']): string {
  if (status === 'draft') return 'NOTES NOT YET PROCESSED';
  if (status === 'processed') return 'HUMAN CONFIRMATION REQUIRED';
  return 'CONFIRMED CONFERENCE OUTCOMES';
}

export default function ConferenceScreen({
  conferenceId,
  actorId,
  actorDiscipline,
  canCoordinate,
  onBack,
}: {
  conferenceId: string;
  actorId: string;
  actorDiscipline: Discipline | null;
  canCoordinate: boolean;
  onBack: () => void;
}) {
  const [conference, setConference] = useState<Conference | null>(null);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [noteKind, setNoteKind] = useState<ConferenceNoteKind>('typed');
  const [typedNotes, setTypedNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [mediaDurationSeconds, setMediaDurationSeconds] = useState<number | null>(null);
  const [correctedNotes, setCorrectedNotes] = useState('');
  const [decisions, setDecisions] = useState<ConferenceDecisionProposal[]>([]);
  const [actionItems, setActionItems] = useState<ConferenceActionProposal[]>([]);
  const [working, setWorking] = useState(false);
  const [updatingActionId, setUpdatingActionId] = useState<string | null>(null);

  const applyConference = (loaded: Conference) => {
    setConference(loaded);
    if (loaded.status === 'processed') {
      setCorrectedNotes(loaded.correctedNotes ?? loaded.rawNotes);
      setDecisions(loaded.proposedDecisions);
      setActionItems(loaded.proposedActionItems);
    }
  };

  useEffect(() => {
    fetchConference(conferenceId, actorId)
      .then(applyConference)
      .catch((error) =>
        setLoadingError(apiErrorMessage(error, 'This care conference could not be opened.'))
      );
  }, [actorId, conferenceId]);

  const unresolved = useMemo(() => {
    if (!conference) return [];
    return conference.uncertainSpans.filter(
      (span) =>
        !span.resolved &&
        (correctedNotes === span.textAsRead ||
          correctedNotes.includes('?') ||
          !correctedNotes.trim())
    );
  }, [conference, correctedNotes]);

  const processNotes = async () => {
    if (noteKind === 'typed' && !typedNotes.trim()) {
      setActionError('Type the conference notes before processing them.');
      return;
    }
    if (noteKind === 'voice' && !file) {
      setActionError('Choose a short conference voice memo first.');
      return;
    }
    setWorking(true);
    setActionError(null);
    try {
      const processed = await processConferenceNotes({
        conferenceId,
        actorId,
        noteKind,
        typedNotes: noteKind === 'typed' ? typedNotes.trim() : null,
        mediaDurationSeconds: noteKind === 'voice' ? mediaDurationSeconds : null,
        file: noteKind === 'voice' ? file : null,
      });
      applyConference(processed);
    } catch (error) {
      setActionError(
        apiErrorMessage(error, 'The conference notes could not be processed safely.')
      );
    } finally {
      setWorking(false);
    }
  };

  const confirmOutcomes = async () => {
    if (
      !conference ||
      unresolved.length > 0 ||
      decisions.length + actionItems.length === 0
    ) {
      return;
    }
    setWorking(true);
    setActionError(null);
    try {
      const confirmed = await confirmConferenceOutcomes({
        conferenceId,
        actorId,
        correctedNotes,
        decisions,
        actionItems,
        resolvedUncertainties: conference.uncertainSpans.map((span) => ({
          fieldPath: span.fieldPath,
          correctedValue: correctedNotes,
        })),
      });
      applyConference(confirmed);
    } catch (error) {
      setActionError(
        apiErrorMessage(
          error,
          'Nothing was confirmed. Check that every outcome matches the notes.'
        )
      );
    } finally {
      setWorking(false);
    }
  };

  const changeActionStatus = async (
    actionItemId: string,
    status: ActionItemStatus
  ) => {
    if (!conference) return;
    setUpdatingActionId(actionItemId);
    setActionError(null);
    try {
      const updated = await updateActionItemStatus(actionItemId, actorId, status);
      setConference({
        ...conference,
        actionItems: conference.actionItems.map((action) =>
          action.id === updated.id ? updated : action
        ),
      });
    } catch (error) {
      setActionError(apiErrorMessage(error, 'The action status could not be changed.'));
    } finally {
      setUpdatingActionId(null);
    }
  };

  if (!conference) {
    return (
      <View style={styles.page}>
        <SafetyBanner />
        <View accessibilityLiveRegion="polite" style={styles.loading}>
          {loadingError ? (
            <>
              <Text style={styles.errorTitle}>Conference unavailable</Text>
              <Text style={styles.errorText}>{loadingError}</Text>
              <Pressable accessibilityRole="button" onPress={onBack} style={styles.outlineButton}>
                <Text style={styles.outlineButtonText}>Back to resident</Text>
              </Pressable>
            </>
          ) : (
            <>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.helperText}>Opening the conference workspace…</Text>
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.page}>
      <SafetyBanner />
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <Text style={styles.backText}>← Back</Text>
          </Pressable>
          <Text style={styles.eyebrow}>CARE CONFERENCE</Text>
          <Text accessibilityRole="header" style={typography.title}>
            Record decisions and actions
          </Text>
          <Text style={styles.intro}>
            AI can transcribe and structure the discussion, but nothing enters the resident’s
            record until the coordinator checks and confirms the exact wording.
          </Text>
          <Text style={styles.status} testID="conference-status">
            {statusLabel(conference.status)}
          </Text>
          {conference.briefingPackId ? (
            <Text style={styles.helperText}>
              Started from briefing pack {conference.briefingPackId.slice(0, 8)}
            </Text>
          ) : null}
          {!canCoordinate && conference.status !== 'confirmed' ? (
            <View style={styles.notice}>
              <Text style={styles.noticeText}>
                This workspace is read-only. Only the selected coordinator can process and
                confirm conference outcomes.
              </Text>
            </View>
          ) : null}
          {actionError ? (
            <View accessibilityLiveRegion="polite" style={styles.errorBox}>
              <Text style={styles.errorText}>{actionError}</Text>
            </View>
          ) : null}

          {conference.status === 'draft' ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={typography.subtitle}>
                1. Capture the discussion
              </Text>
              <View style={styles.modeRow}>
                {([
                  ['typed', 'Type conference notes'],
                  ['voice', 'Add a voice memo'],
                ] as const).map(([value, label]) => (
                  <Pressable
                    accessibilityRole="radio"
                    aria-checked={noteKind === value}
                    disabled={!canCoordinate}
                    key={value}
                    onPress={() => {
                      setNoteKind(value);
                      setFile(null);
                      setMediaDurationSeconds(null);
                    }}
                    style={[
                      styles.modeButton,
                      noteKind === value && styles.modeButtonSelected,
                    ]}
                    testID={`conference-note-kind-${value}`}
                  >
                    <Text style={styles.modeText}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              {noteKind === 'typed' ? (
                <>
                  <Text style={styles.label}>Conference notes</Text>
                  <TextInput
                    accessibilityLabel="Conference notes"
                    editable={canCoordinate}
                    multiline
                    onChangeText={setTypedNotes}
                    placeholder={
                      'Decision: Exact decision wording.\nAction: Exact action wording. | Responsible discipline: dietetics | Responsible person: Name | Due: 4 August 2026 | Due ISO: 2026-08-04\nSource: Discussion item'
                    }
                    placeholderTextColor={colors.muted}
                    style={styles.notesInput}
                    testID="conference-typed-notes"
                    value={typedNotes}
                  />
                  <Text style={styles.helperText}>
                    Fixture demo format uses Decision:, Action:, and Source: lines. Live mode
                    uses the configured Mistral text model.
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.label}>Voice memo · up to 60 seconds</Text>
                  <VoiceRecorderInput
                    disabled={!canCoordinate}
                    durationSeconds={mediaDurationSeconds}
                    file={file}
                    fileInputLabel="Choose conference voice memo"
                    fileInputTestId="conference-voice-file"
                    onChange={(nextFile, duration) => {
                      setFile(nextFile);
                      setMediaDurationSeconds(duration);
                    }}
                    testIdPrefix="conference-"
                  />
                </>
              )}
              <Pressable
                accessibilityRole="button"
                disabled={
                  !canCoordinate ||
                  working ||
                  (noteKind === 'voice' && !file)
                }
                onPress={processNotes}
                style={[
                  styles.primaryButton,
                  (!canCoordinate ||
                    working ||
                    (noteKind === 'voice' && !file)) &&
                    styles.disabledButton,
                ]}
                testID="process-conference-notes"
              >
                {working ? (
                  <ActivityIndicator color={colors.primaryText} />
                ) : (
                  <Text style={styles.primaryButtonText}>Process notes for review</Text>
                )}
              </Pressable>
            </View>
          ) : null}

          {conference.status === 'processed' ? (
            <>
              <View style={styles.section}>
                <Text accessibilityRole="header" style={typography.subtitle}>
                  2. Check the source wording
                </Text>
                {conference.uncertainSpans.length > 0 ? (
                  <View accessibilityLiveRegion="polite" style={styles.uncertaintyBox}>
                    <Text style={styles.uncertaintyTitle}>
                      Correct {conference.uncertainSpans.length} unclear transcript field
                    </Text>
                    {conference.uncertainSpans.map((span) => (
                      <Text key={span.fieldPath} style={styles.uncertaintyText}>
                        Read as “{span.textAsRead}”. {span.reason}
                      </Text>
                    ))}
                    <Text style={styles.uncertaintyText} testID="conference-uncertainty-status">
                      {unresolved.length
                        ? 'Confirmation stays locked until the source wording is corrected.'
                        : 'Unclear wording corrected. Continue checking every outcome.'}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.helperText}>
                    No low-confidence segment was detected. Check the source anyway.
                  </Text>
                )}
                {conference.sourceFileUrl ? (
                  React.createElement('audio', {
                    'aria-label': 'Conference voice memo',
                    controls: true,
                    src: sourceUrl(conference.sourceFileUrl),
                    style: { width: '100%', marginTop: 12 },
                  })
                ) : null}
                <Text style={styles.label}>Corrected conference notes</Text>
                <TextInput
                  accessibilityLabel="Corrected conference notes"
                  editable={canCoordinate}
                  multiline
                  onChangeText={setCorrectedNotes}
                  style={[
                    styles.notesInput,
                    unresolved.length > 0 && styles.inputUncertain,
                  ]}
                  testID="conference-corrected-notes"
                  value={correctedNotes}
                />
                {conference.transcriptSegments.length > 0 ? (
                  <Text style={styles.helperText}>
                    Voxtral transcript · {conference.transcriptSegments.length} timestamped
                    segment
                  </Text>
                ) : null}
              </View>

              <View style={styles.section}>
                <Text accessibilityRole="header" style={typography.subtitle}>
                  3. Review proposed decisions
                </Text>
                {decisions.length === 0 ? (
                  <Text style={styles.helperText}>No explicit decision was extracted.</Text>
                ) : (
                  decisions.map((decision, index) => (
                    <View key={decision.id} style={styles.proposalCard}>
                      <Text style={styles.cardLabel}>DECISION {index + 1}</Text>
                      <Text style={styles.label}>Exact decision wording</Text>
                      <TextInput
                        accessibilityLabel={`Decision ${index + 1} wording`}
                        editable={canCoordinate}
                        multiline
                        onChangeText={(value) =>
                          setDecisions((current) =>
                            current.map((item) =>
                              item.id === decision.id
                                ? { ...item, decisionAsWritten: value }
                                : item
                            )
                          )
                        }
                        style={styles.fieldInput}
                        testID={`conference-decision-${index}`}
                        value={decision.decisionAsWritten}
                      />
                      <Text style={styles.label}>Source discussion item</Text>
                      <TextInput
                        accessibilityLabel={`Decision ${index + 1} source discussion item`}
                        editable={canCoordinate}
                        onChangeText={(value) =>
                          setDecisions((current) =>
                            current.map((item) =>
                              item.id === decision.id
                                ? {
                                    ...item,
                                    sourceDiscussionItemLabelAsWritten: nullable(value),
                                  }
                                : item
                            )
                          )
                        }
                        style={styles.fieldInput}
                        value={decision.sourceDiscussionItemLabelAsWritten ?? ''}
                      />
                      {canCoordinate ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            setDecisions((current) =>
                              current.filter((item) => item.id !== decision.id)
                            )
                          }
                          style={styles.removeButton}
                        >
                          <Text style={styles.removeText}>Exclude this proposal</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ))
                )}
              </View>

              <View style={styles.section}>
                <Text accessibilityRole="header" style={typography.subtitle}>
                  4. Review proposed action items
                </Text>
                {actionItems.length === 0 ? (
                  <Text style={styles.helperText}>No explicit action item was extracted.</Text>
                ) : (
                  actionItems.map((action, index) => (
                    <View key={action.id} style={styles.proposalCard}>
                      <Text style={styles.cardLabel}>ACTION {index + 1}</Text>
                      <Text style={styles.label}>Exact action wording</Text>
                      <TextInput
                        accessibilityLabel={`Action ${index + 1} wording`}
                        editable={canCoordinate}
                        multiline
                        onChangeText={(value) =>
                          setActionItems((current) =>
                            current.map((item) =>
                              item.id === action.id
                                ? { ...item, actionAsWritten: value }
                                : item
                            )
                          )
                        }
                        style={styles.fieldInput}
                        testID={`conference-action-${index}`}
                        value={action.actionAsWritten}
                      />
                      <Text style={styles.label}>Responsible discipline</Text>
                      <select
                        aria-label={`Action ${index + 1} responsible discipline`}
                        disabled={!canCoordinate}
                        onChange={(event) =>
                          setActionItems((current) =>
                            current.map((item) =>
                              item.id === action.id
                                ? {
                                    ...item,
                                    responsibleDiscipline:
                                      (event.currentTarget.value as Discipline) || null,
                                  }
                                : item
                            )
                          )
                        }
                        style={nativeControlStyle}
                        value={action.responsibleDiscipline ?? ''}
                      >
                        {DISCIPLINES.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <Text style={styles.label}>Responsible person as discussed</Text>
                      <TextInput
                        accessibilityLabel={`Action ${index + 1} responsible person`}
                        editable={canCoordinate}
                        onChangeText={(value) =>
                          setActionItems((current) =>
                            current.map((item) =>
                              item.id === action.id
                                ? {
                                    ...item,
                                    responsiblePersonAsWritten: nullable(value),
                                  }
                                : item
                            )
                          )
                        }
                        style={styles.fieldInput}
                        value={action.responsiblePersonAsWritten ?? ''}
                      />
                      <Text style={styles.label}>Due date exactly as discussed</Text>
                      <TextInput
                        accessibilityLabel={`Action ${index + 1} due date as discussed`}
                        editable={canCoordinate}
                        onChangeText={(value) =>
                          setActionItems((current) =>
                            current.map((item) =>
                              item.id === action.id
                                ? { ...item, dueDateAsWritten: nullable(value) }
                                : item
                            )
                          )
                        }
                        style={styles.fieldInput}
                        value={action.dueDateAsWritten ?? ''}
                      />
                      <Text style={styles.label}>Normalized date · YYYY-MM-DD</Text>
                      <TextInput
                        accessibilityLabel={`Action ${index + 1} normalized due date`}
                        editable={canCoordinate}
                        onChangeText={(value) =>
                          setActionItems((current) =>
                            current.map((item) =>
                              item.id === action.id
                                ? { ...item, dueDateIso: nullable(value) }
                                : item
                            )
                          )
                        }
                        style={styles.fieldInput}
                        value={action.dueDateIso ?? ''}
                      />
                      <Text style={styles.label}>Source discussion item</Text>
                      <TextInput
                        accessibilityLabel={`Action ${index + 1} source discussion item`}
                        editable={canCoordinate}
                        onChangeText={(value) =>
                          setActionItems((current) =>
                            current.map((item) =>
                              item.id === action.id
                                ? {
                                    ...item,
                                    sourceDiscussionItemLabelAsWritten: nullable(value),
                                  }
                                : item
                            )
                          )
                        }
                        style={styles.fieldInput}
                        value={action.sourceDiscussionItemLabelAsWritten ?? ''}
                      />
                      {canCoordinate ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            setActionItems((current) =>
                              current.filter((item) => item.id !== action.id)
                            )
                          }
                          style={styles.removeButton}
                        >
                          <Text style={styles.removeText}>Exclude this proposal</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ))
                )}
              </View>

              <View style={styles.confirmBox}>
                <Text style={styles.confirmTitle}>Coordinator confirmation</Text>
                <Text style={styles.confirmText}>
                  Confirming adds only the reviewed decisions and actions above to the resident
                  record. It does not verify a diagnosis or recommend treatment.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={
                    !canCoordinate ||
                    working ||
                    unresolved.length > 0 ||
                    decisions.length + actionItems.length === 0
                  }
                  onPress={confirmOutcomes}
                  style={[
                    styles.primaryButton,
                    (!canCoordinate ||
                      working ||
                      unresolved.length > 0 ||
                      decisions.length + actionItems.length === 0) &&
                      styles.disabledButton,
                  ]}
                  testID="confirm-conference-outcomes"
                >
                  {working ? (
                    <ActivityIndicator color={colors.primaryText} />
                  ) : (
                    <Text style={styles.primaryButtonText}>
                      Confirm decisions and actions
                    </Text>
                  )}
                </Pressable>
              </View>
            </>
          ) : null}

          {conference.status === 'confirmed' ? (
            <>
              <View style={styles.section}>
                <Text accessibilityRole="header" style={typography.subtitle}>
                  Confirmed decisions
                </Text>
                {conference.decisions.length === 0 ? (
                  <Text style={styles.helperText}>No decision was confirmed.</Text>
                ) : (
                  conference.decisions.map((decision) => (
                    <View key={decision.id} style={styles.confirmedCard}>
                      <Text selectable style={styles.confirmedText}>
                        {decision.decisionAsWritten}
                      </Text>
                      {decision.sourceDiscussionItemLabelAsWritten ? (
                        <Text style={styles.helperText}>
                          Discussed from: {decision.sourceDiscussionItemLabelAsWritten}
                        </Text>
                      ) : null}
                    </View>
                  ))
                )}
              </View>
              <View style={styles.section}>
                <Text accessibilityRole="header" style={typography.subtitle}>
                  Confirmed action items
                </Text>
                {conference.actionItems.length === 0 ? (
                  <Text style={styles.helperText}>No action item was confirmed.</Text>
                ) : (
                  conference.actionItems.map((action) => (
                    <View
                      key={action.id}
                      style={styles.confirmedCard}
                      testID={`conference-confirmed-action-${action.id}`}
                    >
                      <Text style={styles.cardLabel}>{action.status.toUpperCase()}</Text>
                      <Text selectable style={styles.confirmedText}>
                        {action.actionAsWritten}
                      </Text>
                      <Text style={styles.helperText}>
                        Owner:{' '}
                        {action.responsiblePersonAsWritten ??
                          action.responsibleDiscipline?.replaceAll('_', ' ') ??
                          'Not recorded'}
                        {action.dueDateAsWritten
                          ? ` · Due ${action.dueDateAsWritten}`
                          : ''}
                      </Text>
                      {canCoordinate ||
                      actorDiscipline === action.responsibleDiscipline ? (
                        <View style={styles.statusButtons}>
                          {ACTION_STATES.map((state) => (
                            <Pressable
                              accessibilityRole="button"
                              disabled={
                                updatingActionId === action.id ||
                                action.status === state.value
                              }
                              key={state.value}
                              onPress={() =>
                                changeActionStatus(action.id, state.value)
                              }
                              style={[
                                styles.statusButton,
                                action.status === state.value &&
                                  styles.statusButtonSelected,
                              ]}
                              testID={`action-status-${state.value}`}
                            >
                              <Text style={styles.statusButtonText}>{state.label}</Text>
                            </Pressable>
                          ))}
                        </View>
                      ) : (
                        <Text style={styles.helperText}>
                          Only the responsible discipline or coordinator can update
                          this action.
                        </Text>
                      )}
                      <Text style={styles.historyTitle}>AUDIT HISTORY</Text>
                      {action.history.map((event) => (
                        <Text key={event.id} style={styles.historyText}>
                          {event.fromStatus ? `${event.fromStatus} → ` : ''}
                          {event.toStatus} · {event.actorDisplayName} ·{' '}
                          {new Intl.DateTimeFormat('en-AU', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }).format(new Date(event.createdAt))}
                        </Text>
                      ))}
                    </View>
                  ))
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
  page: { flex: 1, backgroundColor: colors.background },
  scrollBody: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg },
  content: { ...contentWidth, maxWidth: 980 },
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
  intro: { ...typography.body, color: colors.muted, marginTop: spacing.sm, maxWidth: 780 },
  status: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '900',
    marginTop: spacing.lg,
  },
  section: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  modeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  modeButton: {
    ...touchTarget,
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
  },
  modeButtonSelected: { borderColor: colors.primary, backgroundColor: colors.surfaceMuted },
  modeText: { ...typography.body, fontWeight: '800' },
  label: { ...typography.body, fontWeight: '800', marginTop: spacing.md, marginBottom: spacing.xs },
  notesInput: {
    minHeight: 180,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 12,
    padding: spacing.md,
    backgroundColor: colors.background,
    color: colors.text,
    ...typography.body,
    textAlignVertical: 'top',
  },
  fieldInput: {
    minHeight: 52,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 10,
    padding: spacing.sm,
    backgroundColor: colors.surface,
    color: colors.text,
    ...typography.body,
    textAlignVertical: 'top',
  },
  inputUncertain: { borderColor: colors.warningBorder, backgroundColor: colors.warningBackground },
  helperText: { ...typography.body, color: colors.muted, marginTop: spacing.xs },
  primaryButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: spacing.lg,
    marginTop: spacing.lg,
  },
  primaryButtonText: { color: colors.primaryText, fontSize: 17, fontWeight: '900' },
  disabledButton: { opacity: 0.45 },
  notice: {
    backgroundColor: colors.warningBackground,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: 12,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  noticeText: { ...typography.body, color: colors.warningText, fontWeight: '700' },
  errorBox: {
    backgroundColor: colors.warningBackground,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: 12,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  errorTitle: { ...typography.subtitle, color: colors.warningText },
  errorText: { ...typography.body, color: colors.warningText },
  uncertaintyBox: {
    backgroundColor: colors.warningBackground,
    borderWidth: 2,
    borderColor: colors.warningBorder,
    borderRadius: 12,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  uncertaintyTitle: { ...typography.subtitle, color: colors.warningText },
  uncertaintyText: { ...typography.body, color: colors.warningText, marginTop: spacing.xs },
  proposalCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  cardLabel: {
    color: colors.primary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '900',
    letterSpacing: 0.7,
  },
  removeButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  removeText: { color: colors.warningText, fontSize: 16, fontWeight: '800' },
  confirmBox: {
    backgroundColor: colors.surfaceMuted,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 18,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  confirmTitle: { ...typography.subtitle, color: colors.primary },
  confirmText: { ...typography.body, marginTop: spacing.xs },
  confirmedCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  confirmedText: { ...typography.body, fontWeight: '800' },
  statusButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.md },
  statusButton: {
    ...touchTarget,
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: spacing.sm,
  },
  statusButtonSelected: { borderColor: colors.primary, backgroundColor: colors.surfaceMuted },
  statusButtonText: { color: colors.primary, fontSize: 15, fontWeight: '800' },
  historyTitle: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.7,
    marginTop: spacing.md,
  },
  historyText: { ...typography.caption, marginTop: spacing.xs },
  outlineButton: {
    ...touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 12,
  },
  outlineButtonText: { color: colors.primary, fontSize: 17, fontWeight: '800' },
});
