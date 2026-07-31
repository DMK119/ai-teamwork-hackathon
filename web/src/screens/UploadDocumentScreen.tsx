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
import SafetyBanner from '../components/SafetyBanner';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type { DocumentMetadata, DocumentType } from '../types';

const DOCUMENT_TYPES: Array<{ value: DocumentType; label: string }> = [
  { value: 'after_visit_summary', label: 'After-visit summary' },
  { value: 'discharge_summary', label: 'Discharge summary' },
  { value: 'prescription_label', label: 'Prescription label' },
  { value: 'pill_bottle_label', label: 'Pill bottle label' },
  { value: 'laboratory_result', label: 'Laboratory result' },
  { value: 'referral_follow_up', label: 'Referral or follow-up' },
  { value: 'other', label: 'Other care document' },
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

function optional(value: string): string | null {
  return value.trim() || null;
}

export default function UploadDocumentScreen({
  residentId,
  actorId,
  onCancel,
  onDraftReady,
}: {
  residentId: string;
  actorId: string;
  onCancel: () => void;
  onDraftReady: (draftId: string) => void;
}) {
  const [documentType, setDocumentType] = useState<DocumentType>('after_visit_summary');
  const [provider, setProvider] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [documentDate, setDocumentDate] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async () => {
    if (!file) {
      setError('Choose a source document before continuing.');
      return;
    }
    setSubmitting(true);
    setError(null);
    const metadata: DocumentMetadata = {
      documentType,
      providerAsWritten: optional(provider),
      specialtyAsWritten: optional(specialty),
      documentDateAsWritten: optional(documentDate),
    };
    try {
      const draft = await ingestDocument({ residentId, actorId, metadata, file });
      onDraftReady(draft.id);
    } catch (uploadError) {
      setError(
        apiErrorMessage(
          uploadError,
          'The document could not be processed. The local server may be unavailable.'
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.page}>
      <SafetyBanner />
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={onCancel} style={styles.backButton}>
            <Text style={styles.backText}>← Back to resident</Text>
          </Pressable>

          <Text style={styles.eyebrow}>ADD A SOURCE</Text>
          <Text accessibilityRole="header" style={typography.title}>
            Upload a care document
          </Text>
          <Text style={styles.intro}>
            Use synthetic information only. Nothing joins the resident record until you review and confirm every
            extracted field.
          </Text>

          <View style={styles.card}>
            <Text style={styles.step}>1 · DOCUMENT DETAILS</Text>
            <Text style={styles.label}>Document type</Text>
            <select
              aria-label="Document type"
              data-testid="document-type"
              onChange={(event) => setDocumentType(event.currentTarget.value as DocumentType)}
              style={nativeControlStyle}
              value={documentType}
            >
              {DOCUMENT_TYPES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <View style={styles.fieldGrid}>
              <View style={styles.field}>
                <Text style={styles.label}>Provider or clinic</Text>
                <TextInput
                  accessibilityLabel="Provider or clinic"
                  onChangeText={setProvider}
                  placeholder="For example, Demo Pharmacy"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  value={provider}
                />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>Specialty</Text>
                <TextInput
                  accessibilityLabel="Specialty"
                  onChangeText={setSpecialty}
                  placeholder="For example, cardiology"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  value={specialty}
                />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>Document date as written</Text>
                <TextInput
                  accessibilityLabel="Document date as written"
                  onChangeText={setDocumentDate}
                  placeholder="For example, 1 July 2026"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  value={documentDate}
                />
              </View>
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.step}>2 · SOURCE FILE</Text>
            <Text style={styles.label}>JPEG, PNG, PDF, or DOCX · maximum 25 MB</Text>
            <input
              accept=".jpg,.jpeg,.png,.pdf,.docx,image/jpeg,image/png,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              aria-label="Choose source document"
              data-testid="source-file"
              onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)}
              style={nativeControlStyle}
              type="file"
            />
            {file ? (
              <View style={styles.fileSummary}>
                <Text style={styles.fileName}>{file.name}</Text>
                <Text style={styles.fileSize}>{Math.max(1, Math.round(file.size / 1024))} KB selected</Text>
              </View>
            ) : null}
            <Text style={styles.boundary}>
              The app reads visible wording only. It never identifies a medicine from a pill’s colour,
              shape, or container appearance.
            </Text>
          </View>

          {error ? (
            <View accessibilityLiveRegion="polite" style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={onCancel} style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: submitting }}
              disabled={submitting}
              onPress={upload}
              style={[styles.primaryButton, submitting && styles.buttonDisabled]}
            >
              {submitting ? <ActivityIndicator color={colors.primaryText} /> : null}
              <Text style={styles.primaryText}>
                {submitting ? 'Reading source…' : 'Upload and review'}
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
  content: { ...contentWidth },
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
  intro: { ...typography.body, color: colors.muted, maxWidth: 760, marginTop: spacing.sm },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: spacing.lg,
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  step: {
    color: colors.primary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: spacing.sm,
  },
  fieldGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.sm },
  field: { flexGrow: 1, minWidth: 230 },
  label: { ...typography.body, fontWeight: '700', marginBottom: spacing.xs },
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
  fileSummary: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  fileName: { ...typography.body, fontWeight: '700' },
  fileSize: { ...typography.caption, marginTop: spacing.xs },
  boundary: { ...typography.body, color: colors.muted, marginTop: spacing.md },
  errorBox: {
    backgroundColor: colors.warningBackground,
    borderWidth: 2,
    borderColor: colors.warningBorder,
    borderRadius: 14,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  errorText: { ...typography.body, color: colors.warningText, fontWeight: '700' },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  secondaryButton: {
    ...touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 12,
  },
  secondaryText: { color: colors.primary, fontSize: 18, fontWeight: '700' },
  primaryButton: {
    ...touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  buttonDisabled: { opacity: 0.62 },
  primaryText: { color: colors.primaryText, fontSize: 18, fontWeight: '800' },
});
