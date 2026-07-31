import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { RoleBanner, EncryptionBadge, ConsentGate, useConsentGate } from '../shared/SecurityComponents';
import AgentChat from '../shared/AgentChat';
import { fetchFamilyReport, askFamilyAgent } from '../../api/client';
import { colors, spacing, typography, touchTarget } from '../../theme';
import type { Report } from '../../types';

interface FamilyResidentDetailScreenProps {
  route: {
    params: {
      residentId: string;
      residentName: string;
    };
  };
}

export default function FamilyResidentDetailScreen({ route }: FamilyResidentDetailScreenProps) {
  const { residentId, residentName } = route.params;
  const [report, setReport] = useState<Report | null>(null);
  const [tab, setTab] = useState('summary');
  const consent = useConsentGate();

  const load = useCallback(() => {
    setReport(null);
    fetchFamilyReport(residentId).then(setReport);
  }, [residentId]);

  useEffect(load, [load]);

  return (
    <View style={styles.container}>
      <RoleBanner role="family" />
      <ConsentGate visible={consent.visible} onAccept={consent.accept} />

      <View style={styles.header}>
        <Text style={typography.title}>{residentName}</Text>
        <EncryptionBadge />
      </View>

      <View style={styles.tabRow}>
        <Pressable style={[styles.tab, tab === 'summary' && styles.tabActive]} onPress={() => setTab('summary')}>
          <Text style={tab === 'summary' ? styles.tabTextActive : styles.tabText}>Care update</Text>
        </Pressable>
        <Pressable style={[styles.tab, tab === 'chat' && styles.tabActive]} onPress={() => setTab('chat')}>
          <Text style={tab === 'chat' ? styles.tabTextActive : styles.tabText}>Ask a question</Text>
        </Pressable>
      </View>

      {tab === 'summary' ? (
        report === null ? (
          <ActivityIndicator style={{ marginTop: spacing.lg }} color={colors.primary} />
        ) : (
          <ScrollView contentContainerStyle={styles.body}>
            <Text style={typography.body}>{report.summary}</Text>
            <Pressable onPress={load} style={styles.refreshButton}>
              <Text style={styles.refreshText}>Refresh update</Text>
            </Pressable>
          </ScrollView>
        )
      ) : (
        <AgentChat
          title="Family Agent"
          warm
          askFn={(message) => askFamilyAgent(residentId, message)}
          placeholder="Ask about your relative's care, e.g. 'How has Mum been eating this week?'"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { padding: spacing.md },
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
  tabActive: { backgroundColor: colors.familyAccent, borderColor: colors.familyAccent },
  tabText: { color: colors.text },
  tabTextActive: { color: colors.primaryText, fontWeight: '600' },
  body: { padding: spacing.md },
  refreshButton: { marginTop: spacing.lg, alignSelf: 'flex-start' },
  refreshText: { color: colors.familyAccent, fontWeight: '600' },
});
