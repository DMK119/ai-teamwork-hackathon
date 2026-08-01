export const MEDICINE_ALIAS_VERSION = 'care-circle-aliases-v1';

const MEDICINE_ALIASES: Readonly<Record<string, string>> = {
  advil: 'ibuprofen',
  betaloc: 'metoprolol',
  eliquis: 'apixaban',
  glucophage: 'metformin',
  lipitor: 'atorvastatin',
  lopressor: 'metoprolol',
  nurofen: 'ibuprofen',
};

function comparisonKey(value: string): string {
  return value
    .normalize('NFKD')
    .toLocaleLowerCase()
    .replace(/[®™]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizeMedicineName(value: string): string {
  const key = comparisonKey(value);
  return MEDICINE_ALIASES[key] ?? key;
}

export function medicineSourceKey(value: string): string {
  return comparisonKey(value);
}
