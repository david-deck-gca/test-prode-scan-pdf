# Project Summary — TestProdeScanDocs (SDS extraction, Angular 22 + ONNX)

## Overview

A fully client-side Angular 22 application that extracts structured data from **Safety Data Sheets (SDS / FDS)**. Documents are processed locally in the browser — no data is sent to any server. Native PDF text is read with `pdfjs-dist`; when a PDF has no text layer (scanned document), an **ONNX** OCR pipeline (PaddleOCR) is used as a fallback. Structured fields are then extracted from the text with language-aware, regex-based rules.

## Architecture & Pipeline

```
PDF upload
   │
   ▼
pdfjs-dist  ── native text layer + coordinates (y/x-sorted, page by page)
   │
   ├─ text present  ──────────────► use it
   │
   └─ text empty  ──► OCR ONNX fallback
                      │
                      │ render pages to canvas → PaddleOCR (det + rec)
                      ▼
                    recognized text lines
   │
   ▼
extractFdsData(text, language)
   │  fetch rules.js → eval module → run extraction
   ▼
structured JSON  (product name, H/P codes, UN number, …)
```

## Key Files & Responsibilities

| Path | Role |
| --- | --- |
| `src/app/app.ts` | Root component. Signal-based UI state lifecycle (`ready → processing → complete`), file selection, language choice, tab switching, copy-to-clipboard. |
| `src/app/app.html` | Template: document panel (drag & drop upload, preview), result panel (JSON / detected-text tabs), language selector and extraction action bar. |
| `src/app/app.css`, `app-actions.css` | Styling. |
| `src/app/pdf-analysis.service.ts` | `@Injectable({ providedIn: 'root' })` orchestrator. `analyse()` runs `pdfjs-dist` text extraction, falls back to OCR, and calls `extractFdsData`. Lazy-loads and caches both engines. |
| `src/app/fds-rules.ts` | **Dynamic rules loader**: fetches the extraction rules module at runtime and `eval`s it (see below). |
| `public/assets/fds/rules.js` | The actual extraction rules (multilingual regex engine), loaded as an external vendored script. |
| `public/assets/paddleocr/models/` | ONNX models: `en_PP-OCRv3_det_infer.onnx` (text detection), `latin_PP-OCRv5_mobile_rec.onnx` + dict (recognition). |
| `scripts/prepare-opencv.mjs` | `postinstall` script that prepares OpenCV/OCR assets for the browser build. |
| `FDS_EXTRACTION_APPROACH.md`, `LAYOUTXLM_FDS_TRAINING.md` | Design docs for the hybrid ONNX/rules approach and model training. |

## External & Runtime-Reloadable Extraction Rules (IMPORTANT)

Data extraction rules must be defined in an **external file** and **reloaded at runtime**, so they can be updated or extended without rebuilding the application.

This is implemented in `src/app/fds-rules.ts`:

- `DEFAULT_RULES_URL` points to the external asset `assets/fds/rules.js`.
- `loadFdsRules(urlOrModule?)` fetches the file with `cache: 'no-cache'`, wraps it with `new Function(code)`, and reads the exported `globalThis.FdsRules` module.
- The loaded module is **cached per URL** (`cachedModule`).
- `reloadFdsRules(url?)` clears the cache and re-fetches — enabling live rule updates at runtime without a rebuild.
- `PdfAnalysisService.setRulesUrl(url)` lets the app point to an arbitrary rules URL; `reloadRules()` forces a refresh.

Rules therefore live **outside** the compiled bundle and can be swapped/reloaded on the fly.

**Rule authoring workflow (source of truth)**

- The **target extraction rules** are currently described partly in French in the design docs `FDS_EXTRACTION_APPROACH.md` and `LAYOUTXLM_FDS_TRAINING.md`.
- Target rules **must be defined in an English or French Markdown file** that serves as the single, human-readable source of truth.
- That MD file is then **translated/generated into a JavaScript module** that is loaded at runtime — currently `public/assets/fds/rules.js`, vendored into `assets/fds/rules.js` and fetched by `src/app/fds-rules.ts`.
- This keeps the authoritative spec language-neutral (EN/FR), separate from the implementation, and reloadable at runtime without rebuilding the app.

## Extraction Coverage

### Implemented fields (current `rules.js`)

| Field | Source | Rule |
| --- | --- | --- |
| `product_name` | Rubrique 1 | Heading / label matching for `fr` / `en` / `es`, with OCR letter-spacing normalization. |
| `hazard_statements` | Rubrique 2 | `extractHCodes` — `H\d{3}…` codes, excluding `EUH`. |
| `precautionary_statements` | Rubrique 2 | `extractPCodes` — `P\d{3}` codes, combining `Pxxx+Pyyy`. |
| `un_number` | Rubrique 14 | `unNumber` — UN/ONU code regex. |

### Planned targets (see `FDS_EXTRACTION_APPROACH.md`)

- **Rubrique 3** — composition: substance name, CAS, CE, REACH, concentration, classification.
- **Rubrique 9** — physical data: aspect, color, odour, pH, flash/boiling point, density, viscosity, solubility.
- **Rubrique 10** — conditions and materials to avoid.
- **Rubrique 14** — UN number, transport designation, ADR class, labels.
- NER model (e.g. LayoutLMv3 / LayoutXLM) and ONNX rubric classifier as fallbacks when regex rules are insufficient.

### Notable `rules.js` helpers

- `getSection(text, number, language)` — splits the SDS into numbered rubriques using heading regexes (`RUBRIQUE` / `SECTION` / `SECCIÓN`).
- `ocrLabel`, `ocrSubsectionNumber` — escape labels and tolerate missing/spaced characters from OCR.
- `normalizeOcrLetterSpacing` — collapses "I d e n t i f i e r" style output.
- `cleanValue`, `notFound()` — normalize extracted values; fall back to `Not applicable`.

## Stack

- **Angular 22** — standalone components, signals, OnPush by default.
- **TypeScript 6**, **Vitest** (unit tests), **Prettier**.
- `pdfjs-dist` (text extraction), `@gutenye/ocr-browser` (PaddleOCR), `onnxruntime-web` (ONNX inference), `@techstark/opencv-js` (image preprocessing).

## Commands

```bash
ng serve   # development server at http://localhost:4200/
ng build   # production build
ng test    # Vitest unit tests
```

## Tests

- `src/app/app.spec.ts` — app creation, panel rendering, native-text and OCR-text copy-to-clipboard (Windows CRLF line endings).
- `src/app/fds-rules.spec.ts` — extraction rules.

## Privacy

All inference runs locally in the browser using ONNX models and assets served from `public/`. No document data leaves the device.