import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const documentNames = readdirSync(resolve(root, 'docs'), { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
  .map(entry => entry.name).sort();

// Explicit publishing list: never traverse tools/rea or publish raw analysis/source artifacts.
const published = [
  ...documentNames.map(name => `docs/${name}`),
  'docs/migration-template.csv',
  'db/001_financial_foundation.sql',
];
const publishedSources = new Set(published.map(path => resolve(root, path)));
let checkedLinks = 0;
for (const name of documentNames) {
  const source = resolve(root, 'docs', name);
  const contents = readFileSync(source, 'utf8');
  for (const match of contents.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const href = match[1];
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(href)) continue;
    const target = resolve(dirname(source), decodeURIComponent(href.split(/[?#]/)[0]));
    if (!publishedSources.has(target) || !existsSync(target)) {
      throw new Error(`Unpublished or missing document link: docs/${name} -> ${href}`);
    }
    checkedLinks++;
  }
}
for (const path of published) {
  const source = resolve(root, path);
  if (!existsSync(source)) throw new Error(`Missing public document source: ${path}`);
  const destination = resolve(root, 'public', path);
  if (!destination.startsWith(resolve(root, 'public') + sep)) throw new Error('Invalid public destination.');
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(source, destination);
}
console.log(`Prepared ${documentNames.length} Markdown documents, 1 migration template and 1 proposed schema in public/; checked ${checkedLinks} local document links.`);
