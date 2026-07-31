import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet, Modal, TextInput } from 'react-native';
import { colors, spacing, typography, touchTarget } from '../theme';
import type { Role } from '../types';

const ROLES: Array<{ key: Role; label: string; hint: string }> = [
  { key: 'specialist', label: 'Specialist', hint: 'RN, GP, physio, dietitian — upload observations' },
  { key: 'nurse', label: 'Nurse / Coordinator', hint: 'Prepare and run the case conference' },
  { key: 'family', label: 'Family', hint: 'Stay informed on your relative’s care' },
];

// Mock login: no real auth. Role picker + a visual-only MFA step, per
// implementation-plan.md Section 5 - it signals authentication awareness
// without needing a real identity provider in a 24-hour build.
interface LoginScreenProps {
  onLogin: (role: Role) => void;
}

export default function LoginScreen({ onLogin }: LoginScreenProps) {
  const [pendingRole, setPendingRole] = useState<Role | null>(null);
  const [code, setCode] = useState('');

  const selectRole = (roleKey: Role) => {
    setPendingRole(roleKey);
    setCode('');
  };

  const verify = () => {
    onLogin(pendingRole!);
    setPendingRole(null);
  };

  return (
    <View style={styles.container}>
      <Text style={typography.title}>Aged Care Case Conference</Text>
      <Text style={[typography.body, { marginTop: spacing.xs, marginBottom: spacing.lg }]}>
        Select your role to continue.
      </Text>

      {ROLES.map((role) => (
        <Pressable key={role.key} style={styles.roleCard} onPress={() => selectRole(role.key)}>
          <Text style={typography.subtitle}>{role.label}</Text>
          <Text style={typography.caption}>{role.hint}</Text>
        </Pressable>
      ))}

      <Modal visible={pendingRole !== null} transparent animationType="fade">
        <View style={styles.overlay}>
          <View style={styles.card}>
            <Text style={typography.subtitle}>Verify it's you</Text>
            <Text style={[typography.caption, { marginTop: spacing.xs }]}>
              Enter the 6-digit code sent to your device (demo only — any code works).
            </Text>
            <TextInput
              style={styles.codeInput}
              value={code}
              onChangeText={setCode}
              placeholder="000000"
              keyboardType="number-pad"
              maxLength={6}
            />
            <Pressable style={styles.verifyButton} onPress={verify}>
              <Text style={styles.verifyButtonText}>Verify &amp; continue</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' },
  roleCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
    ...touchTarget,
  },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: 16, padding: spacing.lg },
  codeInput: {
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: spacing.md,
    fontSize: 20,
    letterSpacing: 8,
    textAlign: 'center',
  },
  verifyButton: {
    marginTop: spacing.lg,
    backgroundColor: colors.primary,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...touchTarget,
  },
  verifyButtonText: { color: colors.primaryText, fontSize: 16, fontWeight: '600' },
});
