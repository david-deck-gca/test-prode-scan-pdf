import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { FdsLanguage } from './fds-types';

type FdsData = Record<string, string>;

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

type TextGenerationPipeline = (
  messages: ChatMessage[],
  options: Record<string, unknown>,
) => Promise<Array<{ generated_text: ChatMessage[] }>>;

const MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';
const PROMPT_URL = 'assets/prompts/fds-extraction.txt';

@Injectable({ providedIn: 'root' })
export class FdsPromptExtractionService {
  private model: Promise<TextGenerationPipeline> | undefined;
  private prompt: Promise<string> | undefined;

  constructor(private readonly http: HttpClient) {}

  initialize(): void {
    void Promise.all([this.getModel(), this.getPrompt()]).catch(() => undefined);
  }

  async extract(text: string, language: FdsLanguage): Promise<FdsData> {
    const [model, prompt] = await Promise.all([this.getModel(), this.getPrompt()]);
    const responses = await model([
      { role: 'system', content: prompt },
      { role: 'user', content: `Langue attendue : ${language}\n\nTexte OCR de la FDS :\n---\n${modelInput(text)}\n---` },
    ], {
      do_sample: false,
      max_new_tokens: 160,
      temperature: 0,
      return_full_text: false,
    });
    const data = validFdsData(responses[0]?.generated_text.at(-1)?.content);
    if (!data) throw new Error('Le modele local n a pas retourne de donnees FDS valides.');
    return data;
  }

  private getModel(): Promise<TextGenerationPipeline> {
    this.model ??= this.createModel().catch((error: unknown) => {
      this.model = undefined;
      throw error;
    });
    return this.model;
  }

  private getPrompt(): Promise<string> {
    this.prompt ??= firstValueFrom(this.http.get(PROMPT_URL, { responseType: 'text' })).then((prompt) => {
      if (!prompt.trim()) throw new Error('Le prompt d extraction est vide.');
      return prompt;
    }).catch((error: unknown) => {
      this.prompt = undefined;
      throw error;
    });
    return this.prompt;
  }

  private async createModel(): Promise<TextGenerationPipeline> {
    const { pipeline } = await import('@huggingface/transformers');
    if (await webGpuAvailable()) {
      try {
        return await pipeline('text-generation', MODEL_ID, {
          device: 'webgpu',
          dtype: 'q4f16',
        }) as unknown as TextGenerationPipeline;
      } catch {
        // WebGPU can be exposed but unavailable, for example in headless browsers.
      }
    }
    return pipeline('text-generation', MODEL_ID, {
      device: 'wasm',
      dtype: 'q4',
    }) as unknown as TextGenerationPipeline;
  }
}

async function webGpuAvailable(): Promise<boolean> {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  return Boolean(await gpu?.requestAdapter());
}

function modelInput(text: string): string {
  const headings = [...text.matchAll(/(?:^|\n)\s*(?:RUBRIQUE|SECTION|SECCI(?:O|Ó)N)\s*(\d{1,2})\s*[:.\-]/gimu)];
  const usefulSections = headings.flatMap((heading, index) => {
    if (heading[1] !== '1' && heading[1] !== '14') return [];
    const end = headings[index + 1]?.index ?? text.length;
    return [text.slice(heading.index, end)];
  }).join('\n\n');

  return limitModelInput(usefulSections || text);
}

function limitModelInput(text: string): string {
  const maxLength = 6_000;
  if (text.length <= maxLength) return text;
  const halfLength = maxLength / 2;
  return `${text.slice(0, halfLength)}\n\n[... texte tronque ...]\n\n${text.slice(-halfLength)}`;
}

function validFdsData(response: string | undefined): FdsData | undefined {
  if (!response) return undefined;
  const json = response.replace(/^```(?:json)?\s*|\s*```$/giu, '').trim();
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') return undefined;
    const data = parsed as Record<string, unknown>;
    if (!['product_name', 'un_number', 'manufacturer'].every((key) => typeof data[key] === 'string')) {
      return undefined;
    }
    return {
      product_name: data['product_name'] as string,
      un_number: data['un_number'] as string,
      manufacturer: data['manufacturer'] as string,
    };
  } catch {
    return undefined;
  }
}
