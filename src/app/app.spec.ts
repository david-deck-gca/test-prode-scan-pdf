import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render the document panel', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.document-panel h2')?.textContent).toContain('Votre fichier');
  });

  it('copies native PDF text with Windows line endings', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance as unknown as {
      status: { set(value: string): void };
      text: { set(value: string): void };
    };
    app.status.set('complete');
    app.text.set('First line\nSecond line');
    fixture.detectChanges();

    (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.tabs button')[1].click();
    fixture.detectChanges();

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.copy-button')?.click();
    await fixture.whenStable();

    expect(writeText).toHaveBeenCalledWith('First line\r\nSecond line');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.copy-button')?.textContent).toContain('Résultat copié');

    (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.tabs button')[0].click();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.copy-button')?.textContent).toContain('Copier le résulat');
  });

  it('copies OCR text without one-character-per-line', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance as unknown as {
      status: { set(value: string): void };
      text: { set(value: string): void };
    };
    app.status.set('complete');
    app.text.set('I d e n t i f i e r\nF B D');
    fixture.detectChanges();

    (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.tabs button')[1].click();
    fixture.detectChanges();

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.copy-button')?.click();
    await fixture.whenStable();

    expect(writeText).toHaveBeenCalledWith('I d e n t i f i e r\r\nF B D');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.copy-button')?.textContent).toContain('Résultat copié');
  });
});
