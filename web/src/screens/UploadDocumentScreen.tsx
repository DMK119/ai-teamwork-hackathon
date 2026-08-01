import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { apiErrorMessage, ingestDocument } from '../api/client';
import {
  PhotoCaptureInput,
  VoiceRecorderInput,
} from '../components/DeviceCaptureControls';
import { uiText } from '../i18n';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type {
  CaptureContext,
  CaptureKind,
  DocumentMetadata,
  DocumentType,
  Language,
} from '../types';

const CAPTURE_OPTIONS: Array<{
  kind: CaptureKind;
  label: string;
  description: string;
  labelZh: string;
  descriptionZh: string;
}> = [
  { kind: 'photo', label: 'Take or add photo', description: 'Handwriting, chart, or whiteboard', labelZh: '拍摄或添加照片', descriptionZh: '手写笔记、图表或白板' },
  { kind: 'voice', label: 'Voice memo', description: 'A short update, up to 60 seconds', labelZh: '语音备忘', descriptionZh: '最长 60 秒的简短更新' },
  { kind: 'typed', label: 'Type a note', description: 'A quick observation in your own words', labelZh: '输入笔记', descriptionZh: '用自己的话快速记录观察' },
  { kind: 'document', label: 'Add a file', description: 'PDF or DOCX care document', labelZh: '添加文件', descriptionZh: 'PDF 或 DOCX 照护文件' },
];

const PHOTO_CONTEXTS: Array<{ value: CaptureContext; label: string; labelZh: string }> = [
  { value: 'handwritten_note', label: 'Handwritten note', labelZh: '手写笔记' },
  { value: 'medication_chart', label: 'Medication chart', labelZh: '用药图表' },
  { value: 'whiteboard', label: 'Whiteboard', labelZh: '白板' },
];

const DOCUMENT_TYPES: Array<{ value: DocumentType; label: string }> = [
  { value: 'after_visit_summary', label: 'After-visit summary' },
  { value: 'discharge_summary', label: 'Discharge summary' },
  { value: 'prescription_label', label: 'Prescription label' },
  { value: 'laboratory_result', label: 'Laboratory result' },
  { value: 'referral_follow_up', label: 'Referral or follow-up' },
  { value: 'other', label: 'Other care record' },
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

function defaultContext(kind: CaptureKind): CaptureContext {
  if (kind === 'photo') return 'handwritten_note';
  if (kind === 'voice') return 'voice_memo';
  if (kind === 'typed') return 'typed_observation';
  return 'care_document';
}

export default function UploadDocumentScreen({
  residentId,
  actorId,
  preferredLanguage,
  onCancel,
  onDraftReady,
}: {
  residentId: string;
  actorId: string;
  preferredLanguage: Language;
  onCancel: () => void;
  onDraftReady: (draftId: string) => void;
}) {
  const [captureKind, setCaptureKind] = useState<CaptureKind>('photo');
  const [captureContext, setCaptureContext] =
    useState<CaptureContext>('handwritten_note');
  const [documentType, setDocumentType] = useState<DocumentType>('other');
  const [provider, setProvider] = useState('');
  const [documentDate, setDocumentDate] = useState('');
  const [typedText, setTypedText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [mediaDurationSeconds, setMediaDurationSeconds] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chooseKind = (kind: CaptureKind) => {
    setCaptureKind(kind);
    setCaptureContext(defaultContext(kind));
    setFile(null);
    setMediaDurationSeconds(null);
    setError(null);
    if (kind !== 'document') setDocumentType('other');
  };

  const submit = async () => {
    if (captureKind !== 'typed' && !file) {
      setError('Choose a source before continuing.');
      return;
    }
    if (captureKind === 'typed' && !typedText.trim()) {
      setError('Type an observation before continuing.');
      return;
    }
    const metadata: DocumentMetadata = {
      documentType,
      providerAsWritten: provider.trim() || null,
      specialtyAsWritten: null,
      documentDateAsWritten: documentDate.trim() || null,
    };
    setSubmitting(true);
    setError(null);
    try {
      const draft = await ingestDocument({
        residentId,
        actorId,
        captureKind,
        captureContext,
        mediaDurationSeconds: captureKind === 'voice' ? mediaDurationSeconds : null,
        typedText: captureKind === 'typed' ? typedText.trim() : null,
        metadata,
        file,
      });
      onDraftReady(draft.id);
    } catch (submitError) {
      setError(
        apiErrorMessage(
          submitError,
          'The capture could not be processed. Check that the local server is running.'
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const sourceMissing = captureKind !== 'typed' && !file;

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
            {uiText(preferredLanguage, 'IN-THE-MOMENT CAPTURE', '随手记录')}
          </Text>
          <Text accessibilityRole="header" style={typography.title}>
            {uiText(preferredLanguage, 'Capture an observation', '记录一项观察')}
          </Text>
          <Text style={styles.intro}>
            {uiText(preferredLanguage, 'Add what you saw or heard while it is fresh. Nothing enters the resident’s case file until a person reviews and confirms it.', '趁记忆清晰时记下您看到或听到的情况。所有内容须经人工审核并确认后，才会加入住民照护档案。')}
          </Text>

          <View style={styles.optionGrid}>
            {CAPTURE_OPTIONS.map((option) => {
              const selected = captureKind === option.kind;
              return (
                <Pressable
                  key={option.kind}
                  aria-checked={selected}
                  accessibilityRole="radio"
                  onPress={() => chooseKind(option.kind)}
                  style={[styles.optionCard, selected && styles.optionCardSelected]}
                  testID={`capture-kind-${option.kind}`}
                >
                  <Text style={styles.optionTitle}>
                    {uiText(preferredLanguage, option.label, option.labelZh)}
                  </Text>
                  <Text style={styles.optionDescription}>
                    {uiText(preferredLanguage, option.description, option.descriptionZh)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.card}>
            {captureKind === 'photo' ? (
              <>
                <Text style={styles.label}>
                  {uiText(preferredLanguage, 'What is in the photo?', '照片中是什么？')}
                </Text>
                <View style={styles.contextRow}>
                  {PHOTO_CONTEXTS.map((option) => (
                    <Pressable
                      key={option.value}
                      accessibilityRole="radio"
                      aria-checked={captureContext === option.value}
                      onPress={() => setCaptureContext(option.value)}
                      style={[
                        styles.contextButton,
                        captureContext === option.value && styles.contextButtonSelected,
                      ]}
                      testID={`capture-context-${option.value}`}
                    >
                      <Text style={styles.contextText}>
                        {uiText(preferredLanguage, option.label, option.labelZh)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}

            {captureKind === 'document' ? (
              <>
                <Text style={styles.label}>
                  {uiText(preferredLanguage, 'Document type', '文件类型')}
                </Text>
                <select
                  aria-label="Document type"
                  data-testid="document-type"
                  onChange={(event) =>
                    setDocumentType(event.currentTarget.value as DocumentType)
                  }
                  style={nativeControlStyle}
                  value={documentType}
                >
                  {DOCUMENT_TYPES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </>
            ) : null}

            {captureKind === 'typed' ? (
              <>
                <Text style={styles.label}>
                  {uiText(preferredLanguage, 'Observation', '观察内容')}
                </Text>
                <TextInput
                  accessibilityLabel="Typed observation"
                  multiline
                  onChangeText={setTypedText}
                  placeholder="For example: Walked to lunch with usual frame. Mentioned left knee soreness."
                  placeholderTextColor={colors.muted}
                  style={styles.textArea}
                  testID="typed-observation"
                  value={typedText}
                />
              </>
            ) : captureKind === 'photo' ? (
              <PhotoCaptureInput file={file} language={preferredLanguage} onChange={setFile} />
            ) : captureKind === 'voice' ? (
              <VoiceRecorderInput
                durationSeconds={mediaDurationSeconds}
                file={file}
                language={preferredLanguage}
                fileInputLabel="Choose capture source"
                fileInputTestId="capture-file"
                onChange={(nextFile, duration) => {
                  setFile(nextFile);
                  setMediaDurationSeconds(duration);
                }}
              />
            ) : (
              <>
                <Text style={styles.label}>
                  {uiText(preferredLanguage, 'PDF or DOCX · up to 25 MB', 'PDF 或 DOCX · 最大 25 MB')}
                </Text>
                <input
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  aria-label="Choose capture source"
                  data-testid="capture-file"
                  onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)}
                  style={nativeControlStyle}
                  type="file"
                />
                {file ? <Text style={styles.fileName}>{file.name}</Text> : null}
              </>
            )}

            <View style={styles.fieldGrid}>
              <View style={styles.field}>
                <Text style={styles.label}>
                  {uiText(preferredLanguage, 'Service or provider (optional)', '服务或提供者（可选）')}
                </Text>
                <TextInput
                  accessibilityLabel="Service or provider"
                  onChangeText={setProvider}
                  placeholder="For example, Banksia facility"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  value={provider}
                />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>
                  {uiText(preferredLanguage, 'Date as written (optional)', '原文日期（可选）')}
                </Text>
                <TextInput
                  accessibilityLabel="Date as written"
                  onChangeText={setDocumentDate}
                  placeholder="For example, 31 July 2026"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  value={documentDate}
                />
              </View>
            </View>
          </View>

          {error ? (
            <Text accessibilityLiveRegion="polite" style={styles.errorText}>
              {error}
            </Text>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              disabled={submitting || sourceMissing}
              onPress={submit}
              style={[styles.primaryButton, sourceMissing && styles.disabledButton]}
              testID="process-capture"
            >
              {submitting ? (
                <ActivityIndicator color={colors.primaryText} />
              ) : (
                <Text style={styles.primaryText}>
                  {uiText(preferredLanguage, 'Process and review', '处理并审核')}
                </Text>
              )}
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onCancel} style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>
                {uiText(preferredLanguage, 'Cancel', '取消')}
              </Text>
            </Pressable>
          </View>

          <Text style={styles.boundary}>
            {uiText(preferredLanguage, 'Photos are read for visible wording only. The app never identifies a medicine from a pill’s appearance. Voice and unclear handwriting must be checked against the source.', '照片仅用于读取可见文字。应用不会根据药片外观识别药品。语音和模糊手写内容必须与来源核对。')}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  scrollBody: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg },
  content: { ...contentWidth, maxWidth: 920 },
  backButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.lg,
  },
  backText: { color: colors.primary, fontSize: 17, fontWeight: '800' },
  eyebrow: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: spacing.xs,
  },
  intro: { ...typography.body, color: colors.muted, marginTop: spacing.sm, maxWidth: 760 },
  optionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  optionCard: {
    ...touchTarget,
    flexGrow: 1,
    flexBasis: 190,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: spacing.md,
  },
  optionCardSelected: { borderColor: colors.primary, backgroundColor: colors.surfaceMuted },
  optionTitle: { ...typography.subtitle, color: colors.text },
  optionDescription: { ...typography.caption, color: colors.muted, marginTop: spacing.xs },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: spacing.lg,
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  contextRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  contextButton: {
    ...touchTarget,
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: spacing.md,
  },
  contextButtonSelected: { borderColor: colors.primary, backgroundColor: colors.surfaceMuted },
  contextText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  label: { ...typography.caption, color: colors.text, fontWeight: '800', marginTop: spacing.sm },
  textArea: {
    ...typography.body,
    minHeight: 150,
    textAlignVertical: 'top',
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.background,
    padding: spacing.md,
  },
  fieldGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.sm },
  field: { flexGrow: 1, flexBasis: 260 },
  input: {
    ...typography.body,
    minHeight: 52,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    marginTop: spacing.xs,
  },
  fileName: { ...typography.body, color: colors.primary, fontWeight: '700' },
  errorText: {
    ...typography.body,
    color: colors.warningText,
    backgroundColor: colors.warningBackground,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: 12,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg },
  primaryButton: {
    ...touchTarget,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: spacing.lg,
  },
  primaryText: { color: colors.primaryText, fontSize: 18, fontWeight: '800' },
  disabledButton: { opacity: 0.55 },
  secondaryButton: {
    ...touchTarget,
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: spacing.lg,
  },
  secondaryText: { color: colors.primary, fontSize: 18, fontWeight: '800' },
  boundary: { ...typography.caption, color: colors.muted, marginTop: spacing.lg },
});
