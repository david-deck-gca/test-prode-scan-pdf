const path = require("path");
const { readFileSync } = require("fs");

const PROJECT_ROOT = process.cwd();
const EXAMPLES_DIR = path.join(PROJECT_ROOT, "examples", "FDS");

const TARGETS = [
  "en/72476.pdf",
  "en/84602.pdf",
  "fr/73075.pdf",
  "fr/86767.pdf",
  "fr/100014_SDS_FR_FR.pdf",
  "fr/159-SIKKENS-SpotPrimerBlue.pdf",
  "fr/76517.pdf",
];

const PROD_PATTERNS = [
  /Nom du produit/i,
  /Product name/i,
  /Nombre del producto/i,
  /Produit\s*:/i,
  /Product\s*:/i,
  /Identificateur de produit/i,
  /Product identifier/i,
  /^Nom\s*:/im,
  /^Name\s*:/im,
  /D[ée]signation/i,
];

async function main() {
  const mod = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const workerUrl = "file:///" + path.join(PROJECT_ROOT, "node_modules", "pdfjs-dist", "build", "pdf.worker.min.mjs").replace(/\\/g, "/");
  mod.GlobalWorkerOptions.workerSrc = workerUrl;

  for (const relPath of TARGETS) {
    const parts = relPath.split("/");
    const pdfPath = path.join(EXAMPLES_DIR, ...parts);
    const lang = relPath.startsWith("en") ? "en" : "fr";

    console.log("\n" + "=".repeat(100));
    console.log("FILE: " + relPath);
    console.log("=".repeat(100));

    try {
      const buf = readFileSync(pdfPath);
      const data = new Uint8Array(buf);
      const doc = await mod.getDocument({ data }).promise;
      const numPages = doc.numPages;
      console.log("Pages: " + numPages);

      let fullText = "";
      for (let p = 1; p <= numPages; p++) {
        const page = await doc.getPage(p);
        const content = await page.getTextContent({ normalizeWhitespace: false });
        fullText += content.items.map((item) => item.str).join(" ") + "\n";
      }

      // === SECTION 1 ===
      console.log("\n>>> SECTION 1 HEADING <<<");
      const s1 = /(?:SECTION|RUBRIQUE)\s*1\s*[:.\-]/i.exec(fullText);
      if (s1) {
        const ctx = fullText.substring(s1.index, s1.index + 250);
        console.log("MATCH: index=" + s1.index + " text=" + JSON.stringify(ctx));
      } else {
        console.log("NOT MATCHED. Searching broadly for '1.' ...");
        for (const m of fullText.matchAll(/^[ \t]*1\.[ \t]/gm)) {
          const ci = fullText.substring(m.index, Math.min(fullText.length, m.index + 120));
          console.log("  '1.' at " + m.index + ": " + JSON.stringify(ci));
        }
      }

      // === SECTION 2 ===
      console.log("\n>>> SECTION 2 HEADING <<<");
      const s2 = /(?:SECTION|RUBRIQUE)\s*2\s*[:.\-]/i.exec(fullText);
      if (s2) {
        const ctx = fullText.substring(s2.index, s2.index + 250);
        console.log("MATCH: index=" + s2.index + " text=" + JSON.stringify(ctx));
      } else {
        console.log("NOT MATCHED. Searching broadly for '2.' ...");
        for (const m of fullText.matchAll(/^[ \t]*2\.[ \t]/gm)) {
          const ci = fullText.substring(m.index, Math.min(fullText.length, m.index + 120));
          console.log("  '2.' at " + m.index + ": " + JSON.stringify(ci));
        }
      }

      // === PRODUCT NAME ===
      console.log("\n>>> PRODUCT NAME LABEL SEARCH <<<");
      let found = false;
      for (const pat of PROD_PATTERNS) {
        if (!pat.global) {
          const m = pat.exec(fullText);
          if (m) {
            found = true;
            const st = Math.max(0, m.index - 20);
            const en = Math.min(fullText.length, m.index + 200);
            console.log("PATTERN: " + pat.source);
            console.log("  CONTEXT: " + JSON.stringify(fullText.substring(st, en)));
          }
        } else {
          for (const m of fullText.matchAll(pat)) {
            found = true;
            const st = Math.max(0, m.index - 20);
            const en = Math.min(fullText.length, m.index + 200);
            console.log("PATTERN (g): " + pat.source);
            console.log("  CONTEXT: " + JSON.stringify(fullText.substring(st, en)));
          }
        }
      }
      if (!found) {
        console.log("No product name patterns found. First 15 lines:");
        fullText.split("\n").slice(0, 15).forEach((l, i) => console.log("  L" + (i+1) + ": " + JSON.stringify(l)));
      }

      doc.destroy();
    } catch (err) {
      console.error("ERROR: " + err.message);
    }
  }
}

main().catch(e => { console.error("FATAL:", e); process.exit(1); });
