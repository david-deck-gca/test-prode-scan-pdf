import { Component, inject, signal } from '@angular/core';
import { type FdsLanguage, PdfAnalysisService } from './pdf-analysis.service';

type ExtractionStatus = 'ready' | 'processing' | 'complete';

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrls: ['./app.css', './app-actions.css'],
})
export class App {
  private readonly pdfAnalysis = inject(PdfAnalysisService);
  private file: File | undefined;
  protected readonly fileName = signal('Aucun fichier selectionne');
  protected readonly fileSize = signal('');
  protected readonly status = signal<ExtractionStatus>('ready');
  protected readonly selectedTab = signal<'content' | 'json'>('json');
  protected readonly language = signal<FdsLanguage>('fr');
  protected readonly text = signal('');
  protected readonly resultJson = signal('');
protected readonly pageCount = signal<number | undefined>(undefined);
  protected readonly durationMs = signal<number | undefined>(undefined);
  protected readonly error = signal('');
  protected readonly copyStatus = signal<'idle' | 'copied' | 'error'>('idle');

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    if (!file) return;
    if (file.type !== 'application/pdf') {
      this.error.set('Veuillez selectionner un fichier PDF.');
      return;
    }

    this.error.set('');
    this.file = file;
    this.fileName.set(file.name);
    this.fileSize.set(this.formatSize(file.size));
    this.text.set('');
    this.resultJson.set('');
this.pageCount.set(undefined);
    this.durationMs.set(undefined);
    this.copyStatus.set('idle');
    this.status.set('ready');
  }

  protected onLanguageChanged(event: Event): void {
    this.language.set((event.target as HTMLSelectElement).value as FdsLanguage);
    this.status.set('ready');
    this.resultJson.set('');
    this.copyStatus.set('idle');
  }

  protected selectTab(tab: 'content' | 'json'): void {
    this.selectedTab.set(tab);
    this.copyStatus.set('idle');
  }

  protected async runExtraction(): Promise<void> {
    if (!this.file) {
      this.error.set('Selectionnez un fichier PDF avant de lancer l\'extraction.');
      return;
    }

    this.status.set('processing');
this.text.set('');
    this.error.set('');
    this.copyStatus.set('idle');

    const startedAt = performance.now();
    try {
      const analysis = await this.pdfAnalysis.analyse(this.file, this.language());
      this.status.set('complete');
      this.text.set(analysis.text);
      this.pageCount.set(analysis.pageCount);
      this.durationMs.set(performance.now() - startedAt);
      this.resultJson.set(JSON.stringify(analysis.fdsData, null, 2));
    } catch (error: unknown) {
      this.status.set('ready');
      this.error.set(error instanceof Error ? error.message : 'Impossible d\'analyser ce fichier.');
    }
  }

  protected async copyResult(): Promise<void> {
    const result = this.selectedTab() === 'content' ? this.text() : this.resultJson();
    if (!result) return;
    const clipboardText = result.replace(/\r?\n/g, '\r\n');

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(clipboardText);
      } else {
        this.copyWithFallback(clipboardText);
      }
      this.copyStatus.set('copied');
    } catch {
      try {
        this.copyWithFallback(clipboardText);
        this.copyStatus.set('copied');
      } catch {
        this.copyStatus.set('error');
      }
    }
  }

  private copyWithFallback(value: string): void {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    textarea.remove();
    if (!copied) throw new Error('Copy command failed');
  }

private formatSize(bytes: number): string {
    return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
  }

  protected formatDuration(milliseconds: number): string {
    const seconds = milliseconds / 1000;
    if (seconds < 1) return `${Math.round(milliseconds)} ms`;
    return `${seconds.toFixed(1).replace('.', ',')} s`;
  }
}
