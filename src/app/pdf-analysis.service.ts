import { Injectable } from '@angular/core';
import { extractFdsData, type FdsLanguage } from './fds-rules';

export type { FdsLanguage } from './fds-rules';

export interface PdfAnalysis {
  text: string;
  pageCount: number;
  fdsData: Record<string, string | string[]>;
}

@Injectable({ providedIn: 'root' })
export class PdfAnalysisService {
  private pdfjs: Promise<typeof import('pdfjs-dist')> | undefined;

  async analyse(file: File, language: FdsLanguage): Promise<PdfAnalysis> {
    const { pageCount, text } = await this.extractText(file);
    if (!text.trim()) {
      throw new Error('Ce PDF ne contient pas de texte selectionnable. Un moteur OCR est necessaire pour les documents numerises.');
    }

    return {
      text,
      pageCount,
      fdsData: extractFdsData(text, language),
    };
  }

  private async extractText(file: File): Promise<{ text: string; pageCount: number }> {
    const { getDocument } = await this.getPdfJs();
    const pdf = await getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pages: string[] = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const fragments = content.items
        .flatMap((item) => {
          if (!('str' in item) || !('transform' in item)) return [];
          return [{ text: item.str, x: item.transform[4], y: item.transform[5] }];
        })
        .sort((first, second) => Math.abs(second.y - first.y) > 2 ? second.y - first.y : first.x - second.x);
      let previousY: number | undefined;
      const pageText = fragments
        .map((fragment) => {
          const newLine = previousY !== undefined && Math.abs(fragment.y - previousY) > 2;
          previousY = fragment.y;
          return `${newLine ? '\n' : ' '}${fragment.text}`;
        })
        .join('')
        .replace(/[\t ]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .trim();
      pages.push(pageText);
    }

    return { text: pages.join('\n\n'), pageCount: pdf.numPages };
  }

  private getPdfJs(): Promise<typeof import('pdfjs-dist')> {
    this.pdfjs ??= import('pdfjs-dist').then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        'assets/pdfjs/pdf.worker.min.mjs',
        document.baseURI,
      ).toString();
      return pdfjs;
    });
    return this.pdfjs;
  }

}
