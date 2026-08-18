/**
 * analyze_fds.mjs
 * Reads every PDF in examples/FDS recursively,
 * extracts text via pdfjs-dist, applies rules.js logic, prints analysis.
 */

import { readFileSync, readdirSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const RULES_PATH = path.join(PROJECT_ROOT, "public", "assets", "fds", "rules.js");
const EXAMPLES_DIR = path.join(PROJECT_ROOT, "examples", "FDS");

// -------------------------------------------------------------------
// 1. Load and eval the rules.js code to get FdsRules
// -------------------------------------------------------------------
function loadRules() {
  const code = readFileSync(RULES_PATH, "utf-8");
  const fn = new Function(code);
  fn();
  const rules = globalThis["FdsRules"];
  if (!rules) throw new Error("FdsRules not found after eval");
  return rules;
}

function extractHPCodes(text) {
  const hCodes = [...text.matchAll(/\b(H\d{3}[A-Za-z]?(?:\s*\+\s*H\d{3}[A-Za-z]?)*)\b/g)];
  const pCodes = [...text.matchAll(/\b(P\d{3}[A-Za-z]?(?:\s*\+\s*P\d{3}[A-Za-z]?)*)\b/g)];
  return {
    hCodes: [...new Set(hCodes.map((m) => m[1]))],
    pCodes: [...new Set(pCodes.map((m) => m[1]))],
  };
}

// -------------------------------------------------------------------
// 2. Walk all PDFs recursively
// -------------------------------------------------------------------
function findPdfs(dir, baseDirForLanguage) {
  const entries = readdirSync(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const childLang = ["en", "fr", "es"].includes(entry.name) ? entry.name : baseDirForLanguage;
      results.push(...findPdfs(fullPath, childLang));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".pdf")) {
      results.push({ path: fullPath, language: baseDirForLanguage });
    }
  }
  return results;
}

// -------------------------------------------------------------------
// Helper: extract a section by number mimicking the rules.js logic
// -------------------------------------------------------------------
function extractSection(text, number, language) {
  const heading =
    language === "es"
      ? "SECCI(?:Ó|O)N"
      : language === "fr"
        ? "RUBRIQUE|SECTION"
        : "SECTION";
  const expression = new RegExp(
    "(?:" + heading + ")\\s*" + number + "\\s*[:.\\-][\\s\\S]*?(?=(?:" + heading + ")\\s*" + (number + 1) + "\\s*[:.\\-]|$)",
    "i"
  );
  const match = text.match(expression);
  return match ? match[0] : "";
}

// -------------------------------------------------------------------
// 3. Main
// -------------------------------------------------------------------
async function main() {
  console.log("=".repeat(100));
  console.log("FDS PDF TEXT EXTRACTION & ANALYSIS");
  console.log("=".repeat(100));

  const rules = loadRules();
  const { extractFdsData } = rules;
  console.log("\n[OK] Rules loaded from:", RULES_PATH);
  console.log();

  const pdfFiles = findPdfs(EXAMPLES_DIR, null);
  console.log("Found " + pdfFiles.length + " PDF files in " + EXAMPLES_DIR + "\n");

  if (pdfFiles.length === 0) {
    console.log("No PDFs found. Exiting.");
    return;
  }

  let pdfjsLib;
  try {
    pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
    console.log("[OK] pdfjs-dist loaded (legacy build)\n");
  } catch (e1) {
    try {
      pdfjsLib = await import("pdfjs-dist");
      console.log("[OK] pdfjs-dist loaded (default build)\n");
    } catch (e2) {
      console.error("Failed to load pdfjs-dist:", e1.message, e2.message);
      process.exit(1);
    }
  }

  for (const [idx, pdfInfo] of pdfFiles.entries()) {
    const { path: pdfPath, language: detectedLang } = pdfInfo;
    const fileName = path.basename(pdfPath);
    const parentDir = path.basename(path.dirname(pdfPath));
    const language = detectedLang || (["en", "fr", "es"].includes(parentDir) ? parentDir : "unknown");
    const relativePath = path.relative(PROJECT_ROOT, pdfPath);

    console.log("-".repeat(100));
    console.log("[" + (idx + 1) + "/" + pdfFiles.length + "] " + relativePath);
    console.log("    Filename: " + fileName);
    console.log("    Parent dir: " + parentDir + " | Language: " + language);

    try {
      const dataBuffer = readFileSync(pdfPath);
      const data = new Uint8Array(dataBuffer);

      const doc = await pdfjsLib.getDocument({ data, disableWorker: true }).promise;
      const numPages = doc.numPages;
      console.log("    Pages: " + numPages);

      let fullText = "";
      for (let pageNum = 1; pageNum <= numPages; pageNum++) {
        const page = await doc.getPage(pageNum);
        const content = await page.getTextContent();
        const pageText = content.items.map((item) => item.str).join(" ");
        fullText += pageText + "\n";
      }

      console.log("    Total text length: " + fullText.length + " chars");

      let extracted;
      try {
        extracted = extractFdsData(fullText, language);
      } catch (ruleErr) {
        extracted = { product_name: "ERROR: " + ruleErr.message, un_number: "ERROR" };
      }

      console.log("    product_name: " + (extracted.product_name || "(empty result)"));
      console.log("    un_number: " + (extracted.un_number || "(empty result)"));

      const { hCodes, pCodes } = extractHPCodes(fullText);
      console.log("    H-codes found: " + (hCodes.length > 0 ? hCodes.join(", ") : "(none)"));
      console.log("    P-codes found: " + (pCodes.length > 0 ? pCodes.join(", ") : "(none)"));

      const section2 = extractSection(fullText, 2, language);
      if (section2) {
        const snippet = section2.substring(0, 500).replace(/\n/g, "\n      ");
        console.log("    Section 2 (first 500 chars):");
        console.log("      " + snippet);
      } else {
        console.log("    Section 2: (not found)");
      }

      const section1 = extractSection(fullText, 1, language);
      if (section1) {
        console.log("    Section 1 length: " + section1.length + " chars");
        console.log("    Section 1 first 300 chars: " + section1.substring(0, 300).replace(/\n/g, "\\n"));
      } else {
        console.log("    Section 1: (not found)");
      }

      // try to clean up
      try { await doc.destroy(); } catch(_) {}
    } catch (err) {
      console.error("    ERROR processing PDF: " + err.message);
    }
    console.log();
  }

  console.log("=".repeat(100));
  console.log("DONE - All PDFs analyzed");
  console.log("=".repeat(100));
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
