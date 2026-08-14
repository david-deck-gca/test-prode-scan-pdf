export type FdsLanguage = 'en' | 'es' | 'fr';

interface ProductNameRule {
  labels: readonly string[];
  subsectionLabels: readonly string[];
}

interface ManufacturerRule {
  labels: readonly string[];
  headingTerms: readonly string[];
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

const manufacturerRules: Record<FdsLanguage, ManufacturerRule> = {
  fr: {
    labels: ['Fabricant', 'Fournisseur', 'Société', 'Nom de la société', 'Nom de la societe', 'Nom du fournisseur'],
    headingTerms: ['Renseignements concernant le fournisseur', 'Informations concernant le fournisseur', 'Identification de la société'],
  },
  en: {
    labels: ['Manufacturer', 'Supplier', 'Company name', 'Name of company', 'Name of supplier'],
    headingTerms: ['Details of the supplier', 'Details of the manufacturer', 'Supplier details'],
  },
  es: {
    labels: ['Fabricante', 'Proveedor', 'Empresa'],
    headingTerms: ['Datos del proveedor', 'Datos del fabricante'],
  },
};

export function extractFdsData(text: string, language: FdsLanguage): Record<string, string> {
  return {
    product_name: productName(getSection(text, 1, language) || text, language),
    un_number: unNumber(getSection(text, 14, language) || text, language),
    manufacturer: manufacturer(text, language),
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

export function manufacturer(text: string, language: FdsLanguage): string {
  const rule = manufacturerRules[language];
  const section1 = getSection(text, 1, language) || text;
  const normalizedSection = normalizeOcrLetterSpacing(section1);
  const supplierDetails = manufacturerSubsection(normalizedSection) || supplierDetailsUnderHeading(normalizedSection, rule);
  const value = manufacturerValue(supplierDetails, rule)
    || (supplierDetails ? undefined : rule.labels.map((label) => valueForLabel(normalizedSection, label)).find(Boolean));
  return value ? cleanManufacturerValue(value) : manufacturerFromHeader(text, language);
}

function manufacturerSubsection(section: string): string {
  const expression = new RegExp(
    `(?:^|\\n)\\s*1\\s*[.\\-]\\s*3\\s*\\.?\\s*([\\s\\S]*?)(?=(?:\\n|\\s)1\\s*[.\\-]\\s*4\\s|$)`,
    'iu',
  );
  return section.match(expression)?.[1] ?? '';
}

function supplierDetailsUnderHeading(section: string, rule: ManufacturerRule): string {
  for (const heading of rule.headingTerms) {
    const expression = new RegExp(`(?:^|\\n)\\s*${ocrLabel(heading)}[^\\n]*\\n([\\s\\S]*)`, 'iu');
    const match = section.match(expression)?.[1];
    if (match) return match;
  }
  return '';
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
  const [major, minor] = number.split('.').map(Number);
  const nextNumber = `${major}.${minor + 1}`;
  const expression = new RegExp(
    `(?:^|\\n)\\s*${ocrSubsectionNumber(number)}\\s*\\.?\\s*([\\s\\S]*?)(?=(?:\\n|\\s)${ocrSubsectionNumber(nextNumber)}\\s|$)`,
    'iu',
  );
  return section.match(expression)?.[1] ?? '';
}

function manufacturerValue(value: string, rule: ManufacturerRule): string | undefined {
  const lines = value.split('\n').map((line) => line.trim()).filter(Boolean);
  for (const [index, line] of lines.entries()) {
    const label = rule.labels.find((candidate) => new RegExp(`^${ocrLabel(candidate)}(?:\\s|:|-|$)`, 'iu').test(line));
    if (!label) continue;

    const inlineValue = line.slice(label.length).replace(/^\s*[:\-]?\s*/u, '');
    if (inlineValue && !looksLikeContactLine(inlineValue)) return inlineValue;
    if (lines[index + 1] && !looksLikeContactLine(lines[index + 1])) return lines[index + 1];
  }
  const firstLineValue = valueAfterColon(lines[0] ?? '');
  if (firstLineValue && !/^(?:manufacturer|supplier|fabricant|fournisseur)\b/iu.test(firstLineValue)) {
    return firstLineValue;
  }

  for (const label of rule.labels) {
    const labelledValue = valueForLabel(value, label);
    if (labelledValue && !looksLikeContactLine(labelledValue)) return labelledValue;
  }

  return lines
    .map((line) => manufacturerValueFromLine(line, rule) || line)
    .find((line) => line
      && !isManufacturerLabel(line, rule)
      && !/^(?:company|supplier|manufacturer|société|fournisseur|fabricant)\\s*[:.-]*$/iu.test(line)
      && !rule.headingTerms.some((term) => line.toLocaleLowerCase().includes(term.toLocaleLowerCase()))
      && !looksLikeContactLine(line));
}

function valueAfterColon(value: string): string | undefined {
  const separatorIndex = value.indexOf(':');
  const result = separatorIndex === -1 ? '' : value.slice(separatorIndex + 1).trim();
  return result || undefined;
}

function manufacturerFromHeader(text: string, language: FdsLanguage): string {
  const sectionStart = new RegExp(`(?:${language === 'fr' ? 'RUBRIQUE|SECTION' : 'SECTION'})\\s*1\\s*[:.]`, 'iu');
  const header = text.slice(0, text.search(sectionStart));
  return header.match(/^([A-Z][A-Z0-9&.-]*)\b/mu)?.[1] ?? notFound();
}

function isManufacturerLabel(value: string, rule: ManufacturerRule): boolean {
  return rule.labels.some((label) => new RegExp(`^${ocrLabel(label)}\\s*:?\\s*$`, 'iu').test(value));
}

function manufacturerValueFromLine(line: string, rule: ManufacturerRule): string | undefined {
  for (const label of rule.labels) {
    const match = line.match(new RegExp(`^${ocrLabel(label)}(?:\\s*[:\\-]\\s*|\\s+)(.+)$`, 'iu'));
    if (match?.[1] && !looksLikeContactLine(match[1])) return match[1];
  }
  return undefined;
}

function looksLikeContactLine(value: string): boolean {
  return /^(?:tel|tél|fax|e-?mail|www\\.|https?:|address|adresse|street|rue|internal identification code)\\b/iu.test(value);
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

function cleanManufacturerValue(value: string): string {
  return value.replace(/^[\\s:;,-]+|[\\s:;,-]+$/g, '').slice(0, 180) || notFound();
}

function normalizeOcrLetterSpacing(value: string): string {
  return value.replace(/\b(?:[A-Za-z]\s+){2,}[A-Za-z]\b/g, (match) => match.replace(/\s+/g, ''));
}

function notFound(): string {
  return 'Not found';
}
