import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  apiErrorMessage,
  confirmDraft,
  deleteDraft,
  fetchDraft,
  sourceUrl,
} from '../api/client';
import { uiText } from '../i18n';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type {
  ClaimSet,
  DocumentDraft,
  DocumentMetadata,
  MedicationClaim,
  ObservationClaim,
  Language,
} from '../types';

function editable(value: string | null): string {
  return value ?? '';
}

function nullable(value: string): string | null {
  return value.trim() || null;
}

function valueAtPath(root: Record<string, unknown>, fieldPath: string): unknown {
  const segments = fieldPath.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let value: unknown = root;
  for (const segment of segments) {
    if (value === null || typeof value !== 'object') return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

export default function DocumentReviewScreen({
  draftId,
  actorId,
  preferredLanguage,
  onCancel,
  onFinished,
}: {
  draftId: string;
  actorId: string;
  preferredLanguage: Language;
  onCancel: () => void;
  onFinished: () => void;
}) {
  const [draft, setDraft] = useState<DocumentDraft | null>(null);
  const [metadata, setMetadata] = useState<DocumentMetadata | null>(null);
  const [claims, setClaims] = useState<ClaimSet | null>(null);
  const [rawText, setRawText] = useState('');
  const [observations, setObservations] = useState<ObservationClaim[]>([]);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetchDraft(draftId, actorId)
      .then((loadedDraft) => {
        setDraft(loadedDraft);
        setMetadata({
          documentType: loadedDraft.documentType,
          providerAsWritten: loadedDraft.providerAsWritten,
          specialtyAsWritten: loadedDraft.specialtyAsWritten,
          documentDateAsWritten: loadedDraft.documentDateAsWritten,
        });
        setClaims(loadedDraft.proposedClaims);
        setRawText(loadedDraft.rawText);
        setObservations(loadedDraft.proposedObservations);
      })
      .catch((error) =>
        setLoadingError(apiErrorMessage(error, 'This draft could not be opened.'))
      );
  }, [actorId, draftId]);

  const unresolved = useMemo(() => {
    if (!draft || !claims) return [];
    return draft.uncertainSpans.filter((span) => {
      const currentValue =
        span.fieldPath === 'rawText'
          ? rawText
          : valueAtPath({ ...claims, observations }, span.fieldPath);
      return (
        typeof currentValue !== 'string' ||
        currentValue === span.textAsRead ||
        currentValue.includes('?') ||
        currentValue.trim() === ''
      );
    });
  }, [claims, draft, observations, rawText]);

  const updateMedication = (index: number, changes: Partial<MedicationClaim>) => {
    setClaims((current) =>
      current
        ? {
            ...current,
            medications: current.medications.map((claim, claimIndex) =>
              claimIndex === index ? { ...claim, ...changes } : claim
            ),
          }
        : current
    );
  };

  const discard = async () => {
    setSubmitting(true);
    setActionError(null);
    try {
      await deleteDraft(draftId, actorId);
      onCancel();
    } catch (error) {
      setActionError(apiErrorMessage(error, 'The draft could not be discarded.'));
      setSubmitting(false);
    }
  };

  const confirm = async () => {
    if (!draft || !metadata || !claims || unresolved.length > 0) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await confirmDraft({
        draftId,
        actorId,
        correctedRawText: rawText,
        metadata,
        claims,
        observations,
        resolvedUncertainties: draft.uncertainSpans.map((span) => ({
          fieldPath: span.fieldPath,
          correctedValue:
            span.fieldPath === 'rawText'
              ? rawText
              : String(valueAtPath({ ...claims, observations }, span.fieldPath)),
        })),
      });
      onFinished();
    } catch (error) {
      setActionError(apiErrorMessage(error, 'Nothing was confirmed. Review the fields and try again.'));
      setSubmitting(false);
    }
  };

  if (!draft || !metadata || !claims) {
    return (
      <View style={styles.page}>
        <View accessibilityLiveRegion="polite" style={styles.loading}>
          {loadingError ? (
            <>
              <Text style={styles.errorTitle}>
                {uiText(preferredLanguage, 'Draft unavailable', '无法打开草稿')}
              </Text>
              <Text style={styles.errorText}>{loadingError}</Text>
              <Pressable accessibilityRole="button" onPress={onCancel} style={styles.secondaryButton}>
                <Text style={styles.secondaryText}>
                  {uiText(preferredLanguage, 'Back to resident', '返回住民记录')}
                </Text>
              </Pressable>
            </>
          ) : (
            <>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.loadingText}>
                {uiText(preferredLanguage, 'Preparing the review…', '正在准备审核…')}
              </Text>
            </>
          )}
        </View>
      </View>
    );
  }

  const isImage = draft.mimeType.startsWith('image/');
  const isAudio = draft.mimeType.startsWith('audio/');
  const isTyped = draft.captureKind === 'typed';
  const source = sourceUrl(draft.sourceFileUrl);

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={onCancel} style={styles.backButton}>
            <Text style={styles.backText}>
              {uiText(preferredLanguage, '← Back to resident', '← 返回住民记录')}
            </Text>
          </Pressable>

          <Text style={styles.eyebrow}>
            {uiText(preferredLanguage, 'HUMAN CONFIRMATION REQUIRED', '需要人工确认')}
          </Text>
          <Text accessibilityRole="header" style={typography.title}>
            {uiText(preferredLanguage, 'Check this capture before confirming', '确认前请检查此记录')}
          </Text>
          <Text style={styles.intro}>
            {uiText(preferredLanguage, 'Edit anything that does not match the source. The extracted wording is not part of the resident record until you confirm it.', '请修改任何与来源不符的内容。在您确认前，提取的文字不会加入住民记录。')}
          </Text>

          {draft.uncertainSpans.length > 0 ? (
            <View accessibilityLiveRegion="polite" style={styles.uncertaintyBox}>
              <Text style={styles.uncertaintyTitle}>
                {uiText(preferredLanguage, `Check ${draft.uncertainSpans.length} unclear field`, `请检查 ${draft.uncertainSpans.length} 个不清晰字段`)}
              </Text>
              {draft.uncertainSpans.map((span) => (
                <Text key={span.fieldPath} style={styles.uncertaintyText}>
                  {uiText(preferredLanguage, 'Read as', '识别为')}“{span.textAsRead}”。{span.reason}
                </Text>
              ))}
              <Text style={styles.uncertaintyStatus} testID="uncertainty-status">
                {unresolved.length > 0
                  ? uiText(preferredLanguage, 'Confirmation stays locked until this is corrected.', '在更正此字段前无法确认。')
                  : uiText(preferredLanguage, 'Unclear field corrected. You can now confirm.', '不清晰字段已更正，现在可以确认。')}
              </Text>
            </View>
          ) : (
            <View style={styles.readyBox}>
              <Text style={styles.readyText}>
                {uiText(preferredLanguage, 'No low-confidence fields were found. Check every field anyway.', '未发现低置信度字段。仍请检查每个字段。')}
              </Text>
            </View>
          )}

          <View style={styles.twoColumn}>
            <View style={styles.sourceCard}>
              <Text style={styles.sectionLabel}>
                {uiText(preferredLanguage, 'SOURCE PREVIEW', '来源预览')}
              </Text>
              <Text style={styles.sourceName}>{draft.originalFilename}</Text>
              {isImage ? (
                <Image
                  accessibilityLabel={`Source preview for ${draft.originalFilename}`}
                  resizeMode="contain"
                  source={{ uri: source }}
                  style={styles.sourceImage}
                />
              ) : isAudio ? (
                React.createElement('audio', {
                  'aria-label': `Voice memo ${draft.originalFilename}`,
                  controls: true,
                  src: source,
                  style: { width: '100%' },
                })
              ) : !isTyped ? (
                <Pressable
                  accessibilityRole="link"
                  onPress={() => Linking.openURL(source)}
                  style={styles.openSourceButton}
                >
                  <Text style={styles.openSourceText}>
                    Open original {draft.mimeType.includes('pdf') ? 'PDF' : 'DOCX'} ↗
                  </Text>
                </Pressable>
              ) : null}
              <Text style={styles.rawLabel}>
                {isAudio
                  ? uiText(preferredLanguage, 'Transcript to confirm', '待确认转录文字')
                  : isTyped
                    ? uiText(preferredLanguage, 'Typed observation', '文字观察')
                    : uiText(preferredLanguage, 'Extracted wording to confirm', '待确认提取文字')}
              </Text>
              <TextInput
                accessibilityLabel="Captured wording or transcript"
                multiline
                onChangeText={setRawText}
                style={[
                  styles.rawTextInput,
                  draft.uncertainSpans.some((span) => span.fieldPath === 'rawText') &&
                  unresolved.length > 0
                    ? styles.inputUncertain
                    : null,
                ]}
                testID="capture-raw-text"
                value={rawText}
              />
              {draft.transcriptSegments.length > 0 ? (
                <Text style={styles.sourceReference}>
                  Transcript source: {draft.transcriptSegments.length} timestamped segment
                </Text>
              ) : null}
            </View>

            <View style={styles.reviewColumn}>
              <View style={styles.claimCard}>
                <Text style={styles.sectionLabel}>
                  {uiText(preferredLanguage, 'CAPTURE DETAILS', '记录详情')}
                </Text>
                <Text style={styles.label}>Provider or clinic</Text>
                <TextInput
                  accessibilityLabel="Provider or clinic"
                  onChangeText={(value) => setMetadata({ ...metadata, providerAsWritten: nullable(value) })}
                  style={styles.input}
                  value={editable(metadata.providerAsWritten)}
                />
                <Text style={styles.label}>Specialty</Text>
                <TextInput
                  accessibilityLabel="Specialty"
                  onChangeText={(value) => setMetadata({ ...metadata, specialtyAsWritten: nullable(value) })}
                  style={styles.input}
                  value={editable(metadata.specialtyAsWritten)}
                />
                <Text style={styles.label}>Document date as written</Text>
                <TextInput
                  accessibilityLabel="Document date as written"
                  onChangeText={(value) =>
                    setMetadata({ ...metadata, documentDateAsWritten: nullable(value) })
                  }
                  style={styles.input}
                  value={editable(metadata.documentDateAsWritten)}
                />
              </View>

              {claims.medications.map((claim, index) => (
                <View key={claim.id} style={styles.claimCard}>
                  <Text style={styles.sectionLabel}>MEDICINE {index + 1}</Text>
                  <Text style={styles.label}>Medicine name as written</Text>
                  <TextInput
                    accessibilityLabel="Medicine name as written"
                    onChangeText={(value) => updateMedication(index, { nameAsWritten: value })}
                    style={styles.input}
                    value={claim.nameAsWritten}
                  />
                  <Text style={styles.label}>Dose as written</Text>
                  <TextInput
                    accessibilityLabel="Dose as written"
                    onChangeText={(value) => updateMedication(index, { doseAsWritten: nullable(value) })}
                    style={[
                      styles.input,
                      draft.uncertainSpans.some(
                        (span) => span.fieldPath === `medications.${index}.doseAsWritten`
                      ) && unresolved.length > 0
                        ? styles.inputUncertain
                        : null,
                    ]}
                    testID={`medication-${index}-dose`}
                    value={editable(claim.doseAsWritten)}
                  />
                  <Text style={styles.label}>Frequency as written</Text>
                  <TextInput
                    accessibilityLabel="Frequency as written"
                    onChangeText={(value) =>
                      updateMedication(index, { frequencyAsWritten: nullable(value) })
                    }
                    style={styles.input}
                    value={editable(claim.frequencyAsWritten)}
                  />
                  <Text style={styles.label}>Timing as written</Text>
                  <TextInput
                    accessibilityLabel="Timing as written"
                    onChangeText={(value) => updateMedication(index, { timingAsWritten: nullable(value) })}
                    style={styles.input}
                    value={editable(claim.timingAsWritten)}
                  />
                  <Text style={styles.label}>Food instruction as written</Text>
                  <TextInput
                    accessibilityLabel="Food instruction as written"
                    onChangeText={(value) =>
                      updateMedication(index, { foodInstructionAsWritten: nullable(value) })
                    }
                    style={styles.input}
                    value={editable(claim.foodInstructionAsWritten)}
                  />
                  <Text style={styles.sourceReference}>
                    Source: page {(claim.sourcePage ?? 0) + 1} · {claim.sourceBlockIds.join(', ')}
                  </Text>
                </View>
              ))}

              {observations.map((observation, index) => (
                <View key={observation.id} style={styles.claimCard}>
                  <Text style={styles.sectionLabel}>OBSERVATION {index + 1}</Text>
                  <Text style={styles.categoryLabel}>
                    {observation.category.replaceAll('_', ' ')}
                  </Text>
                  <Text style={styles.label}>Wording as captured</Text>
                  <TextInput
                    accessibilityLabel={`Observation ${index + 1} wording`}
                    multiline
                    onChangeText={(value) =>
                      setObservations((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, textAsWritten: value } : item
                        )
                      )
                    }
                    style={[styles.input, styles.multilineInput]}
                    value={observation.textAsWritten}
                  />
                  <Text style={styles.label}>Value as written</Text>
                  <TextInput
                    accessibilityLabel={`Observation ${index + 1} value`}
                    onChangeText={(value) =>
                      setObservations((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, valueAsWritten: nullable(value) }
                            : item
                        )
                      )
                    }
                    style={styles.input}
                    value={editable(observation.valueAsWritten)}
                  />
                  <Text style={styles.label}>Unit as written</Text>
                  <TextInput
                    accessibilityLabel={`Observation ${index + 1} unit`}
                    onChangeText={(value) =>
                      setObservations((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, unitAsWritten: nullable(value) }
                            : item
                        )
                      )
                    }
                    style={styles.input}
                    value={editable(observation.unitAsWritten)}
                  />
                  <Text style={styles.sourceReference}>
                    Source: {observation.sourceBlockIds.join(', ')}
                  </Text>
                </View>
              ))}

              {claims.instructions.map((claim, index) => (
                <View key={claim.id} style={styles.claimCard}>
                  <Text style={styles.sectionLabel}>CARE INSTRUCTION {index + 1}</Text>
                  <Text style={styles.label}>Instruction as written</Text>
                  <TextInput
                    accessibilityLabel="Instruction as written"
                    multiline
                    onChangeText={(value) =>
                      setClaims((current) =>
                        current
                          ? {
                              ...current,
                              instructions: current.instructions.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, instructionAsWritten: value } : item
                              ),
                            }
                          : current
                      )
                    }
                    style={[styles.input, styles.multilineInput]}
                    value={claim.instructionAsWritten}
                  />
                  <Text style={styles.label}>Due date as written</Text>
                  <TextInput
                    accessibilityLabel="Instruction due date as written"
                    onChangeText={(value) =>
                      setClaims((current) =>
                        current
                          ? {
                              ...current,
                              instructions: current.instructions.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, dueDateAsWritten: nullable(value) } : item
                              ),
                            }
                          : current
                      )
                    }
                    style={styles.input}
                    value={editable(claim.dueDateAsWritten)}
                  />
                </View>
              ))}

              {claims.labResults.map((claim, index) => (
                <View key={claim.id} style={styles.claimCard}>
                  <Text style={styles.sectionLabel}>LAB RESULT {index + 1}</Text>
                  <Text style={styles.label}>Test name as written</Text>
                  <TextInput
                    accessibilityLabel="Test name as written"
                    onChangeText={(value) =>
                      setClaims((current) =>
                        current
                          ? {
                              ...current,
                              labResults: current.labResults.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, testNameAsWritten: value } : item
                              ),
                            }
                          : current
                      )
                    }
                    style={styles.input}
                    value={claim.testNameAsWritten}
                  />
                  <Text style={styles.label}>Value as written</Text>
                  <TextInput
                    accessibilityLabel="Lab value as written"
                    onChangeText={(value) =>
                      setClaims((current) =>
                        current
                          ? {
                              ...current,
                              labResults: current.labResults.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, valueAsWritten: value } : item
                              ),
                            }
                          : current
                      )
                    }
                    style={styles.input}
                    value={claim.valueAsWritten}
                  />
                  <Text style={styles.label}>Unit as written</Text>
                  <TextInput
                    accessibilityLabel="Lab unit as written"
                    onChangeText={(value) =>
                      setClaims((current) =>
                        current
                          ? {
                              ...current,
                              labResults: current.labResults.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, unitAsWritten: nullable(value) } : item
                              ),
                            }
                          : current
                      )
                    }
                    style={styles.input}
                    value={editable(claim.unitAsWritten)}
                  />
                </View>
              ))}
            </View>
          </View>

          {actionError ? (
            <View accessibilityLiveRegion="polite" style={styles.errorBox}>
              <Text style={styles.errorText}>{actionError}</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: submitting }}
              disabled={submitting}
              onPress={discard}
              style={styles.discardButton}
            >
              <Text style={styles.discardText}>
                {uiText(preferredLanguage, 'Discard draft', '丢弃草稿')}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: submitting || unresolved.length > 0 }}
              disabled={submitting || unresolved.length > 0}
              onPress={confirm}
              style={[
                styles.confirmButton,
                (submitting || unresolved.length > 0) && styles.confirmButtonDisabled,
              ]}
              testID="confirm-capture"
            >
              {submitting ? <ActivityIndicator color={colors.primaryText} /> : null}
              <Text
                style={[
                  styles.confirmText,
                  (submitting || unresolved.length > 0) && styles.confirmTextDisabled,
                ]}
              >
                {submitting
                  ? uiText(preferredLanguage, 'Confirming…', '正在确认…')
                  : uiText(preferredLanguage, 'Confirm capture', '确认记录')}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  scrollBody: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg },
  content: { ...contentWidth, maxWidth: 1180 },
  loading: {
    flex: 1,
    minHeight: 400,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  loadingText: { ...typography.body, color: colors.muted },
  backButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.lg,
  },
  backText: { color: colors.primary, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  eyebrow: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: spacing.xs,
  },
  intro: { ...typography.body, color: colors.muted, maxWidth: 800, marginTop: spacing.sm },
  uncertaintyBox: {
    backgroundColor: colors.warningBackground,
    borderWidth: 2,
    borderColor: colors.warningBorder,
    borderRadius: 16,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  uncertaintyTitle: { ...typography.subtitle, color: colors.warningText },
  uncertaintyText: { ...typography.body, color: colors.warningText, marginTop: spacing.xs },
  uncertaintyStatus: {
    ...typography.body,
    color: colors.warningText,
    fontWeight: '800',
    marginTop: spacing.sm,
  },
  readyBox: {
    backgroundColor: colors.softBlue,
    borderRadius: 14,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  readyText: { ...typography.body, color: colors.blueText, fontWeight: '700' },
  twoColumn: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: spacing.lg,
    marginTop: spacing.lg,
  },
  sourceCard: {
    flexGrow: 1,
    flexBasis: 420,
    minWidth: 280,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: spacing.lg,
  },
  reviewColumn: { flexGrow: 1, flexBasis: 500, minWidth: 280, gap: spacing.md },
  claimCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  sectionLabel: {
    color: colors.primary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: spacing.sm,
  },
  categoryLabel: {
    ...typography.caption,
    color: colors.muted,
    fontWeight: '800',
    textTransform: 'capitalize',
  },
  sourceName: { ...typography.subtitle, marginBottom: spacing.md },
  sourceImage: {
    width: '100%',
    aspectRatio: 800 / 430,
    borderRadius: 12,
    backgroundColor: colors.background,
  },
  openSourceButton: {
    ...touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
  },
  openSourceText: { color: colors.primary, fontSize: 18, fontWeight: '700' },
  rawLabel: { ...typography.body, fontWeight: '800', marginTop: spacing.lg },
  rawTextInput: {
    ...typography.body,
    color: colors.text,
    backgroundColor: colors.background,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 12,
    padding: spacing.md,
    marginTop: spacing.sm,
    minHeight: 150,
    textAlignVertical: 'top',
  },
  label: { ...typography.body, fontWeight: '700', marginTop: spacing.sm },
  input: {
    minHeight: 52,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 18,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  inputUncertain: { borderColor: colors.warningBorder, backgroundColor: colors.warningBackground },
  multilineInput: { minHeight: 92, textAlignVertical: 'top' },
  sourceReference: { ...typography.caption, marginTop: spacing.sm },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  discardButton: {
    ...touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderWidth: 2,
    borderColor: colors.warningBorder,
    borderRadius: 12,
  },
  discardText: { color: colors.warningText, fontSize: 18, fontWeight: '700' },
  confirmButton: {
    ...touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  confirmButtonDisabled: { backgroundColor: colors.border },
  confirmText: { color: colors.primaryText, fontSize: 18, fontWeight: '800' },
  confirmTextDisabled: { color: colors.muted },
  errorBox: {
    backgroundColor: colors.warningBackground,
    borderWidth: 2,
    borderColor: colors.warningBorder,
    borderRadius: 14,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  errorTitle: { ...typography.subtitle, color: colors.warningText },
  errorText: { ...typography.body, color: colors.warningText },
  secondaryButton: {
    ...touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 12,
    marginTop: spacing.md,
  },
  secondaryText: { color: colors.primary, fontSize: 18, fontWeight: '700' },
});
