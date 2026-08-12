import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const directory = join(process.cwd(), 'node_modules', '@techstark', 'opencv-js', 'dist');
const modulePath = join(directory, 'opencv.js');
const browserPath = join(directory, 'opencv-browser.js');
const source = await readFile(modulePath, 'utf8');

if (!source.includes('globalThis.cv')) {
  await writeFile(browserPath, source);
}
await writeFile(modulePath, 'module.exports = globalThis.cv;\n');
