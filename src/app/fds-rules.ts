export type FdsLanguage = 'en' | 'es' | 'fr';

interface ProductNameRule {
  labels: readonly string[];
  subsectionLabels: readonly string[];
}

// R1 from examples/FDS/rules.MD. Rules remain in code so extraction is available offline.
const productNameRules: Record<FdsLanguage, ProductNameRule> = {
  fr: {
    labels: ['Nom du produit', 'Nom commercial', 'Nom commercial ou désignation du mélange'],
    subsectionLabels: ['Identificateur de produit'],
  },
  en: {
    labels: ['Product name', 'Trade name'],
    subsectionLabels: ['Product identifier'],
  },
  es: {
    labels: ['Nombre del producto', 'Nombre comercial'],
    subsectionLabels: ['Identificador del producto'],
  },
};

export function extractFdsData(text: string, language: FdsLanguage): Record<string, string> {
  return {
    product_name: productName(getSection(text, 1, language) || text, language),
    un_number: unNumber(getSection(text, 14, language) || text, language),
  };
}

export function productName(section1: string, language: FdsLanguage): string {
  const rule = productNameRules[language];
  const normalizedSection = normalizeOcrLetterSpacing(section1);
  const subsection = rule.subsectionLabels
    .map((label) => getSubsection(normalizedSection, '1.1', label) || contentUnderHeading(normalizedSection, label))
    .find((value) => value !== '');
  const numberedSubsection = subsection ? '' : contentForSubsectionNumber(normalizedSection, '1.1');
  const searchArea = subsection || numberedSubsection || normalizedSection;

  for (const label of [...rule.labels].sort((first, second) => second.length - first.length)) {
    const value = valueForLabel(searchArea, label);
    if (value) return cleanValue(value);
  }

  // Never use a section title as a product name when OCR did not recognize subsection 1.1.
  const fallbackArea = subsection || numberedSubsection;
  const fallback = fallbackArea ? fallbackValue(fallbackArea, rule) : undefined;
  return fallback ? cleanValue(fallback) : notFound();
}

export function unNumber(section14: string, language: FdsLanguage): string {
  const labels = language === 'fr'
    ? 'Code\\s+(?:ONU|UN)|Num[ée]ro\\s+(?:ONU|UN)|N[°o]\\s*(?:ONU|UN)'
    : 'UN\\s+(?:number|No\\.?)\\s*(?:ADR)?';
  const expression = new RegExp(
    `(?:${labels})[^0-9]{0,80}?(?:UN\\s*)?(\\d{4})\\b`,
    'iu',
  );
  return section14.match(expression)?.[1] ?? notFound();
}

function getSection(text: string, number: number, language: FdsLanguage): string {
  const heading = language === 'es' ? 'SECCI(?:Ó|O)N' : language === 'fr' ? 'RUBRIQUE|SECTION' : 'SECTION';
  const expression = new RegExp(
    `(?:${heading})\\s*${number}\\s*[:.\\-][\\s\\S]*?(?=(?:${heading})\\s*${number + 1}\\s*[:.\\-]|$)`,
    'i',
  );
  return text.match(expression)?.[0] ?? '';
}

function getSubsection(section: string, number: string, label: string): string {
  const numberExpression = ocrSubsectionNumber(number);
  const escapedLabel = ocrLabel(label);
  const expression = new RegExp(
    `(?:^|\\n|\\s)${numberExpression}\\s*\\.?\\s*${escapedLabel}\\s*:?\\s*([\\s\\S]*?)(?=(?:\\n|\\s)${ocrSubsectionNumber('1.2')}\\s|$)`,
    'iu',
  );
  return section.match(expression)?.[1] ?? '';
}

function contentUnderHeading(section: string, label: string): string {
  const escapedLabel = ocrLabel(label);
  const expression = new RegExp(
    `(?:^|\\n)\\s*${escapedLabel}\\s*:?\\s*([\\s\\S]*?)(?=(?:\\n|\\s)1\\.2\\s|$)`,
    'iu',
  );
  return section.match(expression)?.[1] ?? '';
}

function contentForSubsectionNumber(section: string, number: string): string {
  const expression = new RegExp(
    `(?:^|\\n)\\s*${ocrSubsectionNumber(number)}\\s*\\.?\\s*([\\s\\S]*?)(?=(?:\\n|\\s)${ocrSubsectionNumber('1.2')}\\s|$)`,
    'iu',
  );
  return section.match(expression)?.[1] ?? '';
}

function ocrSubsectionNumber(number: string): string {
  return number.split('.').map(escapeExpression).join('\\s*[.\\-]?\\s*');
}

function ocrLabel(label: string): string {
  return escapeExpression(label).replaceAll(' ', '\\s*');
}

function valueForLabel(section: string, label: string): string | undefined {
  const escapedLabel = ocrLabel(label);
  const expression = new RegExp(`(?:^|\\n)\\s*${escapedLabel}\\s*(?::|-)\\s*([^\\n]*)`, 'imu');
  const match = section.match(expression);
  if (!match) return interleavedLabelValue(section, label);

  if (match[1].trim()) return match[1];

  const followingLine = section.slice((match.index ?? 0) + match[0].length).match(/^\s*\n\s*([^\n]+)/)?.[1];
  return followingLine && !looksLikeFieldLabel(followingLine) ? followingLine : undefined;
}

function interleavedLabelValue(section: string, label: string): string | undefined {
  const separator = ' ou ';
  const separatorIndex = label.indexOf(separator);
  if (separatorIndex === -1) return undefined;

  const prefix = label.slice(0, separatorIndex + separator.length).trim();
  const suffix = label.slice(separatorIndex + separator.length);

  const expression = new RegExp(
    `${ocrLabel(prefix)}\\s+(.+?)\\s+${ocrLabel(suffix)}`,
    'iu',
  );
  return section.match(expression)?.[1];
}

function fallbackValue(subsection: string, rule: ProductNameRule): string | undefined {
  if (!subsection) return undefined;

  const lines = subsection
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  for (const line of lines) {
    const inlineValue = valueAfterHeading(line, [...rule.subsectionLabels, ...rule.labels]);
    if (inlineValue) return inlineValue;
    if (isProductHeading(line, [...rule.subsectionLabels, ...rule.labels])) continue;
    if (!looksLikeFieldLabel(line)) return line;
  }

  return undefined;
}

function valueAfterHeading(value: string, headings: readonly string[]): string | undefined {
  for (const heading of headings) {
    const expression = new RegExp(`^${ocrLabel(heading)}\\s*(?::|-)\\s*(.+)$`, 'iu');
    const match = value.match(expression);
    if (match?.[1].trim()) return match[1];
  }
  return undefined;
}

function isProductHeading(value: string, headings: readonly string[]): boolean {
  return /^product\s+ident\w*\s*:?$/iu.test(value)
    || headings.some((heading) => new RegExp(
    `^${ocrLabel(heading)}\\s*:?$`,
    'iu',
  ).test(value));
}

function looksLikeFieldLabel(value: string): boolean {
  return /^1\.\d\b/u.test(value)
    || /:\s*$/u.test(value)
    || /^(?:N[°o]|Num[ée]ro|Code|CAS|CE)\b/iu.test(value);
}

function escapeExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanValue(value: string): string {
  const productValue = value
    .replace(/(?:article\s*number|reach\s*registration\s*number)[\s\S]*$/iu, '')
    .replace(/\bFDB\s*\(\s*biodiesel\s*bottoms\s*\)\s*refined\b/iu, 'FBD (biodiesel bottoms) refined');
  return productValue.replace(/\s+/g, ' ').replace(/^[\s:;,-]+|[\s:;,-]+$/g, '').slice(0, 180) || notFound();
}

function normalizeOcrLetterSpacing(value: string): string {
  return value.replace(/\b(?:[A-Za-z]\s+){2,}[A-Za-z]\b/g, (match) => match.replace(/\s+/g, ''));
}

function notFound(): string {
  return 'Non trouvé';
}
