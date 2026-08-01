import React, { useEffect, useMemo, useState } from 'react';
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
  askClinicalAgent,
  createClinicalConversation,
  fetchClinicalConversations,
  fetchResident,
} from '../api/client';
import { formatAppDateTime, uiText } from '../i18n';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type {
  ClinicalAnswer,
  ClinicalAudience,
  ClinicalConversation,
  Language,
  Resident,
} from '../types';

const EXAMPLE_QUESTIONS: Record<ClinicalAudience, string[]> = {
  resident: [
    'What did my latest blood test show?',
    'Why does my record say I am taking this medication?',
    'Has my condition changed recently?',
    'Show me my blood pressure over the last month.',
  ],
  family_caregiver: [
    'How has their condition changed this week?',
    'What treatment are they currently receiving?',
    'What did the latest test results show?',
    'Are there any new clinical concerns?',
  ],
  clinical_staff: [
    'Summarise the resident’s condition over the last seven days.',
    'Show abnormal observations and pathology results.',
    'Compare the latest results with the previous three results.',
    'Generate a draft clinical handover.',
  ],
};

function audienceLabel(audience: ClinicalAudience, language: Language): string {
  if (audience === 'clinical_staff') {
    return uiText(language, 'Clinical staff agent', '临床人员助手');
  }
  if (audience === 'family_caregiver') {
    return uiText(language, 'Family and caregiver agent', '家属与照护者助手');
  }
  return uiText(language, 'My care agent', '我的照护助手');
}

function AnswerCard({
  answer,
  language,
  onOpenDocument,
  onFollowUp,
  disabled,
}: {
  answer: ClinicalAnswer;
  language: Language;
  onOpenDocument: (documentId: string) => void;
  onFollowUp: (question: string) => void;
  disabled: boolean;
}) {
  return (
    <View style={styles.answerCard}>
      {answer.urgent && answer.urgentMessage ? (
        <View accessibilityLiveRegion="assertive" style={styles.urgentCard}>
          <Text style={styles.urgentTitle}>
            {uiText(language, 'Urgent health concern', '紧急健康问题')}
          </Text>
          <Text style={styles.urgentText}>{answer.urgentMessage}</Text>
        </View>
      ) : null}
      <Text selectable style={styles.answerSummary}>{answer.summary}</Text>

      <Text style={styles.answerHeading}>
        {uiText(language, 'Found in the resident record', '在住民记录中找到')}
      </Text>
      {answer.recordFindings.length === 0 ? (
        <Text style={styles.mutedText}>
          {uiText(language, 'No supported record finding was available.', '没有可支持的记录信息。')}
        </Text>
      ) : (
        answer.recordFindings.map((finding, index) => (
          <Text selectable key={`${finding}-${index}`} style={styles.bulletText}>
            • {finding}
          </Text>
        ))
      )}

      {answer.table ? (
        <View style={styles.tableBlock}>
          <Text style={styles.answerHeading}>{answer.table.title}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View>
              <View style={[styles.tableRow, styles.tableHeader]}>
                {answer.table.columns.map((column) => (
                  <Text key={column} style={[styles.tableCell, styles.tableHeaderText]}>
                    {column}
                  </Text>
                ))}
              </View>
              {answer.table.rows.map((row, rowIndex) => (
                <View key={`row-${rowIndex}`} style={styles.tableRow}>
                  {answer.table!.columns.map((_, columnIndex) => (
                    <Text key={`cell-${columnIndex}`} selectable style={styles.tableCell}>
                      {row[columnIndex] ?? ''}
                    </Text>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
      ) : null}

      {answer.chart ? (
        <View style={styles.chartBlock}>
          <Text style={styles.answerHeading}>{answer.chart.title}</Text>
          <Text style={styles.mutedText}>{answer.chart.summary}</Text>
          <View
            accessibilityLabel={`${answer.chart.title}. ${answer.chart.summary}`}
            style={styles.chart}
          >
            {answer.chart.points.map((point, index) => {
              const maximum = Math.max(
                1,
                ...answer.chart!.points.map((candidate) => Math.abs(candidate.value))
              );
              const width = `${Math.max(4, (Math.abs(point.value) / maximum) * 100)}%` as `${number}%`;
              return (
                <View key={`${point.label}-${point.series ?? ''}-${index}`} style={styles.chartPoint}>
                  <View style={styles.chartLabels}>
                    <Text style={styles.chartLabel}>{point.label}</Text>
                    <Text style={styles.chartValue}>
                      {point.series ? `${point.series}: ` : ''}{point.value}{point.unit ? ` ${point.unit}` : ''}
                    </Text>
                  </View>
                  <View style={styles.chartTrack}>
                    <View style={[styles.chartBar, { width }]} />
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      <View style={styles.generalBlock}>
        <Text style={styles.answerHeading}>
          {uiText(language, 'General medical information', '一般医疗信息')}
        </Text>
        {answer.generalInformation.length === 0 ? (
          <Text style={styles.mutedText}>
            {uiText(language, 'No general information was added.', '未添加一般信息。')}
          </Text>
        ) : (
          answer.generalInformation.map((item, index) => (
            <Text selectable key={`${item}-${index}`} style={styles.bulletText}>
              • {item}
            </Text>
          ))
        )}
      </View>

      {answer.insufficientData ? (
        <View style={styles.insufficientCard}>
          <Text style={styles.insufficientText}>
            {uiText(
              language,
              'The available record is insufficient for part or all of this answer.',
              '现有记录不足以回答全部或部分问题。'
            )}
          </Text>
        </View>
      ) : null}

      {answer.citations.length > 0 ? (
        <View style={styles.sourceList}>
          <Text style={styles.answerHeading}>{uiText(language, 'Record sources', '记录来源')}</Text>
          {answer.citations.map((citation) => (
            <Pressable
              accessibilityRole="button"
              key={citation.sourceId}
              onPress={() => onOpenDocument(citation.documentId)}
              style={styles.sourceButton}
            >
              <Text style={styles.sourceTitle}>
                {citation.title} · {citation.recordedAt}
              </Text>
              <Text numberOfLines={3} style={styles.sourceExcerpt}>{citation.excerpt}</Text>
              <Text style={styles.sourceLink}>
                {uiText(language, 'Open record entry →', '打开记录条目 →')}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {answer.followUpPrompts.length > 0 ? (
        <View style={styles.followUps}>
          <Text style={styles.answerHeading}>{uiText(language, 'Ask a follow-up', '继续提问')}</Text>
          {answer.followUpPrompts.map((prompt) => (
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              key={prompt}
              onPress={() => onFollowUp(prompt)}
              style={[styles.promptButton, disabled && styles.disabled]}
            >
              <Text style={styles.promptText}>{prompt}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export default function ClinicalChatScreen({
  residentId,
  actorId,
  preferredLanguage,
  onBack,
  onOpenDocument,
}: {
  residentId: string;
  actorId: string;
  preferredLanguage: Language;
  onBack: () => void;
  onOpenDocument: (documentId: string) => void;
}) {
  const [resident, setResident] = useState<Resident | null>(null);
  const [conversation, setConversation] = useState<ClinicalConversation | null>(null);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      fetchResident(residentId, actorId),
      fetchClinicalConversations(residentId, actorId),
    ])
      .then(async ([loadedResident, conversations]) => {
        const selected = conversations[0] ?? await createClinicalConversation(residentId, actorId);
        if (active) {
          setResident(loadedResident);
          setConversation(selected);
        }
      })
      .catch((requestError) => {
        if (active) {
          setError(apiErrorMessage(requestError, 'The clinical assistant could not be opened.'));
        }
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [actorId, residentId]);

  const examples = useMemo(
    () => EXAMPLE_QUESTIONS[conversation?.audience ?? 'resident'],
    [conversation?.audience]
  );

  const send = async (nextQuestion: string) => {
    const trimmed = nextQuestion.trim();
    if (!trimmed || !conversation || sending) return;
    setSending(true);
    setError(null);
    setQuestion('');
    try {
      setConversation(await askClinicalAgent(conversation.id, trimmed, actorId));
    } catch (requestError) {
      setQuestion(trimmed);
      setError(apiErrorMessage(requestError, 'The assistant could not answer safely.'));
    } finally {
      setSending(false);
    }
  };

  const startNew = async () => {
    setSending(true);
    setError(null);
    try {
      setConversation(await createClinicalConversation(residentId, actorId));
      setQuestion('');
    } catch (requestError) {
      setError(apiErrorMessage(requestError, 'A new conversation could not be started.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <View style={styles.topRow}>
            <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
              <Text style={styles.backText}>{uiText(preferredLanguage, '← Back to record', '← 返回记录')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={sending || loading}
              onPress={startNew}
              style={[styles.newButton, (sending || loading) && styles.disabled]}
            >
              <Text style={styles.newButtonText}>{uiText(preferredLanguage, 'New conversation', '新对话')}</Text>
            </Pressable>
          </View>

          <Text style={styles.eyebrow}>
            {conversation ? audienceLabel(conversation.audience, preferredLanguage) : 'CLINICAL RECORD AGENT'}
          </Text>
          <Text accessibilityRole="header" style={typography.title}>
            {resident?.displayName ?? uiText(preferredLanguage, 'Clinical record assistant', '临床记录助手')}
          </Text>
          <Text style={styles.intro}>
            {uiText(
              preferredLanguage,
              'Ask about the authorised record. Answers retrieve relevant entries first and link back to their sources.',
              '询问已获授权的记录。回答会先检索相关条目，并链接回原始来源。'
            )}
          </Text>
          <View style={styles.boundaryCard}>
            <Text style={styles.boundaryText}>
              {uiText(
                preferredLanguage,
                'This assistant does not diagnose or replace clinical care. Record findings and general medical information are shown separately.',
                '此助手不进行诊断，也不能替代临床照护。记录信息与一般医疗信息会分开显示。'
              )}
            </Text>
          </View>

          {loading ? (
            <View accessibilityLiveRegion="polite" style={styles.loadingBox}>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.mutedText}>{uiText(preferredLanguage, 'Opening secure conversation…', '正在打开安全对话…')}</Text>
            </View>
          ) : (
            <>
              {conversation?.messages.length === 0 ? (
                <View style={styles.examples}>
                  <Text style={styles.answerHeading}>{uiText(preferredLanguage, 'Try asking', '试着提问')}</Text>
                  {examples.map((example) => (
                    <Pressable
                      accessibilityRole="button"
                      key={example}
                      onPress={() => setQuestion(example)}
                      style={styles.promptButton}
                    >
                      <Text style={styles.promptText}>{example}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              <View style={styles.messages} testID="clinical-chat-messages">
                {conversation?.messages.map((message) =>
                  message.role === 'user' ? (
                    <View key={message.id} style={styles.userMessage}>
                      <Text selectable style={styles.userMessageText}>{message.question}</Text>
                      <Text style={styles.messageTime}>{formatAppDateTime(message.createdAt, preferredLanguage)}</Text>
                    </View>
                  ) : message.answer ? (
                    <AnswerCard
                      answer={message.answer}
                      disabled={sending}
                      key={message.id}
                      language={preferredLanguage}
                      onFollowUp={send}
                      onOpenDocument={onOpenDocument}
                    />
                  ) : null
                )}
              </View>

              {sending ? (
                <View accessibilityLiveRegion="polite" style={styles.thinking}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={styles.mutedText}>
                    {uiText(preferredLanguage, 'Retrieving records and preparing a grounded answer…', '正在检索记录并准备有依据的回答…')}
                  </Text>
                </View>
              ) : null}
              {error ? <Text accessibilityLiveRegion="polite" style={styles.errorText}>{error}</Text> : null}

              <View style={styles.composer}>
                <TextInput
                  accessibilityLabel={uiText(preferredLanguage, 'Question about this record', '关于此记录的问题')}
                  editable={!sending}
                  maxLength={4000}
                  multiline
                  onChangeText={setQuestion}
                  placeholder={uiText(preferredLanguage, 'Ask about medicines, tests, symptoms, notes, appointments, or trends…', '询问药物、检查、症状、记录、预约或趋势…')}
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  value={question}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={sending || !question.trim()}
                  onPress={() => send(question)}
                  style={[styles.sendButton, (sending || !question.trim()) && styles.disabled]}
                  testID="send-clinical-question"
                >
                  <Text style={styles.sendButtonText}>{uiText(preferredLanguage, 'Ask agent', '询问助手')}</Text>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  scrollBody: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg },
  content: { ...contentWidth, maxWidth: 980 },
  topRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm },
  backButton: { ...touchTarget, justifyContent: 'center' },
  backText: { color: colors.primary, fontSize: 17, fontWeight: '800' },
  newButton: { ...touchTarget, justifyContent: 'center', paddingHorizontal: spacing.md, borderWidth: 2, borderColor: colors.primary, borderRadius: 12 },
  newButtonText: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  eyebrow: { color: colors.primary, fontSize: 13, lineHeight: 18, fontWeight: '800', letterSpacing: 0.8, marginTop: spacing.lg, marginBottom: spacing.xs, textTransform: 'uppercase' },
  intro: { ...typography.body, color: colors.muted, marginTop: spacing.sm },
  boundaryCard: { backgroundColor: colors.softBlue, borderRadius: 14, padding: spacing.md, marginTop: spacing.md },
  boundaryText: { ...typography.caption, color: colors.blueText, fontWeight: '700' },
  loadingBox: { minHeight: 280, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  examples: { gap: spacing.sm, marginTop: spacing.xl },
  messages: { gap: spacing.lg, marginTop: spacing.xl },
  userMessage: { alignSelf: 'flex-end', maxWidth: 720, backgroundColor: colors.primary, borderRadius: 18, padding: spacing.md },
  userMessageText: { ...typography.body, color: colors.primaryText, fontWeight: '700' },
  messageTime: { color: '#DDEAE5', fontSize: 12, marginTop: spacing.xs },
  answerCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: spacing.lg },
  answerSummary: { ...typography.body, fontWeight: '800' },
  answerHeading: { ...typography.caption, color: colors.primary, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: spacing.md, marginBottom: spacing.xs },
  bulletText: { ...typography.body, marginTop: spacing.xs },
  mutedText: { ...typography.body, color: colors.muted },
  urgentCard: { backgroundColor: colors.warningBackground, borderWidth: 2, borderColor: colors.warningBorder, borderRadius: 14, padding: spacing.md, marginBottom: spacing.md },
  urgentTitle: { ...typography.subtitle, color: colors.warningText },
  urgentText: { ...typography.body, color: colors.warningText, fontWeight: '700', marginTop: spacing.xs },
  generalBlock: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: spacing.md },
  insufficientCard: { backgroundColor: colors.warningBackground, borderRadius: 12, padding: spacing.md, marginTop: spacing.md },
  insufficientText: { ...typography.caption, color: colors.warningText, fontWeight: '700' },
  tableBlock: { marginTop: spacing.md },
  tableRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border },
  tableHeader: { backgroundColor: colors.surfaceMuted },
  tableCell: { width: 220, ...typography.caption, padding: spacing.sm },
  tableHeaderText: { fontWeight: '800', color: colors.primary },
  chartBlock: { marginTop: spacing.md },
  chart: { gap: spacing.sm, marginTop: spacing.sm },
  chartPoint: { gap: spacing.xs },
  chartLabels: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm },
  chartLabel: { ...typography.caption, color: colors.muted },
  chartValue: { ...typography.caption, color: colors.primary, fontWeight: '800' },
  chartTrack: { height: 12, overflow: 'hidden', borderRadius: 999, backgroundColor: colors.surfaceMuted },
  chartBar: { height: 12, borderRadius: 999, backgroundColor: colors.primary },
  sourceList: { marginTop: spacing.md, gap: spacing.sm },
  sourceButton: { backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: spacing.md },
  sourceTitle: { ...typography.caption, color: colors.primary, fontWeight: '800' },
  sourceExcerpt: { ...typography.caption, color: colors.muted, marginTop: spacing.xs },
  sourceLink: { color: colors.primary, fontSize: 15, fontWeight: '800', marginTop: spacing.sm },
  followUps: { gap: spacing.sm, marginTop: spacing.md },
  promptButton: { ...touchTarget, justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.border, borderRadius: 12, paddingHorizontal: spacing.md },
  promptText: { color: colors.primary, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg },
  errorText: { ...typography.body, color: colors.warningText, backgroundColor: colors.warningBackground, borderRadius: 12, padding: spacing.md, marginTop: spacing.md },
  composer: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: spacing.md, marginTop: spacing.lg, gap: spacing.sm },
  input: { minHeight: 110, ...typography.body, color: colors.text, textAlignVertical: 'top', outlineStyle: 'none' } as never,
  sendButton: { ...touchTarget, alignSelf: 'flex-end', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: spacing.lg },
  sendButtonText: { color: colors.primaryText, fontSize: 17, fontWeight: '800' },
  disabled: { opacity: 0.5 },
});
