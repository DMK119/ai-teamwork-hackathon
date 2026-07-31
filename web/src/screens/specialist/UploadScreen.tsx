import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator, Alert, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { useAudioRecorder, useAudioRecorderState, RecordingPresets, AudioModule, setAudioModeAsync } from 'expo-audio';
import { RoleBanner } from '../shared/SecurityComponents';
import { uploadObservation } from '../../api/client';
import { MOCK_USERS, DISCIPLINES } from '../../mock/mockData';
import { colors, spacing, typography, touchTarget } from '../../theme';
import type { Discipline } from '../../types';

type MediaType = 'photo' | 'pdf' | 'docx' | 'audio' | 'video';

const CAPTURE_TYPES: Array<{ key: MediaType; label: string; hint: string }> = [
  { key: 'photo', label: 'Photo', hint: 'Handover note, med chart, whiteboard' },
  { key: 'pdf', label: 'Document (PDF)', hint: 'Scanned or digital PDF' },
  { key: 'docx', label: 'Document (DOCX)', hint: 'Word document' },
  { key: 'audio', label: 'Voice note', hint: 'Record an observation' },
  { key: 'video', label: 'Video / whiteboard scan', hint: 'Coming soon' },
];

interface UploadScreenProps {
  route: {
    params: {
      residentId: string;
      residentName: string;
    };
  };
  navigation: any;
}

interface SelectedFile {
  uri: string;
  name: string;
  mimeType: string;
  mediaType: MediaType;
}

export default function UploadScreen({ route, navigation }: UploadScreenProps) {
  const { residentId, residentName } = route.params;
  const [discipline, setDiscipline] = useState<Discipline>(DISCIPLINES[0]);
  const [busy, setBusy] = useState(false);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder);

  const submit = async ({ uri, name, mimeType, mediaType }: SelectedFile) => {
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
    } catch (err: any) {
      Alert.alert('Upload failed', err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  // Live camera capture isn't reliably available inside a browser tab -
  // fall back to the library/file picker on web so the picker at least opens.
  const handlePhoto = async () => {
    try {
      if (Platform.OS === 'web') {
        const result = await ImagePicker.launchImageLibraryAsync({ quality: 0.7, mediaTypes: ImagePicker.MediaTypeOptions.Images });
        if (result.canceled) return;
        const asset = result.assets[0];
        return submit({ uri: asset.uri, name: asset.fileName || 'photo.jpg', mimeType: asset.mimeType || 'image/jpeg', mediaType: 'photo' });
      }
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return Alert.alert('Camera permission needed');
      const result = await ImagePicker.launchCameraAsync({ quality: 0.7 });
      if (result.canceled) return;
      const asset = result.assets[0];
      submit({ uri: asset.uri, name: asset.fileName || 'photo.jpg', mimeType: 'image/jpeg', mediaType: 'photo' });
    } catch (err: any) {
      Alert.alert('Could not capture photo', err.message);
    }
  };

  const handleDocument = async (mediaType: 'pdf' | 'docx') => {
    try {
      const types = mediaType === 'pdf' ? ['application/pdf'] : [
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ];
      const result = await DocumentPicker.getDocumentAsync({ type: types });
      if (result.canceled) return;
      const asset = result.assets[0];
      submit({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType as string, mediaType });
    } catch (err: any) {
      Alert.alert('Could not open document', err.message);
    }
  };

  const startRecording = async () => {
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) return Alert.alert('Microphone permission needed');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
    } catch (err: any) {
      Alert.alert('Could not start recording', err.message);
    }
  };

  const stopRecording = async () => {
    try {
      await audioRecorder.stop();
      const uri = audioRecorder.uri;
      submit({ uri: uri as string, name: 'voice-note.m4a', mimeType: 'audio/m4a', mediaType: 'audio' });
    } catch (err: any) {
      Alert.alert('Could not save recording', err.message);
    }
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
              if (type.key === 'audio') return recorderState.isRecording ? stopRecording() : startRecording();
            }}
          >
            <Text style={typography.subtitle}>{type.label}</Text>
            <Text style={typography.caption}>
              {type.key === 'audio' && recorderState.isRecording ? 'Recording… tap to stop' : type.hint}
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
