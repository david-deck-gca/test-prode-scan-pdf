import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadFdsRules, type FdsLanguage, type FdsRulesModule } from './fds-rules';

interface TestCase {
  file: string;
  key: string;
  expectedValue?: string;
  expectedValues?: string[];
}

const fixturesDirectory = resolve(process.cwd(), 'examples', 'FDS');

let fdsModule: FdsRulesModule;
const testRulesPath = resolve(process.cwd(), 'public', 'assets', 'fds', 'rules.js');

beforeAll(async () => {
  const code = await readFile(testRulesPath, 'utf8');
  const testUrl = `file://${testRulesPath.replace(/\\/g, '/')}`;

  const fn = new Function(code);
  fn();
  fdsModule = (globalThis as unknown as { FdsRules: FdsRulesModule }).FdsRules;

  loadFdsRules(Promise.resolve(fdsModule));
});

describe('FDS rules', async () => {
  let rules: string;

  beforeAll(async () => {
    rules = await readText('rules.MD');
  });

  it('documents the extraction rules', () => {
    expect(rules).toMatch(/key:\s*product_name/u);
    expect(rules).toMatch(/key:\s*un_number/u);
    expect(rules).toMatch(/key:\s*hazard_statements/u);
    expect(rules).toMatch(/key:\s*precautionary_statements/u);
    expect(rules).toMatch(/language:\s*fr/u);
    expect(rules).toMatch(/language:\s*en/u);
    expect(rules).toMatch(/language:\s*es/u);
    expect(rules).toMatch(/Nom du produit/u);
    expect(rules).toMatch(/Code ONU/u);
    expect(rules).toMatch(/H\\d\{3\}/u);
    expect(rules).toMatch(/P\\d\{3\}/u);
  });

  it.each([
    ['fr', 'RUBRIQUE 1\n1.1 Identificateur de produit\nNom du produit : Produit FR\n1.2 Utilisations', 'Produit FR'],
    ['fr', 'RUBRIQUE 1\n1.1 Identificateur de produit\nNom commercial : Commerce FR\n1.2 Utilisations', 'Commerce FR'],
    ['fr', 'RUBRIQUE 1\n1.1 Identificateur de produit\nNom commercial ou désignation du mélange : Mélange FR\n1.2 Utilisations', 'Mélange FR'],
    ['en', 'Section 1\n1.1 Product identifier\nTrade name: Trade EN\n1.2 Uses', 'Trade EN'],
    ['en', '1\nProduct identifier\nFallback EN\n1.2 Uses', 'Fallback EN'],
    ['en', 'SECTION 1\n1.1 P r o d u c t i d e n t i f i e r\nFBD (biodiesel bottoms) refined\n1.2 Uses', 'FBD (biodiesel bottoms) refined'],
    ['en', 'SECTION 1\n1.1 P r o d u c t i d e n t i f i e r\nFDB ( biodieselbottoms ) refinedArticlenumber : NotapplicableREACHregistrationnumber : Notapplicable\n1.2 Uses', 'FBD (biodiesel bottoms) refined'],
    ['en', 'SECTION 1\n1.1 Product identifer\nOCR fallback EN\n1.2 Uses', 'OCR fallback EN'],
    ['en', 'SECTION 1 Identification of the substance\n11 Product identifer\nOCR number fallback EN\n12 Uses', 'OCR number fallback EN'],
    ['en', 'SECTION1:\nIdentification of the substance/mixture and of the company/undertaking\n1.1Productidentifier\nTradename:FDB(biodieselbottoms)refined', 'FBD (biodiesel bottoms) refined'],
  ] as const)('extracts product_name from the documented path', (language, text, expectedValue) => {
    expect(fdsModule.extractFdsData(text, language)['product_name']).toBe(expectedValue);
  });

  it.each([
    ['fr', 'RUBRIQUE 14 : Informations relatives au transport\nCode ONU : 1203\n14.2', '1203'],
    ['en', 'SECTION 14: Transport information\nUN number ADR: UN 3264\n14.2', '3264'],
  ] as const)('extracts un_number from the documented path', (language, text, expectedValue) => {
    expect(fdsModule.extractFdsData(text, language)['un_number']).toBe(expectedValue);
  });

  it.each([
    ['fr', 'RUBRIQUE 2\nH225 Liquide et vapeurs très inflammables.\nH319 Provoque une sévère irritation des yeux.\nH336 Peut provoquer somnolence ou vertiges.', ['H225', 'H319', 'H336']],
    ['en', 'SECTION 2\nH302 Harmful if swallowed.\nH319 Causes serious eye irritation.\nH317 May cause an allergic skin reaction.', ['H302', 'H319', 'H317']],
    ['en', 'SECTION 2\nNo hazard codes here.', []],
  ] as const)('extracts hazard_statements from section 2', (language, text, expectedValue) => {
    expect(fdsModule.extractFdsData(text, language)['hazard_statements']).toEqual(expectedValue);
  });

  it.each([
    ['fr', 'RUBRIQUE 2\nP210 Tenir à l\'écart de la chaleur.\nP233 Maintenir le récipient fermé de manière étanche.', ['P210', 'P233']],
    ['en', 'SECTION 2\nP201 Obtain special instructions before use.\nP261 Avoid breathing dust/fume/gas/mist.\nP280 Wear protective gloves/protective clothing.\nP308+P313 IF exposed or concerned: Get medical advice/attention.', ['P201', 'P261', 'P280', 'P308+P313']],
    ['en', 'SECTION 2\nNo precautionary codes here.', []],
  ] as const)('extracts precautionary_statements from section 2', (language, text, expectedValue) => {
    expect(fdsModule.extractFdsData(text, language)['precautionary_statements']).toEqual(expectedValue);
  });

  const testCases = await readText('tests.MD').then(parseTestCases);

  for (const testCase of testCases) {
    const language = languageForFixture(testCase.file);
    if (!language) {
      it.skip(`${testCase.file} has an unsupported fixture language`, () => undefined);
      continue;
    }

    it(`${testCase.file} extracts ${testCase.key}`, async () => {
      const text = testCase.file === 'en/72941.pdf'
        ? await readText('en/72941.ocr.txt')
        : await extractPdfText(testCase.file);
      const result = fdsModule.extractFdsData(text, language);
      if (testCase.expectedValues !== undefined) {
        expect(result[testCase.key]).toEqual(testCase.expectedValues);
      } else {
        expect(result[testCase.key]).toBe(testCase.expectedValue);
      }
    }, 30_000);
  }
});

function languageForFixture(path: string): FdsLanguage | undefined {
  const language = path.split('/')[0];
  return language === 'en' || language === 'es' || language === 'fr' ? language : undefined;
}

function parseTestCases(markdown: string): TestCase[] {
  const testCases: TestCase[] = [];
  const lines = markdown.split(/\r?\n/u);

  let currentFile = '';
  let currentKey = '';
  let currentValues: string[] = [];
  let inValuesBlock = false;

  function flushKey() {
    if (!currentFile || !currentKey) return;
    if (inValuesBlock) {
      testCases.push({ file: currentFile, key: currentKey, expectedValues: currentValues });
    } else if (currentValues.length === 1) {
      testCases.push({ file: currentFile, key: currentKey, expectedValue: currentValues[0] });
    }
    currentKey = '';
    currentValues = [];
    inValuesBlock = false;
  }

  for (const rawLine of lines) {
    const fileMatch = rawLine.match(/^- file:\s*(.+)$/u);
    if (fileMatch) {
      flushKey();
      currentFile = fileMatch[1].trim();
      continue;
    }
    if (!currentFile) continue;

    const keyMatch = rawLine.match(/^\s{2}- key:\s*(.+)$/u);
    if (keyMatch) {
      flushKey();
      currentKey = keyMatch[1].trim();
      continue;
    }
    if (!currentKey) continue;

    const valueMatch = rawLine.match(/^\s{4}- expected_value:\s*(.+)$/u);
    if (valueMatch) {
      currentValues = [valueMatch[1].trim()];
      flushKey();
      continue;
    }

    const valuesMatch = rawLine.match(/^\s{4}- expected_values:\s*(\[\]|)$/u);
    if (valuesMatch) {
      if (valuesMatch[1] === '[]') {
        currentValues = [];
        inValuesBlock = true;
        flushKey();
      } else {
        inValuesBlock = true;
        currentValues = [];
      }
      continue;
    }

    if (inValuesBlock) {
      const itemMatch = rawLine.match(/^\s{6}- (.+)$/u);
      if (itemMatch) {
        currentValues.push(itemMatch[1].trim());
        continue;
      }
    }
  }

  flushKey();

  if (!testCases.length) throw new Error('Aucun cas de test FDS valide dans tests.MD.');
  return testCases;
}

async function readText(path: string): Promise<string> {
  return readFile(resolve(fixturesDirectory, path), 'utf8');
}

async function extractPdfText(path: string): Promise<string> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({
    data: new Uint8Array(await readFile(resolve(fixturesDirectory, path))),
    disableWorker: true,
  } as Parameters<typeof getDocument>[0]).promise;
  const pages: string[] = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const fragments = content.items
      .flatMap((item) => 'str' in item && 'transform' in item
        ? [{ text: item.str, x: item.transform[4], y: item.transform[5] }]
        : [])
      .sort((first, second) => Math.abs(second.y - first.y) > 2 ? second.y - first.y : first.x - second.x);
    let previousY: number | undefined;
    pages.push(fragments.map((fragment) => {
      const newLine = previousY !== undefined && Math.abs(fragment.y - previousY) > 2;
      previousY = fragment.y;
      return `${newLine ? '\n' : ' '}${fragment.text}`;
    }).join('').replace(/[\t ]+/g, ' ').replace(/ *\n */g, '\n').trim());
  }

  return pages.join('\n\n');
}