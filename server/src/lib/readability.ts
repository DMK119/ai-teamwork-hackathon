function countSyllables(word: string): number {
  const normalized = word
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/e$/, '')
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '');
  if (!normalized) return 0;
  const groups = normalized.match(/[aeiouy]+/g);
  return Math.max(1, groups?.length ?? 1);
}

export function fleschKincaidGrade(text: string): number | null {
  const sentences = text
    .split(/[.!?]+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const words = text.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) ?? [];
  if (sentences.length === 0 || words.length === 0) return null;
  const syllables = words.reduce((total, word) => total + countSyllables(word), 0);
  const grade =
    0.39 * (words.length / sentences.length) +
    11.8 * (syllables / words.length) -
    15.59;
  return Math.round(Math.max(0, grade) * 10) / 10;
}
