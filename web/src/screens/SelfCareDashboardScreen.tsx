import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  apiErrorMessage,
  createResident,
  fetchResidents,
  removeResident,
} from '../api/client';
import LanguagePicker from '../components/LanguagePicker';
import { formatAppDate, uiText } from '../i18n';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type { CareSession, Language, Resident } from '../types';

export default function SelfCareDashboardScreen({
  session,
  preferredLanguage,
  onChangeLanguage,
  onReset,
  onOpenResident,
  onOpenChat,
  onAddDocument,
}: {
  session: CareSession;
  preferredLanguage: Language;
  onChangeLanguage: (language: Language) => void;
  onReset: () => void;
  onOpenResident: (resident: Resident) => void;
  onOpenChat: (resident: Resident) => void;
  onAddDocument: (resident: Resident) => void;
}) {
  const [residents, setResidents] = useState<Resident[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [pendingRemovalId, setPendingRemovalId] = useState<string | null>(null);

  const load = useCallback(() => {
    setResidents(null);
    setError(null);
    fetchResidents(session.actorId)
      .then(setResidents)
      .catch((requestError) => {
        setResidents([]);
        setError(apiErrorMessage(requestError, 'Your care dashboard could not be loaded.'));
      });
  }, [session.actorId]);

  useEffect(load, [load]);

  const ownRecord = residents?.find((resident) => resident.relationshipLabel === 'My record') ?? residents?.[0];
  const family = residents?.filter((resident) => resident.id !== ownRecord?.id) ?? [];

  const addFamilyMember = async () => {
    if (!name.trim() || !location.trim()) return;
    setSaving(true);
    setMutationError(null);
    try {
      const resident = await createResident(
        {
          displayName: name.trim(),
          description: description.trim(),
          preferredLanguage,
          roomLabel: location.trim(),
          nextConferenceAt: null,
          relationshipLabel: 'Family member',
        },
        session.actorId
      );
      setResidents((current) => current ? [...current, resident] : [resident]);
      setName('');
      setLocation('');
      setDescription('');
      setShowAdd(false);
    } catch (requestError) {
      setMutationError(apiErrorMessage(requestError, 'The family member could not be added.'));
    } finally {
      setSaving(false);
    }
  };

  const removeFamilyMember = async (residentId: string) => {
    setMutationError(null);
    try {
      await removeResident(residentId, session.actorId);
      setResidents((current) => current?.filter((resident) => resident.id !== residentId) ?? []);
      setPendingRemovalId(null);
    } catch (requestError) {
      setMutationError(apiErrorMessage(requestError, 'The family member could not be removed.'));
    }
  };

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <View style={styles.topRow}>
            <View style={styles.headingCopy}>
              <Text style={styles.eyebrow}>{uiText(preferredLanguage, 'MY CARE WORKSPACE', '我的照护工作区')}</Text>
              <Text accessibilityRole="header" style={typography.title}>
                {uiText(preferredLanguage, 'My care dashboard', '我的照护仪表板')}
              </Text>
              <Text style={styles.intro}>
                {uiText(
                  preferredLanguage,
                  'A personal view of your record, questions, documents, and the family members you support.',
                  '集中查看您自己的记录、问题、文件以及您支持的家人。'
                )}
              </Text>
            </View>
            <Pressable accessibilityRole="button" onPress={onReset} style={styles.outlineButton}>
              <Text style={styles.outlineButtonText}>{uiText(preferredLanguage, 'Change setup', '更改设置')}</Text>
            </Pressable>
          </View>

          <View style={styles.languageCard}>
            <Text style={styles.cardLabel}>{uiText(preferredLanguage, 'Explanation language', '解释语言')}</Text>
            <LanguagePicker compact value={preferredLanguage} onChange={onChangeLanguage} />
          </View>

          {residents === null ? (
            <View accessibilityLiveRegion="polite" style={styles.loading}>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.muted}>{uiText(preferredLanguage, 'Loading your dashboard…', '正在加载您的仪表板…')}</Text>
            </View>
          ) : error ? (
            <View style={styles.errorCard}>
              <Text style={styles.errorTitle}>{uiText(preferredLanguage, 'Dashboard unavailable', '仪表板不可用')}</Text>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={load} style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>{uiText(preferredLanguage, 'Try again', '重试')}</Text>
              </Pressable>
            </View>
          ) : ownRecord ? (
            <>
              <View style={styles.heroCard} testID="self-care-dashboard">
                <View style={styles.heroHeading}>
                  <View style={styles.headingCopy}>
                    <Text style={styles.cardLabel}>{uiText(preferredLanguage, 'MY RECORD', '我的记录')}</Text>
                    <Text style={styles.heroName}>{ownRecord.displayName}</Text>
                    <Text style={styles.muted}>{ownRecord.roomLabel}</Text>
                  </View>
                  <Text style={styles.updatedTag}>
                    {uiText(preferredLanguage, 'Updated', '更新于')} {formatAppDate(ownRecord.updatedAt, preferredLanguage)}
                  </Text>
                </View>
                <View style={styles.metrics}>
                  <View style={styles.metricCard}>
                    <Text style={styles.metricValue}>{ownRecord.documentCount}</Text>
                    <Text style={styles.metricLabel}>{uiText(preferredLanguage, 'Confirmed records', '已确认记录')}</Text>
                  </View>
                  <View style={styles.metricCard}>
                    <Text style={styles.metricValue}>{ownRecord.medicationCount}</Text>
                    <Text style={styles.metricLabel}>{uiText(preferredLanguage, 'Medicines documented', '已记录药品')}</Text>
                  </View>
                  <View style={[styles.metricCard, ownRecord.openFlagCount > 0 && styles.warningMetric]}>
                    <Text style={styles.metricValue}>{ownRecord.openFlagCount}</Text>
                    <Text style={styles.metricLabel}>{uiText(preferredLanguage, 'Questions to confirm', '待确认问题')}</Text>
                  </View>
                </View>
                <View style={styles.actions}>
                  <Pressable accessibilityRole="button" onPress={() => onOpenChat(ownRecord)} style={styles.primaryButton} testID="self-ask-agent">
                    <Text style={styles.primaryButtonText}>{uiText(preferredLanguage, 'Ask my care agent', '询问我的照护助手')}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => onOpenResident(ownRecord)} style={styles.outlineButton}>
                    <Text style={styles.outlineButtonText}>{uiText(preferredLanguage, 'Open full record', '打开完整记录')}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => onAddDocument(ownRecord)} style={styles.textButton}>
                    <Text style={styles.textButtonText}>{uiText(preferredLanguage, 'Add care paperwork', '添加照护文件')}</Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.sectionHeading}>
                <View style={styles.headingCopy}>
                  <Text accessibilityRole="header" style={typography.subtitle}>
                    {uiText(preferredLanguage, 'Family care circle', '家庭照护圈')}
                  </Text>
                  <Text style={styles.intro}>
                    {uiText(preferredLanguage, 'Records you are authorised to help manage.', '您获授权协助管理的记录。')}
                  </Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => setShowAdd((current) => !current)} style={styles.outlineButton} testID="add-family-member">
                  <Text style={styles.outlineButtonText}>{showAdd ? uiText(preferredLanguage, 'Cancel', '取消') : uiText(preferredLanguage, 'Add family member', '添加家人')}</Text>
                </Pressable>
              </View>

              {showAdd ? (
                <View style={styles.addForm}>
                  <Text style={styles.cardLabel}>{uiText(preferredLanguage, 'Name', '姓名')}</Text>
                  <TextInput accessibilityLabel={uiText(preferredLanguage, 'Family member name', '家人姓名')} onChangeText={setName} placeholder="e.g. Joan Lewis" placeholderTextColor={colors.muted} style={styles.input} value={name} />
                  <Text style={styles.cardLabel}>{uiText(preferredLanguage, 'Location or record label', '位置或记录标签')}</Text>
                  <TextInput accessibilityLabel={uiText(preferredLanguage, 'Location or record label', '位置或记录标签')} onChangeText={setLocation} placeholder="e.g. Home care" placeholderTextColor={colors.muted} style={styles.input} value={location} />
                  <Text style={styles.cardLabel}>{uiText(preferredLanguage, 'Care context (optional)', '照护背景（可选）')}</Text>
                  <TextInput accessibilityLabel={uiText(preferredLanguage, 'Care context', '照护背景')} multiline onChangeText={setDescription} placeholder={uiText(preferredLanguage, 'A short note about their care', '关于其照护的简短说明')} placeholderTextColor={colors.muted} style={[styles.input, styles.textArea]} value={description} />
                  <Pressable accessibilityRole="button" disabled={saving || !name.trim() || !location.trim()} onPress={addFamilyMember} style={[styles.primaryButton, (saving || !name.trim() || !location.trim()) && styles.disabled]}>
                    {saving ? <ActivityIndicator color={colors.primaryText} /> : <Text style={styles.primaryButtonText}>{uiText(preferredLanguage, 'Save family member', '保存家人')}</Text>}
                  </Pressable>
                </View>
              ) : null}
              {mutationError ? <Text accessibilityLiveRegion="polite" style={styles.mutationError}>{mutationError}</Text> : null}

              {family.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>{uiText(preferredLanguage, 'No family records added yet', '尚未添加家人记录')}</Text>
                  <Text style={styles.muted}>{uiText(preferredLanguage, 'Add someone only when you are authorised to view and help manage their records.', '仅在您获授权查看和协助管理记录时添加家人。')}</Text>
                </View>
              ) : (
                <View style={styles.familyGrid}>
                  {family.map((resident) => (
                    <View key={resident.id} style={styles.familyCard}>
                      <Text style={styles.cardLabel}>{resident.relationshipLabel}</Text>
                      <Text style={styles.familyName}>{resident.displayName}</Text>
                      <Text style={styles.muted}>{resident.roomLabel}</Text>
                      <Text style={styles.familyStats}>{resident.documentCount} {uiText(preferredLanguage, 'records', '条记录')} · {resident.openFlagCount} {uiText(preferredLanguage, 'questions', '个问题')}</Text>
                      <View style={styles.actions}>
                        <Pressable accessibilityRole="button" onPress={() => onOpenResident(resident)} style={styles.outlineButton} testID={`resident-card-${resident.id}`}>
                          <Text style={styles.outlineButtonText}>{uiText(preferredLanguage, 'Open record', '打开记录')}</Text>
                        </Pressable>
                        <Pressable accessibilityRole="button" onPress={() => onOpenChat(resident)} style={styles.textButton} testID={`family-agent-${resident.id}`}>
                          <Text style={styles.textButtonText}>{uiText(preferredLanguage, 'Ask agent', '询问助手')}</Text>
                        </Pressable>
                      </View>
                      {pendingRemovalId === resident.id ? (
                        <View style={styles.removeConfirm}>
                          <Text style={styles.errorText}>{uiText(preferredLanguage, `Remove ${resident.displayName} from your care circle?`, `从照护圈移除 ${resident.displayName}？`)}</Text>
                          <View style={styles.actions}>
                            <Pressable accessibilityRole="button" onPress={() => setPendingRemovalId(null)} style={styles.outlineButton}><Text style={styles.outlineButtonText}>{uiText(preferredLanguage, 'Keep', '保留')}</Text></Pressable>
                            <Pressable accessibilityRole="button" onPress={() => removeFamilyMember(resident.id)} style={styles.removeButton}><Text style={styles.removeButtonText}>{uiText(preferredLanguage, 'Remove access', '移除访问权限')}</Text></Pressable>
                          </View>
                        </View>
                      ) : (
                        <Pressable accessibilityRole="button" onPress={() => setPendingRemovalId(resident.id)} style={styles.removeLink}>
                          <Text style={styles.removeLinkText}>{uiText(preferredLanguage, 'Remove from care circle', '从照护圈移除')}</Text>
                        </Pressable>
                      )}
                    </View>
                  ))}
                </View>
              )}
            </>
          ) : (
            <View style={styles.errorCard}>
              <Text style={styles.errorTitle}>{uiText(preferredLanguage, 'Your record is not linked', '您的记录尚未关联')}</Text>
              <Text style={styles.errorText}>{uiText(preferredLanguage, 'Ask an administrator to restore access to your personal care record.', '请管理员恢复您个人照护记录的访问权限。')}</Text>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  scrollBody: { paddingHorizontal: spacing.lg, paddingVertical: spacing.xl },
  content: { ...contentWidth, maxWidth: 1040 },
  topRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md },
  headingCopy: { flex: 1, minWidth: 240 },
  eyebrow: { color: colors.primary, fontSize: 13, lineHeight: 18, fontWeight: '800', letterSpacing: 0.9, marginBottom: spacing.xs },
  intro: { ...typography.body, color: colors.muted, marginTop: spacing.xs },
  languageCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: spacing.md, marginTop: spacing.lg },
  cardLabel: { color: colors.primary, fontSize: 12, lineHeight: 17, fontWeight: '800', letterSpacing: 0.7, textTransform: 'uppercase', marginBottom: spacing.xs },
  loading: { minHeight: 320, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  muted: { ...typography.body, color: colors.muted },
  heroCard: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.primary, borderRadius: 22, padding: spacing.xl, marginTop: spacing.xl },
  heroHeading: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md },
  heroName: { ...typography.title },
  updatedTag: { color: colors.blueText, backgroundColor: colors.softBlue, borderRadius: 999, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 14, fontWeight: '800' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.lg },
  metricCard: { flexGrow: 1, minWidth: 160, backgroundColor: colors.surfaceMuted, borderRadius: 14, padding: spacing.md },
  warningMetric: { backgroundColor: colors.warningBackground },
  metricValue: { color: colors.primary, fontSize: 30, lineHeight: 36, fontWeight: '800' },
  metricLabel: { ...typography.caption, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  primaryButton: { ...touchTarget, justifyContent: 'center', alignItems: 'center', alignSelf: 'flex-start', paddingHorizontal: spacing.lg, backgroundColor: colors.primary, borderRadius: 12 },
  primaryButtonText: { color: colors.primaryText, fontSize: 17, fontWeight: '800' },
  outlineButton: { ...touchTarget, justifyContent: 'center', alignItems: 'center', alignSelf: 'flex-start', paddingHorizontal: spacing.md, borderWidth: 2, borderColor: colors.primary, borderRadius: 12, backgroundColor: colors.surface },
  outlineButtonText: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  textButton: { ...touchTarget, justifyContent: 'center', paddingHorizontal: spacing.sm },
  textButtonText: { color: colors.primary, fontSize: 16, fontWeight: '800', textDecorationLine: 'underline' },
  sectionHeading: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md, marginTop: spacing.xxl },
  addForm: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: spacing.lg, gap: spacing.sm, marginTop: spacing.md },
  input: { minHeight: 52, ...typography.body, color: colors.text, backgroundColor: colors.background, borderWidth: 2, borderColor: colors.border, borderRadius: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  textArea: { minHeight: 96, textAlignVertical: 'top' },
  disabled: { opacity: 0.5 },
  mutationError: { ...typography.body, color: colors.warningText, backgroundColor: colors.warningBackground, borderRadius: 12, padding: spacing.md, marginTop: spacing.md },
  emptyCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: spacing.lg, marginTop: spacing.md },
  emptyTitle: { ...typography.subtitle, marginBottom: spacing.xs },
  familyGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.md },
  familyCard: { flexGrow: 1, flexBasis: 300, maxWidth: 500, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: spacing.lg },
  familyName: { ...typography.subtitle },
  familyStats: { ...typography.caption, fontWeight: '700', marginTop: spacing.md },
  removeLink: { ...touchTarget, justifyContent: 'center', alignSelf: 'flex-start', marginTop: spacing.sm },
  removeLinkText: { color: colors.warningText, fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
  removeConfirm: { backgroundColor: colors.warningBackground, borderRadius: 12, padding: spacing.md, marginTop: spacing.md },
  removeButton: { ...touchTarget, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 12, backgroundColor: colors.warningText },
  removeButtonText: { color: colors.surface, fontSize: 16, fontWeight: '800' },
  errorCard: { backgroundColor: colors.warningBackground, borderWidth: 2, borderColor: colors.warningBorder, borderRadius: 18, padding: spacing.lg, marginTop: spacing.xl },
  errorTitle: { ...typography.subtitle, color: colors.warningText },
  errorText: { ...typography.body, color: colors.warningText, marginTop: spacing.xs },
});
