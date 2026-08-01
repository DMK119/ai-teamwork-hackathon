import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { apiErrorMessage, createResident, fetchResidents, removeResident } from '../api/client';
import LanguagePicker from '../components/LanguagePicker';
import {
  disciplineCaseFileLabel,
  formatAppDate,
  residentDescription,
  uiText,
} from '../i18n';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type { CareSession, Language, Resident } from '../types';

function modeLabel(session: CareSession, language: Language): string {
  if (session.mode === 'self') return uiText(language, 'Managing my care', '管理我的照护');
  if (session.mode === 'caregiver') {
    return uiText(language, 'Helping people I support', '照护我支持的人');
  }
  const discipline = session.discipline
    ? disciplineCaseFileLabel(language, session.discipline)
    : uiText(language, 'Care Specialist', '照护专业人员');
  return uiText(language, `Care Specialist · ${discipline}`, `照护专业人员 · ${discipline}`);
}

function listTitle(session: CareSession, language: Language): string {
  if (session.mode === 'self') return uiText(language, 'My care record', '我的照护记录');
  if (session.mode === 'caregiver') return uiText(language, 'People I support', '我照护的人');
  return uiText(language, 'Assigned residents', '已分配的住民');
}

export default function CaseListScreen({
  session,
  preferredLanguage,
  onChangeLanguage,
  onReset,
  onOpenResident,
}: {
  session: CareSession;
  preferredLanguage: Language;
  onChangeLanguage: (language: Language) => void;
  onReset: () => void;
  onOpenResident: (resident: Resident) => void;
}) {
  const [residents, setResidents] = useState<Resident[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [pendingRemovalId, setPendingRemovalId] = useState<string | null>(null);

  const load = useCallback(() => {
    setResidents(null);
    setError(null);
    fetchResidents(session.actorId)
      .then(setResidents)
      .catch(() => {
        setResidents([]);
        setError(
          uiText(
            preferredLanguage,
            'The assigned residents could not be loaded. Check that the local server is running.',
            '无法加载已分配的住民。请检查本地服务器是否正在运行。'
          )
        );
      });
  }, [preferredLanguage, session.actorId]);

  useEffect(load, [load]);

  const addResident = async () => {
    if (!newName.trim() || !newLocation.trim()) return;
    setCreating(true);
    setMutationError(null);
    try {
      const resident = await createResident(
        {
          displayName: newName.trim(),
          description: newDescription.trim(),
          preferredLanguage,
          roomLabel: newLocation.trim(),
          nextConferenceAt: null,
          relationshipLabel:
            session.mode === 'specialist' ? 'Assigned care team' : 'Person I support',
        },
        session.actorId
      );
      setResidents((current) => current ? [...current, resident].sort((a, b) => a.displayName.localeCompare(b.displayName)) : [resident]);
      setNewName('');
      setNewLocation('');
      setNewDescription('');
      setShowAddForm(false);
    } catch (requestError) {
      setMutationError(apiErrorMessage(requestError, 'The resident could not be added.'));
    } finally {
      setCreating(false);
    }
  };

  const confirmRemove = async (residentId: string) => {
    setMutationError(null);
    try {
      await removeResident(residentId, session.actorId);
      setResidents((current) => current?.filter((resident) => resident.id !== residentId) ?? []);
      setPendingRemovalId(null);
    } catch (requestError) {
      setMutationError(apiErrorMessage(requestError, 'The resident could not be removed.'));
    }
  };

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <View style={styles.topRow}>
            <View style={styles.headingGroup}>
              <Text style={styles.eyebrow}>CARE CIRCLE WORKSPACE</Text>
              <Text accessibilityRole="header" style={typography.title}>
                {listTitle(session, preferredLanguage)}
              </Text>
              <Text style={styles.intro}>
                {uiText(
                  preferredLanguage,
                  'Open a resident to review sources or capture an update.',
                  '打开住民记录，查看来源或记录最新情况。'
                )}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={onReset}
              style={({ pressed }) => [styles.textButton, pressed && styles.textButtonPressed]}
            >
              <Text style={styles.textButtonLabel}>
                {uiText(preferredLanguage, 'Change setup', '更改设置')}
              </Text>
            </Pressable>
          </View>

          <View style={styles.preferencePanel}>
            <View style={styles.preferenceCopy}>
              <Text style={styles.preferenceLabel}>
                {uiText(preferredLanguage, 'Viewing as', '当前身份')}
              </Text>
              <Text style={styles.preferenceValue}>{modeLabel(session, preferredLanguage)}</Text>
            </View>
            <View style={styles.languageBlock}>
              <Text style={styles.preferenceLabel}>
                {uiText(preferredLanguage, 'Explanation language', '解释语言')}
              </Text>
              <LanguagePicker compact value={preferredLanguage} onChange={onChangeLanguage} />
            </View>
          </View>

          <View style={styles.manageRow}>
            <View style={styles.headingGroup}>
              <Text style={typography.subtitle}>
                {uiText(preferredLanguage, 'Manage residents', '管理住民')}
              </Text>
              <Text style={styles.intro}>
                {uiText(
                  preferredLanguage,
                  'Add a resident to this authorised workspace or remove access to a resident you no longer support.',
                  '将住民添加到此授权工作区，或移除您不再支持的住民。'
                )}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowAddForm((current) => !current)}
              style={styles.primaryButton}
              testID="add-resident"
            >
              <Text style={styles.primaryButtonText}>
                {showAddForm
                  ? uiText(preferredLanguage, 'Cancel', '取消')
                  : uiText(preferredLanguage, 'Add resident', '添加住民')}
              </Text>
            </Pressable>
          </View>

          {showAddForm ? (
            <View style={styles.addForm}>
              <Text style={styles.formLabel}>{uiText(preferredLanguage, 'Resident name', '住民姓名')}</Text>
              <TextInput
                accessibilityLabel={uiText(preferredLanguage, 'Resident name', '住民姓名')}
                onChangeText={setNewName}
                placeholder="e.g. Jane Lewis"
                placeholderTextColor={colors.muted}
                style={styles.input}
                value={newName}
              />
              <Text style={styles.formLabel}>{uiText(preferredLanguage, 'Location or record label', '位置或记录标签')}</Text>
              <TextInput
                accessibilityLabel={uiText(preferredLanguage, 'Location or record label', '位置或记录标签')}
                onChangeText={setNewLocation}
                placeholder="e.g. Banksia · Room 8"
                placeholderTextColor={colors.muted}
                style={styles.input}
                value={newLocation}
              />
              <Text style={styles.formLabel}>{uiText(preferredLanguage, 'Short care context (optional)', '简短照护背景（可选）')}</Text>
              <TextInput
                accessibilityLabel={uiText(preferredLanguage, 'Short care context', '简短照护背景')}
                multiline
                onChangeText={setNewDescription}
                placeholder={uiText(preferredLanguage, 'What should authorised users know?', '授权用户需要了解什么？')}
                placeholderTextColor={colors.muted}
                style={[styles.input, styles.textArea]}
                value={newDescription}
              />
              <Pressable
                accessibilityRole="button"
                disabled={creating || !newName.trim() || !newLocation.trim()}
                onPress={addResident}
                style={[styles.primaryButton, (creating || !newName.trim() || !newLocation.trim()) && styles.disabled]}
              >
                {creating ? <ActivityIndicator color={colors.primaryText} /> : (
                  <Text style={styles.primaryButtonText}>{uiText(preferredLanguage, 'Save resident', '保存住民')}</Text>
                )}
              </Pressable>
            </View>
          ) : null}
          {mutationError ? <Text accessibilityLiveRegion="polite" style={styles.mutationError}>{mutationError}</Text> : null}

          {residents === null ? (
            <View accessibilityLiveRegion="polite" style={styles.stateBox}>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.stateText}>
                {uiText(preferredLanguage, 'Loading residents…', '正在加载住民…')}
              </Text>
            </View>
          ) : error ? (
            <View accessibilityLiveRegion="polite" style={styles.errorBox}>
              <Text style={styles.errorTitle}>
                {uiText(preferredLanguage, 'Residents unavailable', '无法加载住民')}
              </Text>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={load} style={styles.retryButton}>
                <Text style={styles.retryText}>
                  {uiText(preferredLanguage, 'Try again', '重试')}
                </Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.caseList}>
              <Text style={styles.listLabel}>
                {preferredLanguage === 'zh-CN'
                  ? `共 ${residents.length} 位住民`
                  : `${residents.length} ${residents.length === 1 ? 'RESIDENT' : 'RESIDENTS'}`}
              </Text>
              {residents.map((resident) => (
                <View key={resident.id} style={styles.caseCard}>
                  <View style={styles.caseHeader}>
                    <Text style={styles.caseTag}>{resident.roomLabel}</Text>
                    <Pressable
                      accessibilityLabel={`${uiText(preferredLanguage, 'Open', '打开')} ${resident.displayName}`}
                      accessibilityRole="button"
                      onPress={() => onOpenResident(resident)}
                      style={styles.openButton}
                      testID={`resident-card-${resident.id}`}
                    >
                      <Text style={styles.openLabel}>
                        {uiText(preferredLanguage, 'Open resident →', '打开住民记录 →')}
                      </Text>
                    </Pressable>
                  </View>
                  <Text style={styles.caseTitle}>{resident.displayName}</Text>
                  <Text style={styles.caseDescription}>
                    {residentDescription(preferredLanguage, resident.description)}
                  </Text>
                  <View style={styles.metrics}>
                    <Text style={styles.metric}>
                      {uiText(preferredLanguage, `${resident.documentCount} documents`, `${resident.documentCount} 份文件`)}
                    </Text>
                    <Text style={styles.metric}>
                      {uiText(preferredLanguage, `${resident.medicationCount} medicines documented`, `已记录 ${resident.medicationCount} 种药品`)}
                    </Text>
                    <Text style={styles.metric}>
                      {uiText(preferredLanguage, `${resident.openFlagCount} open signals`, `${resident.openFlagCount} 项待确认信号`)}
                    </Text>
                    <Text style={[styles.metric, styles.latestMetric]}>
                      {uiText(preferredLanguage, 'Latest update', '最新更新')} ·{' '}
                      {formatAppDate(resident.updatedAt, preferredLanguage)}
                    </Text>
                  </View>
                  {pendingRemovalId === resident.id ? (
                    <View style={styles.removeConfirm}>
                      <Text style={styles.removeWarning}>
                        {uiText(preferredLanguage, `Remove ${resident.displayName} from this workspace?`, `从此工作区移除 ${resident.displayName}？`)}
                      </Text>
                      <View style={styles.confirmActions}>
                        <Pressable accessibilityRole="button" onPress={() => setPendingRemovalId(null)} style={styles.cancelButton}>
                          <Text style={styles.cancelButtonText}>{uiText(preferredLanguage, 'Keep resident', '保留住民')}</Text>
                        </Pressable>
                        <Pressable accessibilityRole="button" onPress={() => confirmRemove(resident.id)} style={styles.removeConfirmButton}>
                          <Text style={styles.removeConfirmText}>{uiText(preferredLanguage, 'Remove access', '移除访问权限')}</Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setPendingRemovalId(resident.id)}
                      style={styles.removeButton}
                    >
                      <Text style={styles.removeButtonText}>{uiText(preferredLanguage, 'Remove resident', '移除住民')}</Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollBody: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  content: {
    ...contentWidth,
  },
  topRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  headingGroup: {
    flex: 1,
    minWidth: 260,
  },
  eyebrow: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: spacing.xs,
  },
  intro: {
    ...typography.body,
    color: colors.muted,
    marginTop: spacing.sm,
  },
  textButton: {
    ...touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  textButtonPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  textButtonLabel: {
    color: colors.primary,
    fontSize: 17,
    fontWeight: '700',
  },
  preferencePanel: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: spacing.md,
    marginTop: spacing.xl,
  },
  preferenceCopy: {
    flexGrow: 1,
    minWidth: 180,
    justifyContent: 'center',
  },
  languageBlock: {
    flexGrow: 1,
    minWidth: 250,
  },
  preferenceLabel: {
    ...typography.caption,
    fontWeight: '700',
    marginBottom: spacing.xs,
  },
  preferenceValue: {
    ...typography.body,
    fontWeight: '700',
  },
  manageRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md, marginTop: spacing.xl },
  primaryButton: { ...touchTarget, justifyContent: 'center', alignItems: 'center', alignSelf: 'flex-start', paddingHorizontal: spacing.lg, borderRadius: 12, backgroundColor: colors.primary },
  primaryButtonText: { color: colors.primaryText, fontSize: 17, fontWeight: '800' },
  disabled: { opacity: 0.5 },
  addForm: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: spacing.lg, gap: spacing.sm, marginTop: spacing.md },
  formLabel: { ...typography.caption, color: colors.text, fontWeight: '800', marginTop: spacing.xs },
  input: { minHeight: 52, borderWidth: 2, borderColor: colors.border, borderRadius: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, ...typography.body, backgroundColor: colors.background, color: colors.text },
  textArea: { minHeight: 96, textAlignVertical: 'top' },
  mutationError: { ...typography.body, color: colors.warningText, backgroundColor: colors.warningBackground, borderRadius: 12, padding: spacing.md, marginTop: spacing.md },
  stateBox: {
    minHeight: 240,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  stateText: {
    ...typography.body,
    color: colors.muted,
  },
  errorBox: {
    marginTop: spacing.xl,
    borderWidth: 2,
    borderColor: colors.warningBorder,
    borderRadius: 16,
    backgroundColor: colors.warningBackground,
    padding: spacing.lg,
  },
  errorTitle: {
    ...typography.subtitle,
    color: colors.warningText,
  },
  errorText: {
    ...typography.body,
    color: colors.warningText,
    marginTop: spacing.sm,
  },
  retryButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    backgroundColor: colors.primary,
    borderRadius: 12,
    marginTop: spacing.md,
  },
  retryText: {
    color: colors.primaryText,
    fontSize: 17,
    fontWeight: '700',
  },
  caseList: {
    marginTop: spacing.xl,
    gap: spacing.md,
  },
  listLabel: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  caseCard: {
    ...touchTarget,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 18,
    padding: spacing.lg,
  },
  caseCardPressed: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceMuted,
  },
  openButton: { ...touchTarget, justifyContent: 'center' },
  caseHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  caseTag: {
    color: colors.blueText,
    backgroundColor: colors.softBlue,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: 8,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
  },
  openLabel: {
    color: colors.primary,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  caseTitle: {
    ...typography.subtitle,
    marginTop: spacing.md,
  },
  caseDescription: {
    ...typography.body,
    color: colors.muted,
    marginTop: spacing.sm,
  },
  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  metric: {
    color: colors.muted,
    backgroundColor: colors.background,
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  latestMetric: {
    color: colors.warningText,
    backgroundColor: colors.warningBackground,
    borderWidth: 1,
    borderColor: colors.warningBorder,
  },
  removeButton: { ...touchTarget, alignSelf: 'flex-start', justifyContent: 'center', marginTop: spacing.sm },
  removeButtonText: { color: colors.warningText, fontSize: 15, fontWeight: '700', textDecorationLine: 'underline' },
  removeConfirm: { backgroundColor: colors.warningBackground, borderRadius: 12, padding: spacing.md, marginTop: spacing.md },
  removeWarning: { ...typography.body, color: colors.warningText, fontWeight: '800' },
  confirmActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  cancelButton: { ...touchTarget, justifyContent: 'center', paddingHorizontal: spacing.md, borderWidth: 2, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface },
  cancelButtonText: { color: colors.text, fontSize: 16, fontWeight: '800' },
  removeConfirmButton: { ...touchTarget, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 12, backgroundColor: colors.warningText },
  removeConfirmText: { color: colors.surface, fontSize: 16, fontWeight: '800' },
});
