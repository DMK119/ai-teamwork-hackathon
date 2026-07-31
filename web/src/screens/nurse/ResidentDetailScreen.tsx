import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator, Linking } from 'react-native';
import { RoleBanner, EncryptionBadge } from '../shared/SecurityComponents';
import AgentChat from '../shared/AgentChat';
import { fetchNurseReport, askNurseAgent } from '../../api/client';
import { api } from '../../api/client';
import { colors, spacing, typography, touchTarget } from '../../theme';
import type { Note, Report } from '../../types';

// Renders [note:ID] citations from the summary as tappable "view source" chips.
function SummaryWithCitations({
  text,
  notes,
  onOpenSource,
}: {
  text: string;
  notes: Note[];
  onOpenSource: (note: Note | undefined) => void;
}) {
  const parts = text.split(/(\[note:[a-zA-Z0-9-]+\])/g);
  return (
    <Text style={typography.body}>
      {parts.map((part, i) => {
        const match = part.match(/^\[note:([a-zA-Z0-9-]+)\]$/);
        if (!match) return <Text key={i}>{part}</Text>;
        const note = notes.find((n) => n.id === match[1]);
        return (
          <Text key={i} style={styles.citation} onPress={() => onOpenSource(note)}>
            {' '}[source]
          </Text>
        );
      })}
    </Text>
  );
}

interface NurseResidentDetailScreenProps {
  route: {
    params: {
      residentId: string;
      residentName: string;
    };
  };
  navigation: any;
}

export default function NurseResidentDetailScreen({
  route,
  navigation,
}: NurseResidentDetailScreenProps) {
  const { residentId, residentName } = route.params;
  const [report, setReport] = useState<Report | null>(null);
  const [tab, setTab] = useState('summary');

  const load = useCallback(() => {
    setReport(null);
    fetchNurseReport(residentId).then(setReport);
  }, [residentId]);

  useEffect(load, [load]);

  const openSource = (note: Note | undefined) => {
    if (!note?.sourceFileUrl) return;
    Linking.openURL(`${api.defaults.baseURL}${note.sourceFileUrl}`);
  };

  return (
    <View style={styles.container}>
      <RoleBanner role="nurse" />
      <View style={styles.header}>
        <Text style={typography.title}>{residentName}</Text>
        <EncryptionBadge />
        <Pressable onPress={() => navigation.navigate('ActivityLog', { residentId })}>
          <Text style={styles.link}>View activity log</Text>
        </Pressable>
      </View>

      <View style={styles.tabRow}>
        <Pressable style={[styles.tab, tab === 'summary' && styles.tabActive]} onPress={() => setTab('summary')}>
          <Text style={tab === 'summary' ? styles.tabTextActive : styles.tabText}>Case briefing</Text>
        </Pressable>
        <Pressable style={[styles.tab, tab === 'chat' && styles.tabActive]} onPress={() => setTab('chat')}>
          <Text style={tab === 'chat' ? styles.tabTextActive : styles.tabText}>Nurse Agent</Text>
        </Pressable>
      </View>

      {tab === 'summary' ? (
        report === null ? (
          <ActivityIndicator style={{ marginTop: spacing.lg }} color={colors.primary} />
        ) : (
          <ScrollView contentContainerStyle={styles.body}>
            <SummaryWithCitations text={report.summary} notes={report.notes} onOpenSource={openSource} />
            <Pressable onPress={load} style={styles.refreshButton}>
              <Text style={styles.refreshText}>Refresh briefing</Text>
            </Pressable>
          </ScrollView>
        )
      ) : (
        <AgentChat
          title="Nurse Agent"
          askFn={(message) => askNurseAgent(residentId, message)}
          placeholder="Ask about this resident's notes, e.g. 'Any cross-disciplinary flags this week?'"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { padding: spacing.md },
  link: { color: colors.primary, marginTop: spacing.sm, fontWeight: '600' },
  tabRow: { flexDirection: 'row', paddingHorizontal: spacing.md, gap: spacing.sm, marginBottom: spacing.sm },
  tab: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...touchTarget,
  },
  tabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { color: colors.text },
  tabTextActive: { color: colors.primaryText, fontWeight: '600' },
  body: { padding: spacing.md },
  citation: { color: colors.primary, fontWeight: '600' },
  refreshButton: { marginTop: spacing.lg, alignSelf: 'flex-start' },
  refreshText: { color: colors.primary, fontWeight: '600' },
});
