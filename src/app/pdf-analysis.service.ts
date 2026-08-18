import { Injectable } from '@angular/core';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { extractFdsData, loadFdsRules, reloadFdsRules, type FdsLanguage, type FdsRulesModule } from './fds-rules';

export type { FdsLanguage } from './fds-rules';

type PaddleOcr = Awaited<ReturnType<(typeof import('@gutenye/ocr-browser'))['default']['create']>>;

export interface PdfAnalysis {
  text: string;
  pageCount: number;
  fdsData: Record<string, string | string[]>;
}

@Injectable({ providedIn: 'root' })
export class PdfAnalysisService {
  private pdfjs: Promise<typeof import('pdfjs-dist')> | undefined;
  private paddleOcr: Promise<PaddleOcr> | undefined;
  private rulesUrl: string | undefined;

  setRulesUrl(url: string): void {
    this.rulesUrl = url;
  }

  reloadRules(): Promise<FdsRulesModule> {
    return reloadFdsRules(this.rulesUrl);
  }

  async analyse(file: File, language: FdsLanguage): Promise<PdfAnalysis> {
    const { pageCount, text, pdf } = await this.extractText(file);
    const usableText = text.trim() ? text : await this.extractTextWithOcr(pdf);
    if (!usableText.trim()) {
      throw new Error('Aucun texte n\'a pu etre reconnu dans ce document.');
    }

    return {
      text: usableText,
      pageCount,
      fdsData: await extractFdsData(usableText, language, this.rulesUrl),
    };
  }

  private async extractText(file: File): Promise<{
    text: string;
    pageCount: number;
    pdf: PDFDocumentProxy;
  }> {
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

    return { text: pages.join('\n\n'), pageCount: pdf.numPages, pdf };
  }

  private async extractTextWithOcr(
    pdf: PDFDocumentProxy,
  ): Promise<string> {
    const ocr = await this.getPaddleOcr();
    const imageUrls = await Promise.all(
      Array.from({ length: pdf.numPages }, async (_, i) => {
        const pageNumber = i + 1;
        const page = await pdf.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Impossible de preparer une page pour la reconnaissance OCR.');
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        const image = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Impossible de preparer une image pour la reconnaissance OCR.'));
        }, 'image/png'));
        return URL.createObjectURL(image);
      }),
    );

    const pages: string[] = [];
    for (const imageUrl of imageUrls) {
      try {
        const lines = await ocr.detect(imageUrl);
        pages.push(lines.map((line) => line.text).filter(Boolean).join('\n'));
      } finally {
        URL.revokeObjectURL(imageUrl);
      }
    }
    return pages.filter(Boolean).join('\n\n');
  }

  private getPaddleOcr(): Promise<PaddleOcr> {
    this.paddleOcr ??= this.createPaddleOcr();
    return this.paddleOcr;
  }

  private async createPaddleOcr(): Promise<PaddleOcr> {
    const [{ default: Ocr }, ort] = await Promise.all([
      import('@gutenye/ocr-browser'),
      import('onnxruntime-web'),
    ]);
    ort.env.wasm.wasmPaths = new URL('assets/paddleocr/ort/', document.baseURI).toString();
    ort.env.wasm.numThreads = navigator.hardwareConcurrency || 4;
    return Ocr.create({
      models: {
        detectionPath: new URL('assets/paddleocr/models/en_PP-OCRv3_det_infer.onnx', document.baseURI).toString(),
        recognitionPath: new URL('assets/paddleocr/models/latin_PP-OCRv5_mobile_rec.onnx', document.baseURI).toString(),
        dictionaryPath: new URL('assets/paddleocr/models/latin_PP-OCRv5_mobile_rec_dict.txt', document.baseURI).toString(),
      },
    });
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
