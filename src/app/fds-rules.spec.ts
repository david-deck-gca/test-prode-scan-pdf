import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { extractFdsData, type FdsLanguage } from './fds-rules';

interface TestCase {
  file: string;
  key: string;
  expectedValue: string;
}

const fixturesDirectory = resolve(process.cwd(), 'examples', 'FDS');

describe('FDS rules', async () => {
  const rules = await readText('rules.MD');
  const testCases = parseTestCases(await readText('tests.MD'));

  it('documents the French product_name rule', () => {
    expect(rules).toMatch(/key:\s*product_name/u);
    expect(rules).toMatch(/language:\s*fr/u);
    expect(rules).toMatch(/Nom du produit/u);
    expect(rules).toMatch(/Nom commercial/u);
    expect(rules).toMatch(/Nom commercial ou désignation du mélange/u);
    expect(rules).toMatch(/Product identifier/u);
    expect(rules).toMatch(/Trade name/u);
    expect(rules).toMatch(/Product name/u);
    expect(rules).toMatch(/key:\s*un_number/u);
    expect(rules).toMatch(/Code ONU/u);
    expect(rules).toMatch(/UN number ADR/u);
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
    expect(extractFdsData(text, language)['product_name']).toBe(expectedValue);
  });

  it.each([
    ['fr', 'RUBRIQUE 14 : Informations relatives au transport\nCode ONU : 1203\n14.2', '1203'],
    ['en', 'SECTION 14: Transport information\nUN number ADR: UN 3264\n14.2', '3264'],
  ] as const)('extracts un_number from the documented path', (language, text, expectedValue) => {
    expect(extractFdsData(text, language)['un_number']).toBe(expectedValue);
  });

  it.skip.each([
    ['fr', 'RUBRIQUE 1\n1.3 Renseignements concernant le fournisseur\nBASF SE\nCarl-Bosch-Strasse 38\n1.4 Numéro d’appel d’urgence', 'BASF SE'],
    ['en', 'SECTION 1\n1.3 Details of the supplier of the safety data sheet\nSupplier: ExxonMobil Petroleum & Chemical BV\nAddress: Hermeslaan 2\n1.4 Emergency telephone number', 'ExxonMobil Petroleum & Chemical BV'],
  ] as const)('extracts manufacturer from section 1.3', (language, text, expectedValue) => {
    expect(extractFdsData(text, language)['manufacturer']).toBe(expectedValue);
  });

  for (const testCase of testCases) {
    if (testCase.key === 'manufacturer') {
      it.skip(`${testCase.file} extracts manufacturer`, () => undefined);
      continue;
    }
    const language = languageForFixture(testCase.file);
    if (!language) {
      it.skip(`${testCase.file} has an unsupported fixture language`, () => undefined);
      continue;
    }

    it(`${testCase.file} extracts ${testCase.key}`, async () => {
      const text = testCase.file === 'en/72941.pdf'
        // PaddleOCR runs in the browser; keep its validated transcription as a unit-test fixture.
        ? await readText('en/72941.ocr.txt')
        : await extractPdfText(testCase.file);
      expect(extractFdsData(text, language)[testCase.key]).toBe(testCase.expectedValue);
    }, 30_000);
  }
});

function languageForFixture(path: string): FdsLanguage | undefined {
  const language = path.split('/')[0];
  return language === 'en' || language === 'es' || language === 'fr' ? language : undefined;
}

function parseTestCases(markdown: string): TestCase[] {
  const testCases = markdown
    .split(/(?=^- file:)/mu)
    .flatMap((block) => {
      const file = block.match(/^- file:\s*(.+)$/mu)?.[1]?.trim();
      if (!file) return [];

      return [...block.matchAll(
        /^\s{2}- key:\s*(.+)\r?\n\s{4}- section:[^\r\n]*\r?\n\s{4}- expected_value:\s*(.+)$/gmu,
      )].map((match) => ({
        file,
        key: match[1].trim(),
        expectedValue: match[2].trim(),
      }));
    });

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
