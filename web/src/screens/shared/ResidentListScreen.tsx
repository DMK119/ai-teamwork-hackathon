import React, { useEffect, useState } from 'react';
import { View, Text, FlatList, Pressable, StyleSheet, ActivityIndicator, TextInput } from 'react-native';
import { fetchResidents } from '../../api/client';
import { MOCK_RESIDENTS } from '../../mock/mockData';
import { RoleBanner } from './SecurityComponents';
import { colors, spacing, typography, touchTarget } from '../../theme';
import type { Resident, Role } from '../../types';

// Reused across all three role stacks (Specialist/Nurse/Family) - each
// screen registration passes a different `nextScreen` initial param so
// tapping a resident routes into that role's own next step.
interface ResidentListScreenProps {
  navigation: any;
  route: {
    params: {
      nextScreen: string;
      role: Role;
    };
  };
}

export default function ResidentListScreen({ navigation, route }: ResidentListScreenProps) {
  const { nextScreen, role } = route.params;
  const [residents, setResidents] = useState<Resident[] | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    fetchResidents()
      .then(setResidents)
      .catch(() => setResidents(MOCK_RESIDENTS));
  }, []);

  const filtered = (residents || []).filter((r) => r.name.toLowerCase().includes(query.toLowerCase()));

  return (
    <View style={styles.container}>
      <RoleBanner role={role} />
      <View style={styles.body}>
        <Text style={typography.title}>Residents</Text>
        <TextInput
          style={styles.search}
          placeholder="Search by name"
          value={query}
          onChangeText={setQuery}
        />
        {residents === null ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.lg }} />
        ) : (
          <FlatList<Resident>
            style={{ marginTop: spacing.md }}
            data={filtered}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <Pressable
                style={styles.card}
                onPress={() => navigation.navigate(nextScreen, { residentId: item.id, residentName: item.name })}
              >
                <Text style={typography.subtitle}>{item.name}</Text>
                <Text style={typography.caption}>{item.room}</Text>
              </Pressable>
            )}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1, padding: spacing.md },
  search: {
    marginTop: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: spacing.md,
    fontSize: 16,
    ...touchTarget,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
    ...touchTarget,
  },
});
