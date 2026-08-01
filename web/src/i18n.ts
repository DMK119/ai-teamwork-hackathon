import type { Discipline, Language } from './types';

export function uiText(language: Language, english: string, chinese: string): string {
  return language === 'zh-CN' ? chinese : english;
}

const disciplineRoles: Record<Discipline, { en: string; zh: string }> = {
  registered_nurse: { en: 'Registered Nurse', zh: '注册护士' },
  physiotherapy: { en: 'Physiotherapist', zh: '物理治疗师' },
  dietetics: { en: 'Dietitian', zh: '营养师' },
  general_practice: { en: 'GP', zh: '全科医生' },
  pharmacy: { en: 'Pharmacist', zh: '药剂师' },
  coordinator: { en: 'Care Coordinator', zh: '照护协调员' },
};

const disciplineCaseFile: Record<Discipline, { en: string; zh: string }> = {
  registered_nurse: { en: 'Registered Nursing', zh: '注册护理' },
  physiotherapy: { en: 'Physiotherapy', zh: '物理治疗' },
  dietetics: { en: 'Dietetics', zh: '营养照护' },
  general_practice: { en: 'General Practice', zh: '全科医疗' },
  pharmacy: { en: 'Pharmacy', zh: '药剂服务' },
  coordinator: { en: 'Care Coordination', zh: '照护协调' },
};

export function disciplineRoleLabel(language: Language, discipline: Discipline): string {
  const label = disciplineRoles[discipline];
  return language === 'zh-CN' ? label.zh : label.en;
}

export function disciplineCaseFileLabel(
  language: Language,
  discipline: Discipline | null
): string {
  if (!discipline) return uiText(language, 'Resident or caregiver', '住民或照护者');
  const label = disciplineCaseFile[discipline];
  return language === 'zh-CN' ? label.zh : label.en;
}

export function languageLabel(language: Language): string {
  return language === 'zh-CN' ? '简体中文' : 'English';
}

export function formatAppDate(value: string, language: Language): string {
  return new Intl.DateTimeFormat(language === 'zh-CN' ? 'zh-CN' : 'en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

export function formatAppDateTime(value: string, language: Language): string {
  return new Intl.DateTimeFormat(language === 'zh-CN' ? 'zh-CN' : 'en-AU', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

const residentDescriptions: Record<string, string> = {
  'Medication records from multiple disciplines contain questions to reconcile.':
    '不同专业的用药记录中有需要核对的问题。',
  'Prefers Simplified Chinese explanations while medicine wording stays unchanged.':
    '希望使用简体中文解释，同时保留药品原文。',
  'A past-due follow-up is not reflected in the later care record.':
    '后续照护记录中未体现一项已逾期的随访。',
  'A low-quality label has a dose that must be checked before confirmation.':
    '一张低清晰度标签上的剂量必须在确认前核对。',
};

export function residentDescription(language: Language, description: string): string {
  return language === 'zh-CN' ? residentDescriptions[description] ?? description : description;
}
