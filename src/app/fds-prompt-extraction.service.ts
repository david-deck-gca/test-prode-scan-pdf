import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { FdsLanguage } from './fds-rules';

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

  async extract(text: string, language: FdsLanguage, fallback: FdsData): Promise<FdsData> {
    try {
      const [model, prompt] = await Promise.all([this.getModel(), this.getPrompt()]);
      const responses = await model([
        { role: 'system', content: prompt },
        { role: 'user', content: `Langue attendue : ${language}\n\nTexte OCR de la FDS :\n---\n${relevantText(text)}\n---` },
      ], {
        do_sample: false,
        max_new_tokens: 160,
        temperature: 0,
        return_full_text: false,
      });
      return validFdsData(responses[0]?.generated_text.at(-1)?.content) ?? fallback;
    } catch {
      return fallback;
    }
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
    return pipeline('text-generation', MODEL_ID, {
      device: 'gpu' in navigator ? 'webgpu' : 'wasm',
      dtype: 'q4f16',
    }) as unknown as TextGenerationPipeline;
  }
}

function relevantText(text: string): string {
  const sections = text.match(/(?:RUBRIQUE|SECTION|SECCI(?:O|Ó)N)\s*(?:1|14)\s*[:.\-][\s\S]*?(?=(?:RUBRIQUE|SECTION|SECCI(?:O|Ó)N)\s*\d+\s*[:.\-]|$)/giu) ?? [];
  const header = text.slice(0, 4_000);
  return [header, ...sections].join('\n\n').slice(0, 24_000);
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
