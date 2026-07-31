// Mocked security/compliance UI moments - see implementation-plan.md Section 5.
// None of this performs real auth/encryption; it demonstrates awareness of
// what a production version would need (RBAC, consent, audit logging).

import React, { useState } from 'react';
import { View, Text, StyleSheet, Modal, Pressable } from 'react-native';
import { colors, spacing, typography, touchTarget } from '../../theme';
import type { Role } from '../../types';

const ROLE_LABELS: Record<Role, string> = {
  specialist: 'Specialist — upload access only',
  nurse: 'Registered Nurse / Coordinator — full clinical access',
  family: 'Family member — summary access only',
};

export function RoleBanner({ role }: { role: Role }) {
  return (
    <View style={styles.banner}>
      <Text style={styles.bannerText}>Viewing as: {ROLE_LABELS[role] || role}</Text>
    </View>
  );
}

export function EncryptionBadge() {
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>🔒 Encrypted · Data hosted in Australia</Text>
    </View>
  );
}

export function ConsentGate({
  visible,
  onAccept,
}: {
  visible: boolean;
  onAccept: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <Text style={typography.subtitle}>Consent on file</Text>
          <Text style={[typography.body, { marginTop: spacing.sm }]}>
            The resident (or their substitute decision-maker) has consented to this care summary being shared with
            family. You are viewing a plain-language summary only — clinical notes are not shown.
          </Text>
          <Pressable style={styles.acceptButton} onPress={onAccept}>
            <Text style={styles.acceptButtonText}>Continue</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

export function useConsentGate() {
  const [seen, setSeen] = useState(false);
  return { visible: !seen, accept: () => setSeen(true) };
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.primary,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  bannerText: { color: colors.primaryText, fontSize: 13, fontWeight: '600' },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    marginTop: spacing.sm,
  },
  badgeText: { fontSize: 12, color: colors.muted },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.lg,
  },
  acceptButton: {
    marginTop: spacing.lg,
    backgroundColor: colors.primary,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...touchTarget,
  },
  acceptButtonText: { color: colors.primaryText, fontSize: 16, fontWeight: '600' },
});
