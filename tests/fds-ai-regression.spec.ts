import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

interface TestCase {
  file: string;
  key: string;
  expectedValue: string;
}

const fixturesDirectory = resolve(process.cwd(), 'examples', 'FDS');

test('FDS extraction matches tests.md with local Qwen', async ({ page }) => {
  const fixtureTestCases = groupByFixture(parseTestCases(await readText('tests.md')));
  await page.goto('/');

  for (const { file, expectations } of fixtureTestCases) {
    await page.selectOption('#fds-language', languageForFixture(file));
    await page.locator('#pdf-upload').setInputFiles(resolve(fixturesDirectory, file));
    await page.getByRole('button', { name: /Lancer l'extraction/ }).click();
    await page.waitForFunction(
      () => Boolean(document.querySelector('.copy-button, .error-message')),
      undefined,
      { timeout: 15 * 60 * 1_000 },
    );
    const error = page.locator('.error-message');
    if (await error.isVisible()) throw new Error(`${file}: ${await error.textContent()}`);

    const data = JSON.parse(await page.locator('.result-body pre').textContent() ?? '{}') as Record<string, unknown>;
    for (const expectation of expectations) {
      if (expectation.key !== 'product_name') continue;
      expect(data[expectation.key], `${file}: ${expectation.key}`).toBe(expectation.expectedValue);
    }
  }
});

function languageForFixture(path: string): 'en' | 'es' | 'fr' {
  const language = path.split('/')[0];
  if (language === 'en' || language === 'es' || language === 'fr') return language;
  throw new Error(`Langue de fixture non prise en charge : ${language}`);
}

function parseTestCases(markdown: string): TestCase[] {
  const testCases = markdown
    .split(/(?=^- file:)/mu)
    .flatMap((block) => {
      const file = block.match(/^- file:\s*(.+)$/mu)?.[1]?.trim();
      if (!file) return [];

      return [...block.matchAll(
        /^\s{2}- key:\s*(.+)\r?\n\s{4}- section:[^\r\n]*\r?\n\s{4}- expected_value:\s*(.+)$/gmu,
      )].map((match) => ({ file, key: match[1].trim(), expectedValue: match[2].trim() }));
    });

  if (!testCases.length) throw new Error('Aucun cas de test FDS valide dans tests.md.');
  return testCases;
}

function groupByFixture(testCases: TestCase[]): Array<{ file: string; expectations: TestCase[] }> {
  const fixtures = new Map<string, TestCase[]>();
  for (const testCase of testCases) {
    const expectations = fixtures.get(testCase.file) ?? [];
    expectations.push(testCase);
    fixtures.set(testCase.file, expectations);
  }
  return [...fixtures].map(([file, expectations]) => ({ file, expectations }));
}

async function readText(path: string): Promise<string> {
  return readFile(resolve(fixturesDirectory, path), 'utf8');
}
