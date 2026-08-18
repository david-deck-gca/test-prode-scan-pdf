export type FdsLanguage = 'en' | 'es' | 'fr';

export interface FdsRulesModule {
  extractFdsData(text: string, language: FdsLanguage): Record<string, string | string[]>;
}

const DEFAULT_RULES_URL = new URL('assets/fds/rules.js', document.baseURI).toString();

let cachedModule: { key: string; module: Promise<FdsRulesModule> } | undefined;

function evalFdsRules(code: string): FdsRulesModule {
  const fn = new Function(code);
  fn();
  const extracted = (globalThis as unknown as Record<string, object>)['FdsRules'] as FdsRulesModule | undefined;
  if (!extracted) throw new Error('FdsRules non trouvé dans le script.');
  return extracted;
}

export function loadFdsRules(urlOrModule?: string | Promise<FdsRulesModule>): Promise<FdsRulesModule> {
  if (urlOrModule instanceof Promise) {
    cachedModule = { key: '__injected__', module: urlOrModule };
    return urlOrModule;
  }
  const key = urlOrModule ?? DEFAULT_RULES_URL;
  if (cachedModule && cachedModule.key === key) {
    return cachedModule.module;
  }
  const modulePromise = (async () => {
    const response = await fetch(key, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`Impossible de charger les regles depuis ${key}`);
    const code = await response.text();
    return evalFdsRules(code);
  })();
  cachedModule = { key, module: modulePromise };
  return modulePromise;
}

export function reloadFdsRules(url?: string): Promise<FdsRulesModule> {
  cachedModule = undefined;
  return loadFdsRules(url);
}

export async function extractFdsData(text: string, language: FdsLanguage, rulesUrl?: string): Promise<Record<string, string | string[]>> {
  const mod = await loadFdsRules(rulesUrl);
  return mod.extractFdsData(text, language);
}