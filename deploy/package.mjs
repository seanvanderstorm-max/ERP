// Build a source-only Docker context. Never archive the workspace as a whole.
import { closeSync, existsSync, lstatSync, openSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const roots = ['package.json', 'package-lock.json', 'index.html', 'vite.config.js', 'src', 'public', 'docs', 'db', 'tools', 'deploy',
  'services/roof-api/package.json', 'services/roof-api/package-lock.json', 'services/roof-api/tsconfig.json',
  'services/roof-api/src', 'services/roof-api/scripts', 'services/roof-api/tests', 'services/roof-api/.env.example'];
const privateDirectories = new Set(['node_modules', 'dist', '.git', '.netlify', '.local', '.private', '.agents', '.codex', '.aws', '.ssh', '.pytest_cache', '.superpowers',
  'backups', 'pgdata', 'handoff-evidence', 'reports', 'releases', 'artifacts', 'tmp']);
const privateNames = /^(?:\.npmrc|\.netrc|\.pypirc|credentials(?:\.[^.]+)?|cookies(?:\.[^.]+)?|storage[-_]?state\.json|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?)$/i;
const privateExtensions = /\.(?:pem|key|pfx|p12|p8|dump|sqlite(?:3)?|db|log|partial|bak)$/i;

export function allowedPackagePath(path) {
  if (typeof path !== 'string' || !path || /[\r\n\0\\]/.test(path) || isAbsolute(path)) return false;
  const parts = path.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || p.includes(':') || privateDirectories.has(p.toLowerCase()))) return false;
  if (!roots.some(root => path === root || path.startsWith(root + '/'))) return false;
  if (path === 'tools/rea' || path.startsWith('tools/rea/')) return false;
  const name = parts.at(-1);
  if ((/(?:^|\.)env(?:\.|$)/i.test(name) && name !== '.env.example') || privateNames.test(name) || privateExtensions.test(name)) return false;
  return true;
}

export function packageFiles(root) {
  const base = resolve(root), files = [];
  function visit(path) {
    if (!allowedPackagePath(path)) return;
    const absolute = resolve(base, ...path.split('/'));
    const rel = relative(base, absolute);
    if (!rel || rel.startsWith('..' + sep) || isAbsolute(rel)) throw new Error('Package path escaped repository');
    const stat = lstatSync(absolute);
    // Do not follow junctions/symlinks into private data or outside the checkout.
    if (stat.isSymbolicLink()) throw new Error(`Package input is a symlink: ${path}`);
    if (stat.isDirectory()) for (const child of readdirSync(absolute).sort()) visit(path + '/' + child);
    else if (stat.isFile()) files.push(path);
    else throw new Error(`Unsupported package input: ${path}`);
  }
  for (const rootPath of roots) {
    if (!existsSync(resolve(base, ...rootPath.split('/')))) throw new Error(`Missing build input: ${rootPath}`);
    visit(rootPath);
  }
  return files.sort();
}

export function validatePackageEntries(entries, expected) {
  const unique = new Set(entries);
  if (unique.size !== entries.length || entries.length !== expected.length || entries.some(path => !allowedPackagePath(path)) || expected.some(path => !unique.has(path))) {
    throw new Error('Archive does not match the source-only deployment manifest');
  }
}

function tar(args, cwd) {
  const result = spawnSync('tar', args, { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error('tar packaging/validation failed: ' + (result.error?.message ?? result.stderr));
  return result.stdout;
}

export function createPackage(root, output) {
  const base = resolve(root), destination = resolve(output), list = destination + '.' + randomUUID() + '.files';
  if (existsSync(destination)) throw new Error('Refusing to replace an existing deployment archive');
  const files = packageFiles(base);
  // tar reads file names literally and does not recurse beyond this reviewed manifest.
  // No name can begin with '-' because every entry starts with an allowlisted root.
  writeFileSync(list, files.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  let reserved = false;
  try {
    // Reserve the destination so the caller never silently replaces another release.
    closeSync(openSync(destination, 'wx', 0o600));
    reserved = true;
    tar(['-czf', destination, '--no-recursion', '-T', list], base);
    const entries = tar(['-tzf', destination], base).split(/\r?\n/).filter(Boolean).map(p => p.replace(/^\.\//, ''));
    validatePackageEntries(entries, files);
    return { path: destination, files: files.length };
  } catch (error) {
    if (reserved && existsSync(destination)) unlinkSync(destination);
    throw error;
  } finally {
    unlinkSync(list);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== '--root' || args[2] !== '--output') throw new Error('Usage: node deploy/package.mjs --root REPOSITORY --output ARCHIVE.tar.gz');
  console.log(JSON.stringify(createPackage(args[1], args[3])));
}
