import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { Audio } from 'expo-av';
import { RoleBanner } from '../shared/SecurityComponents';
import { uploadObservation } from '../../api/client';
import { MOCK_USERS, DISCIPLINES } from '../../mock/mockData';
import { colors, spacing, typography, touchTarget } from '../../theme';

const CAPTURE_TYPES = [
  { key: 'photo', label: 'Photo', hint: 'Handover note, med chart, whiteboard' },
  { key: 'pdf', label: 'Document (PDF)', hint: 'Scanned or digital PDF' },
  { key: 'docx', label: 'Document (DOCX)', hint: 'Word document' },
  { key: 'audio', label: 'Voice note', hint: 'Record an observation' },
  { key: 'video', label: 'Video / whiteboard scan', hint: 'Coming soon' },
];

export default function UploadScreen({ route, navigation }) {
  const { residentId, residentName } = route.params;
  const [discipline, setDiscipline] = useState(DISCIPLINES[0]);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(null);

  const submit = async ({ uri, name, mimeType, mediaType }) => {
    setBusy(true);
    try {
      const draft = await uploadObservation({
        fileUri: uri,
        fileName: name,
        mimeType,
        residentId,
        specialistId: MOCK_USERS.specialist.id,
        discipline,
        mediaType,
      });
      navigation.navigate('ConfirmDraft', { draft, residentId, residentName });
    } catch (err) {
      Alert.alert('Upload failed', err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return Alert.alert('Camera permission needed');
    const result = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (result.canceled) return;
    const asset = result.assets[0];
    submit({ uri: asset.uri, name: asset.fileName || 'photo.jpg', mimeType: 'image/jpeg', mediaType: 'photo' });
  };

  const handleDocument = async (mediaType) => {
    const types = mediaType === 'pdf' ? ['application/pdf'] : [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];
    const result = await DocumentPicker.getDocumentAsync({ type: types });
    if (result.canceled) return;
    const asset = result.assets[0];
    submit({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType, mediaType });
  };

  const startRecording = async () => {
    const perm = await Audio.requestPermissionsAsync();
    if (!perm.granted) return Alert.alert('Microphone permission needed');
    await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
    const { recording: rec } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
    setRecording(rec);
  };

  const stopRecording = async () => {
    if (!recording) return;
    await recording.stopAndUnloadAsync();
    const uri = recording.getURI();
    setRecording(null);
    submit({ uri, name: 'voice-note.m4a', mimeType: 'audio/m4a', mediaType: 'audio' });
  };

  if (busy) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[typography.body, { marginTop: spacing.md }]}>Processing observation…</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <RoleBanner role="specialist" />
      <View style={styles.body}>
        <Text style={typography.title}>{residentName}</Text>
        <Text style={[typography.caption, { marginTop: spacing.xs }]}>Add observation</Text>

        <Text style={[typography.subtitle, { marginTop: spacing.lg }]}>Discipline</Text>
        <View style={styles.chipRow}>
          {DISCIPLINES.map((d) => (
            <Pressable
              key={d}
              style={[styles.chip, discipline === d && styles.chipActive]}
              onPress={() => setDiscipline(d)}
            >
              <Text style={discipline === d ? styles.chipTextActive : styles.chipText}>{d}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={[typography.subtitle, { marginTop: spacing.lg }]}>Capture type</Text>
        {CAPTURE_TYPES.map((type) => (
          <Pressable
            key={type.key}
            style={styles.card}
            disabled={type.key === 'video'}
            onPress={() => {
              if (type.key === 'photo') return handlePhoto();
              if (type.key === 'pdf' || type.key === 'docx') return handleDocument(type.key);
              if (type.key === 'audio') return recording ? stopRecording() : startRecording();
            }}
          >
            <Text style={typography.subtitle}>{type.label}</Text>
            <Text style={typography.caption}>
              {type.key === 'audio' && recording ? 'Recording… tap to stop' : type.hint}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1, padding: spacing.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
    ...touchTarget,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text },
  chipTextActive: { color: colors.primaryText, fontWeight: '600' },
});
