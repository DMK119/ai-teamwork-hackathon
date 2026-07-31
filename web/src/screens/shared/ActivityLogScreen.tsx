import React, { useEffect, useState } from 'react';
import { View, Text, FlatList, StyleSheet, ActivityIndicator } from 'react-native';
import { fetchActivityLog } from '../../api/client';
import { colors, spacing, typography } from '../../theme';
import type { ActivityEntry } from '../../types';

interface ActivityLogScreenProps {
  route: {
    params: {
      residentId: string;
    };
  };
}

export default function ActivityLogScreen({ route }: ActivityLogScreenProps) {
  const { residentId } = route.params;
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);

  useEffect(() => {
    fetchActivityLog(residentId)
      .then(setEntries)
      .catch(() => setEntries([]));
  }, [residentId]);

  if (entries === null) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={typography.caption}>
        Who viewed or edited this resident's record, and when — an audit trail talking point for compliance
        (implementation-plan.md Section 5).
      </Text>
      <FlatList<ActivityEntry>
        style={{ marginTop: spacing.md }}
        data={entries}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={<Text style={typography.body}>No activity recorded yet.</Text>}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Text style={typography.body}>{item.action}</Text>
            <Text style={typography.caption}>
              {item.actor_role} · {new Date(item.created_at).toLocaleString()}
            </Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, padding: spacing.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  row: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
