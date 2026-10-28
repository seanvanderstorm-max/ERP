import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { resolve, relative, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const rawPath = resolve(process.argv[2] ?? resolve(projectRoot, 'tools/rea/evidence.raw.json'));
const target = process.argv[3] ?? 'src';
const targetPath = resolve(projectRoot, target);
if (!targetPath.startsWith(projectRoot + sep)) throw new Error('Target must be inside project.');
const bytes = readFileSync(rawPath);
const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8';
const text = bytes.toString(encoding).replace(/^\uFEFF/, '');
let evidence;
try { evidence = JSON.parse(text); }
catch { throw new Error('Malformed REA evidence JSON. Inspect the local file; contents are not printed.'); }
if (evidence.operation !== 'analyze_javascript_application' || !evidence.evidence_id || !evidence.subject?.digest?.sha256) {
  throw new Error('Not a recognized REA application-analysis evidence record.');
}
if (resolve(evidence.subject.local_path) !== targetPath) throw new Error('Evidence target differs from requested target.');
const result = evidence.normalized_result;
if (!result?.graph?.nodes || !result.statistics) throw new Error('REA result is missing graph/statistics.');
const sources = result.graph.nodes.filter(n => n.identity?.namespace === 'source-module').map(node => {
  const observation = node.observations.find(o => o.properties?.semantic_role === 'source-module');
  if (!observation?.properties?.path) throw new Error('Source module lacks a path.');
  const sourcePath = observation.properties.path;
  const fullPath = resolve(targetPath, sourcePath);
  if (!fullPath.startsWith(targetPath + sep)) throw new Error('Unexpected module path traversal.');
  const currentHash = createHash('sha256').update(readFileSync(fullPath)).digest('hex');
  return {
    path: sourcePath,
    sha256: node.identity.artifact_sha256,
    currentAtSummary: currentHash === node.identity.artifact_sha256,
    exports: observation.properties.export_names ?? [],
    importRelationships: observation.properties.import_relationships ?? 0,
  };
});
const statistics = result.statistics;
const stale = sources.some(source => !source.currentAtSummary);
const coverage = result.graph.coverage;
const summary = {
  tool: 'REA — Reverse Engineer Anything',
  version: '6.4.0',
  generatedAt: statSync(rawPath).mtime.toISOString(),
  target: relative(projectRoot, targetPath).split(sep).join('/'),
  status: stale ? 'stale' : coverage?.status === 'complete' && statistics.parse_failures === 0 ? 'verified-static-analysis' : 'partial',
  evidenceId: evidence.evidence_id,
  artifactSha256: evidence.subject.digest.sha256,
  sourceUrl: 'https://rea.tools',
  command: `npx --yes rea-agents@6.4.0 analyze-javascript-application ${target} --json`,
  statistics,
  coverage,
  modules: sources,
  findings: [
    { title: 'Real local REA analysis', detail: `REA parsed ${statistics.parsed_javascript_files} JavaScript source file(s), visited ${statistics.visited_ast_nodes} AST nodes, and reported ${statistics.parse_failures} parse failures.` },
    { title: 'Traceable source identity', detail: `Evidence ${evidence.evidence_id} binds the inventoried artifact to SHA-256 ${evidence.subject.digest.sha256}.` },
    { title: 'Export relationships', detail: `Source-module exports: ${sources.map(s => `${s.path}: ${s.exports.join(', ') || '(none)'}`).join('; ')}.` },
    { title: stale ? 'Source changed since analysis' : 'Source hashes checked', detail: stale ? 'At least one analyzed source changed. Rerun tools/rea/analyze.ps1 before relying on this evidence.' : 'Every reported source module still matched its REA source digest when this summary was generated.' },
    { title: 'Static scope', detail: 'This is developer inspection of owned code. It does not prove runtime correctness, database atomicity, financial authorization, or production security. Accounting tests provide separate evidence.' },
  ],
  limitations: evidence.limitations ?? [],
};
mkdirSync(resolve(projectRoot, 'public'), { recursive: true });
writeFileSync(resolve(projectRoot, 'public/rea-evidence.json'), JSON.stringify(summary, null, 2) + '\n');
writeFileSync(resolve(projectRoot, 'tools/rea/evidence.summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ status: summary.status, evidenceId: summary.evidenceId, files: sources.length, output: 'public/rea-evidence.json' }));
if (stale) process.exitCode = 2;
