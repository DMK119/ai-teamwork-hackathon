import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, ScrollView, Switch, Alert, ActivityIndicator } from 'react-native';
import { confirmNote } from '../../api/client';
import { MOCK_USERS } from '../../mock/mockData';
import { colors, spacing, typography, touchTarget } from '../../theme';
import type { UploadDraft } from '../../types';

const CONFIDENCE_COLOR: Record<UploadDraft['confidence'], string> = {
  high: '#1F5E4B',
  medium: '#8A6D00',
  low: '#B3261E',
};

// This screen is the human-in-the-loop checkpoint: nothing the AI extracted
// is written to the resident's record until the specialist reviews and
// confirms it here - the actual liability/provenance answer for judges
// (implementation-plan.md Section 5).
interface ConfirmDraftScreenProps {
  route: {
    params: {
      draft: UploadDraft;
      residentId: string;
      residentName: string;
    };
  };
  navigation: any;
}

export default function ConfirmDraftScreen({ route, navigation }: ConfirmDraftScreenProps) {
  const { draft, residentId, residentName } = route.params;
  const [summary, setSummary] = useState(draft.structuredDraft?.summary || '');
  const [observations, setObservations] = useState((draft.structuredDraft?.key_observations || []).join('\n'));
  const [flags, setFlags] = useState((draft.structuredDraft?.flags || []).join('\n'));
  const [familyVisible, setFamilyVisible] = useState(true);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await confirmNote({
        residentId,
        specialistId: MOCK_USERS.specialist.id,
        discipline: draft.discipline,
        mediaType: draft.mediaType,
        sourceFileUrl: draft.sourceFileUrl,
        extractedText: draft.extractedText,
        summary,
        key_observations: observations.split('\n').filter(Boolean),
        flags: flags.split('\n').filter(Boolean),
        confidence: draft.confidence,
        familyVisible,
      });
      Alert.alert('Saved', `Observation added to ${residentName}'s record.`, [
        { text: 'OK', onPress: () => navigation.popToTop() },
      ]);
    } catch (err: any) {
      Alert.alert('Save failed', err.response?.data?.error || err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.body}>
      <Text style={typography.title}>Review before saving</Text>
      <Text style={[typography.caption, { marginTop: spacing.xs, color: CONFIDENCE_COLOR[draft.confidence] }]}>
        Extraction confidence: {draft.confidence}
      </Text>

      <Text style={styles.label}>Raw extracted text</Text>
      <View style={styles.rawBox}>
        <Text style={typography.caption}>{draft.extractedText}</Text>
      </View>

      <Text style={styles.label}>Summary</Text>
      <TextInput style={styles.input} value={summary} onChangeText={setSummary} multiline />

      <Text style={styles.label}>Key observations (one per line)</Text>
      <TextInput style={[styles.input, styles.multiline]} value={observations} onChangeText={setObservations} multiline />

      <Text style={styles.label}>Flags / follow-up needed (one per line)</Text>
      <TextInput style={[styles.input, styles.multiline]} value={flags} onChangeText={setFlags} multiline />

      <View style={styles.toggleRow}>
        <View style={{ flex: 1 }}>
          <Text style={typography.subtitle}>Visible to family</Text>
          <Text style={typography.caption}>Default on — turn off for staff-only clinical detail</Text>
        </View>
        <Switch value={familyVisible} onValueChange={setFamilyVisible} />
      </View>

      <Pressable style={styles.saveButton} onPress={save} disabled={saving}>
        {saving ? <ActivityIndicator color={colors.primaryText} /> : <Text style={styles.saveButtonText}>Confirm &amp; save</Text>}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.md, paddingBottom: spacing.xl },
  label: { ...typography.subtitle, marginTop: spacing.lg, marginBottom: spacing.xs },
  rawBox: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: spacing.md,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: spacing.md,
    fontSize: 16,
  },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  saveButton: {
    marginTop: spacing.xl,
    backgroundColor: colors.primary,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...touchTarget,
  },
  saveButtonText: { color: colors.primaryText, fontSize: 16, fontWeight: '600' },
});
