import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  apiErrorMessage,
  fetchDocument,
  sourceUrl,
  translateDocument,
} from '../api/client';
import LanguagePicker from '../components/LanguagePicker';
import { languageLabel, uiText } from '../i18n';
import { colors, contentWidth, spacing, touchTarget, typography } from '../theme';
import type {
  ConfirmedDocument,
  Language,
  TranslationRecord,
} from '../types';

function observationLabel(category: string): string {
  return category.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function SourcePair({
  label,
  originalWording,
  explanation,
  claimId,
  sourcePage,
  sourceBlockIds,
  preservedDetails,
  language,
}: {
  label: string;
  originalWording: string;
  explanation: string;
  claimId: string;
  sourcePage: number | null;
  sourceBlockIds: string[];
  preservedDetails?: string[];
  language: Language;
}) {
  return (
    <View style={styles.claimCard}>
      <Text style={styles.claimLabel}>{label}</Text>
      <View style={styles.pair}>
        <View style={styles.pairColumn}>
          <Text style={styles.columnLabel}>
            {uiText(language, 'ORIGINAL WORDING', '原文')}
          </Text>
          <Text selectable style={styles.originalText}>
            {originalWording}
          </Text>
        </View>
        <View style={[styles.pairColumn, styles.explanationColumn]}>
          <Text style={styles.columnLabel}>
            {uiText(language, 'PLAIN-LANGUAGE EXPLANATION', '简明解释')}
          </Text>
          {preservedDetails?.map((detail) => (
            <Text key={detail} selectable style={styles.preservedDetail}>
              {detail}
            </Text>
          ))}
          <Text style={styles.explanationText}>{explanation}</Text>
        </View>
      </View>
      <Text style={styles.sourceReference}>
        {uiText(language, 'Source claim', '来源声明')} {claimId}
        {sourcePage !== null ? ` · ${uiText(language, 'page', '第')} ${sourcePage + 1}` : ''}
        {sourceBlockIds.length > 0 ? ` · ${sourceBlockIds.join(', ')}` : ''}
      </Text>
    </View>
  );
}

export default function DocumentTranslationScreen({
  documentId,
  actorId,
  initialLanguage,
  onBack,
}: {
  documentId: string;
  actorId: string;
  initialLanguage: Language;
  onBack: () => void;
}) {
  const [document, setDocument] = useState<ConfirmedDocument | null>(null);
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const [translations, setTranslations] = useState<Partial<Record<Language, TranslationRecord>>>({});
  const [loadingLanguage, setLoadingLanguage] = useState<Language | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [translationError, setTranslationError] = useState<string | null>(null);

  useEffect(() => {
    fetchDocument(documentId, actorId)
      .then(setDocument)
      .catch((error) =>
        setLoadError(apiErrorMessage(error, 'This confirmed document could not be opened.'))
      );
  }, [actorId, documentId]);

  const loadTranslation = useCallback(
    async (requestedLanguage: Language) => {
      if (translations[requestedLanguage]) return;
      setLoadingLanguage(requestedLanguage);
      setTranslationError(null);
      try {
        const translated = await translateDocument(documentId, requestedLanguage, actorId);
        setTranslations((current) => ({ ...current, [requestedLanguage]: translated }));
      } catch (error) {
        setTranslationError(
          apiErrorMessage(error, 'The explanation could not be created safely. Try again.')
        );
      } finally {
        setLoadingLanguage((current) => (current === requestedLanguage ? null : current));
      }
    },
    [actorId, documentId, translations]
  );

  useEffect(() => {
    if (document) void loadTranslation(language);
  }, [document, language, loadTranslation]);

  const changeLanguage = (nextLanguage: Language) => {
    setLanguage(nextLanguage);
    setTranslationError(null);
  };
  const translation = translations[language];

  if (!document) {
    return (
      <View style={styles.page}>
        <View accessibilityLiveRegion="polite" style={styles.loadingState}>
          {loadError ? (
            <>
              <Text style={styles.errorTitle}>
                {uiText(language, 'Document unavailable', '无法打开文件')}
              </Text>
              <Text style={styles.errorText}>{loadError}</Text>
              <Pressable accessibilityRole="button" onPress={onBack} style={styles.outlineButton}>
                <Text style={styles.outlineButtonText}>
                  {uiText(language, 'Back to resident', '返回住民记录')}
                </Text>
              </Pressable>
            </>
          ) : (
            <>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.loadingText}>
                {uiText(language, 'Opening confirmed source…', '正在打开已确认来源…')}
              </Text>
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <Text style={styles.backText}>
              {uiText(language, '← Back to resident', '← 返回住民记录')}
            </Text>
          </Pressable>

          <Text style={styles.eyebrow}>
            {uiText(language, 'CONFIRMED SOURCE', '已确认来源')} ·{' '}
            {uiText(language, 'REVISION', '修订版')} {document.revision}
          </Text>
          <Text accessibilityRole="header" style={typography.title}>
            {document.originalFilename}
          </Text>
          <Text style={styles.documentMeta}>
            {document.providerAsWritten || 'Provider not recorded'}
            {document.specialtyAsWritten ? ` · ${document.specialtyAsWritten}` : ''}
            {document.documentDateAsWritten ? ` · ${document.documentDateAsWritten}` : ''}
          </Text>

          <View style={styles.sourceHeader}>
            <View style={styles.sourceCopy}>
              <Text style={typography.subtitle}>
                {uiText(language, 'Source-Backed Explanation', '有来源依据的解释')}
              </Text>
            </View>
            <Pressable
              accessibilityRole="link"
              onPress={() => Linking.openURL(sourceUrl(document.sourceFileUrl))}
              style={styles.outlineButton}
            >
              <Text style={styles.outlineButtonText}>
                {uiText(language, 'Open original source ↗', '打开原始来源 ↗')}
              </Text>
            </Pressable>
          </View>

          <View style={styles.languagePanel} testID="document-language-picker">
            <View style={styles.languageCopy}>
              <Text style={styles.panelLabel}>
                {uiText(language, 'EXPLANATION LANGUAGE', '解释语言')}
              </Text>
              <Text style={styles.languageValue}>{languageLabel(language)}</Text>
            </View>
            <LanguagePicker compact value={language} onChange={changeLanguage} />
          </View>

          {translationError ? (
            <View accessibilityLiveRegion="polite" style={styles.errorBox}>
              <Text style={styles.errorTitle}>
                {uiText(language, 'Explanation unavailable', '无法生成解释')}
              </Text>
              <Text style={styles.errorText}>{translationError}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => loadTranslation(language)}
                style={styles.retryButton}
              >
                <Text style={styles.retryText}>{uiText(language, 'Try again', '重试')}</Text>
              </Pressable>
            </View>
          ) : loadingLanguage === language || !translation ? (
            <View accessibilityLiveRegion="polite" style={styles.translationLoading}>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.loadingText}>
                {uiText(language, `Creating the ${languageLabel(language)} explanation…`, '正在生成简体中文解释…')}
              </Text>
            </View>
          ) : (
            <>
              <View style={styles.translationNotice}>
                <Text style={styles.translationNoticeTitle}>
                  {uiText(language, 'Explanation only · Confirm questions with a doctor or pharmacist', '仅供解释 · 问题请向医生或药剂师确认')}
                </Text>
                <Text style={styles.translationNoticeText}>
                  {uiText(language, 'Every section below cites the confirmed claim it came from. No diagnosis or medicine change has been added.', '以下每一部分都标明其已确认的来源。未添加诊断或用药更改建议。')}
                </Text>
              </View>

              <View style={styles.claimList} testID={`translation-${language}`}>
                {translation.content.medications.map((item, index) => (
                  <SourcePair
                    claimId={item.claimId}
                    explanation={item.explanation}
                    key={item.claimId}
                    label={uiText(language, `Medicine ${index + 1}`, `药品 ${index + 1}`)}
                    language={language}
                    originalWording={item.originalWording}
                    preservedDetails={[
                      item.nameAsWritten,
                      item.doseAsWritten,
                      item.frequencyAsWritten,
                    ].filter((value): value is string => Boolean(value))}
                    sourceBlockIds={item.sourceBlockIds}
                    sourcePage={item.sourcePage}
                  />
                ))}
                {translation.content.instructions.map((item, index) => (
                  <SourcePair
                    claimId={item.claimId}
                    explanation={item.explanation}
                    key={item.claimId}
                    label={uiText(language, `Care instruction ${index + 1}`, `照护指示 ${index + 1}`)}
                    language={language}
                    originalWording={item.originalWording}
                    preservedDetails={
                      item.dueDateAsWritten ? [`${uiText(language, 'Due date', '截止日期')}: ${item.dueDateAsWritten}`] : undefined
                    }
                    sourceBlockIds={item.sourceBlockIds}
                    sourcePage={item.sourcePage}
                  />
                ))}
                {translation.content.labResults.map((item, index) => (
                  <SourcePair
                    claimId={item.claimId}
                    explanation={item.explanation}
                    key={item.claimId}
                    label={uiText(language, `Lab result ${index + 1}`, `化验结果 ${index + 1}`)}
                    language={language}
                    originalWording={item.originalWording}
                    preservedDetails={[
                      item.testNameAsWritten,
                      [item.valueAsWritten, item.unitAsWritten].filter(Boolean).join(' '),
                      item.referenceRangeAsWritten
                        ? `Reference range: ${item.referenceRangeAsWritten}`
                        : null,
                      item.collectionDateAsWritten,
                    ].filter((value): value is string => Boolean(value))}
                    sourceBlockIds={item.sourceBlockIds}
                    sourcePage={item.sourcePage}
                  />
                ))}
                {translation.content.observations.map((item, index) => (
                  <SourcePair
                    claimId={item.claimId}
                    explanation={item.explanation}
                    key={item.claimId}
                    label={uiText(language, `${observationLabel(item.category)} observation ${index + 1}`, `观察记录 ${index + 1}`)}
                    language={language}
                    originalWording={item.originalWording}
                    preservedDetails={[
                      [item.valueAsWritten, item.unitAsWritten].filter(Boolean).join(' '),
                      item.observedDateAsWritten,
                    ].filter((value): value is string => Boolean(value))}
                    sourceBlockIds={item.sourceBlockIds}
                    sourcePage={item.sourcePage}
                  />
                ))}
              </View>

              <View style={styles.developmentSignal}>
                <Text style={styles.developmentLabel}>
                  {uiText(language, 'DEVELOPMENT SIGNAL', '开发指标')}
                </Text>
                <Text style={styles.developmentText}>
                  {language === 'en'
                    ? `English readability grade ${translation.readabilityGrade?.toFixed(1) ?? 'not available'} · target 6–7`
                    : '中文不适用英语可读性计算公式。'}
                </Text>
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
  content: { ...contentWidth, maxWidth: 1120 },
  loadingState: {
    flex: 1,
    minHeight: 400,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  loadingText: { ...typography.body, color: colors.muted },
  backButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.lg,
  },
  backText: { color: colors.primary, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  eyebrow: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: spacing.xs,
  },
  documentMeta: { ...typography.body, color: colors.muted, marginTop: spacing.sm },
  sourceHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginTop: spacing.xl,
  },
  sourceCopy: { flex: 1, minWidth: 260 },
  intro: { ...typography.body, color: colors.muted, marginTop: spacing.xs },
  outlineButton: {
    ...touchTarget,
    alignSelf: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 12,
  },
  outlineButtonText: { color: colors.primary, fontSize: 17, fontWeight: '800' },
  languagePanel: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  languageCopy: { flexGrow: 1, minWidth: 190 },
  panelLabel: {
    color: colors.primary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  languageValue: { ...typography.subtitle, marginTop: spacing.xs },
  translationLoading: {
    minHeight: 260,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  translationNotice: {
    backgroundColor: colors.softBlue,
    borderRadius: 14,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  translationNoticeTitle: { ...typography.body, color: colors.blueText, fontWeight: '800' },
  translationNoticeText: { ...typography.body, color: colors.blueText, marginTop: spacing.xs },
  claimList: { gap: spacing.md, marginTop: spacing.lg },
  claimCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: spacing.lg,
  },
  claimLabel: { ...typography.subtitle, marginBottom: spacing.md },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  pairColumn: {
    flexGrow: 1,
    flexBasis: 360,
    minWidth: 250,
    backgroundColor: colors.background,
    borderRadius: 14,
    padding: spacing.md,
  },
  explanationColumn: { backgroundColor: colors.surfaceMuted },
  columnLabel: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  originalText: { ...typography.body, marginTop: spacing.sm },
  preservedDetail: {
    ...typography.body,
    color: colors.primary,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  explanationText: { ...typography.body, marginTop: spacing.sm },
  sourceReference: { ...typography.caption, marginTop: spacing.md },
  developmentSignal: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
    marginTop: spacing.lg,
  },
  developmentLabel: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  developmentText: { ...typography.caption, marginTop: spacing.xs },
  errorBox: {
    backgroundColor: colors.warningBackground,
    borderWidth: 2,
    borderColor: colors.warningBorder,
    borderRadius: 14,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  errorTitle: { ...typography.subtitle, color: colors.warningText },
  errorText: { ...typography.body, color: colors.warningText, marginTop: spacing.xs },
  retryButton: {
    ...touchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: 12,
    backgroundColor: colors.primary,
    marginTop: spacing.md,
  },
  retryText: { color: colors.primaryText, fontSize: 17, fontWeight: '800' },
});
