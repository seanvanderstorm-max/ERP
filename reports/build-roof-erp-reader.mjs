// Render only authored planning documents. Recovered source code is not embedded.
import {readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const modules = process.argv[2];
if (!modules) throw new Error('Pass the bundled node_modules directory as the first argument.');
const require = createRequire(resolve(modules, '__roof_reader__.cjs'));
const {marked} = await import(pathToFileURL(require.resolve('marked')).href);
const files = [
  ['master', 'Master build specification', 'ROOF-ERP-MASTER-BUILD-PROMPT-V2.md'],
  ['phases', 'Phase execution prompts', 'ROOF-ERP-PHASE-EXECUTION-PROMPTS.md'],
  ['research', 'Research and gap assessment', 'ROOF-ERP-RESEARCH-AND-SOURCE-ASSESSMENT.md'],
];
const stats = JSON.parse(readFileSync(resolve(here, 'ROOF-ERP-DELIVERY-VERIFICATION.json'), 'utf8'));
const escape = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nav = [];
const sections = files.map(([id,title,file]) => {
  let serial = 0;
  let html = marked.parse(readFileSync(resolve(here,file),'utf8'), {gfm:true});
  html = html.replace(/<h2>([\s\S]*?)<\/h2>/g, (_,label) => {
    const anchor = `${id}-${++serial}`;
    const plain = label.replace(/<[^>]*>/g,'');
    nav.push(`<a href="#${anchor}">${escape(plain)}</a>`);
    return `<h2 id="${anchor}">${label}</h2>`;
  });
  return `<section id="${id}" class="document"><div class="eyebrow">${escape(title)}</div>${html}</section>`;
}).join('\n');
const words = stats.documents.reduce((n,d)=>n+d.words,0);
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ROOF ERP — Master Blueprint</title>
<style>
:root{--ink:#163044;--muted:#576c7c;--nav:#112936;--line:#dce4e9;--accent:#008975;--paper:#fff;--bg:#edf2f5}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:24px}body{margin:0;color:var(--ink);background:var(--bg);font:16px/1.68 'Segoe UI',Arial,sans-serif}a{color:#006b82;text-underline-offset:3px}a:hover{color:var(--accent)}
aside{position:fixed;inset:0 auto 0 0;width:290px;background:var(--nav);color:white;padding:28px 22px;overflow:auto}aside .brand{font-size:25px;font-weight:750;letter-spacing:3px}aside p{font-size:13px;color:#b7cbd4}aside nav a{display:block;font-size:12px;line-height:1.45;padding:7px 0;color:#cadddf;text-decoration:none;border-bottom:1px solid #ffffff10}aside nav a:hover{color:white}aside .top{display:block;margin:13px 0;color:#6ce0bc;font-size:13px}
main{margin-left:290px;padding:40px 4vw 90px;max-width:1500px}.cover,.document{background:var(--paper);padding:48px 54px;box-shadow:0 4px 25px #20334809;border:1px solid var(--line);border-radius:12px;margin:0 0 26px}.cover{border-top:7px solid var(--accent)}.eyebrow{text-transform:uppercase;letter-spacing:2px;font-weight:700;font-size:11px;color:var(--accent)}.cover h1{font-size:48px;line-height:1.1;letter-spacing:-1.7px;max-width:800px}.lead{font-size:20px;max-width:760px}.meta{color:var(--muted);font-size:14px}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:26px 0}.metric{background:#f0f7f6;border:1px solid #dbeae6;border-radius:8px;padding:16px}.metric b{font-size:27px;display:block;line-height:1.3}.metric span{font-size:12px;color:var(--muted)}.downloads{display:flex;flex-wrap:wrap;gap:10px}.downloads a{padding:9px 13px;background:#f2f5f7;border-radius:5px;text-decoration:none;font-size:13px}.status{border-left:4px solid #d09a28;padding:12px 18px;background:#fff9e9;font-size:14px}
h1{font-size:30px;line-height:1.25;letter-spacing:-.6px}h2{font-size:24px;line-height:1.3;letter-spacing:-.4px;margin:52px 0 17px;padding-top:16px;border-top:2px solid var(--line)}h3{font-size:19px;margin-top:28px}p{margin:13px 0}strong{font-weight:650}ul,ol{padding-left:25px}li{margin:6px 0}table{border-collapse:collapse;width:100%;font-size:12px;line-height:1.5;margin:22px 0;overflow-wrap:anywhere}th{background:#e8f1f3;text-align:left;font-weight:700}td,th{padding:10px;border:1px solid var(--line);vertical-align:top}tr:nth-child(even) td{background:#fafcfd}code{font-size:.9em;background:#eff3f5;padding:2px 4px}hr{border:0;border-top:1px solid var(--line);margin:35px 0}.actions{display:flex;justify-content:flex-end;margin-bottom:14px}button{border:0;border-radius:6px;background:var(--ink);color:#fff;padding:10px 16px;font:inherit;font-size:13px;cursor:pointer}
@media(max-width:1100px){aside{width:235px}main{margin-left:235px;padding:24px}.cover,.document{padding:30px}.cover h1{font-size:38px}.metrics{grid-template-columns:repeat(2,1fr)}}
@media(max-width:750px){aside{position:relative;width:100%;padding:20px}aside nav{display:none}main{margin-left:0;padding:14px}.cover,.document{padding:24px 18px}.cover h1{font-size:34px}table{display:block;overflow:auto}h2{font-size:22px}}
@media print{@page{size:Letter;margin:.7in .65in}body{background:#fff;color:#172c39;font-size:9.5pt;line-height:1.42}aside,.actions,.downloads{display:none}main{margin:0;padding:0;max-width:none}.cover,.document{border:0;box-shadow:none;border-radius:0;padding:0;margin:0}.cover{break-after:page}.cover h1{font-size:38pt}.document{break-before:page}.document h1{font-size:22pt}h2{font-size:16pt;break-after:avoid;margin-top:24pt;padding-top:8pt}h3{break-after:avoid;font-size:12pt}p,li{orphans:3;widows:3}table{font-size:7.4pt;line-height:1.3;display:table}tr{break-inside:avoid}thead{display:table-header-group}td,th{padding:5pt}a{color:inherit;text-decoration:underline}.metrics{grid-template-columns:repeat(4,1fr)}.metric{padding:10px}.status{font-size:9pt}.eyebrow{font-size:8pt}code{overflow-wrap:anywhere}}
</style></head><body>
<aside><div class="brand">ROOF / ERP</div><p>Master blueprint · US first<br>October 16, 2026</p><a class="top" href="#overview">Overview and downloads</a><nav aria-label="Document contents">${nav.join('\n')}</nav></aside>
<main><div class="actions"><button type="button" onclick="window.print()">Print / save as PDF</button></div>
<header class="cover" id="overview"><div class="eyebrow">Product architecture / accounting / phased delivery</div><h1>One connected roofing business.</h1><p class="lead">A comprehensive AI build specification linking measurement, sales, production, financial control, and the lifetime roof record.</p><p class="meta">US-first rollout. Sage-informed accounting depth. Original implementation with explicit evidence and release gates.</p>
<div class="metrics"><div class="metric"><b>${stats.capability_families}</b><span>capability families</span></div><div class="metric"><b>12</b><span>rollout phases</span></div><div class="metric"><b>40</b><span>acceptance scenarios</span></div><div class="metric"><b>${words.toLocaleString()}</b><span>words across three documents</span></div></div>
<p class="status">Planning delivery: the specified ERP modules are future work. Existing software and research limits are identified in the source assessment. The source checklist contains pending review items; it is not a completed parity audit.</p>
<h3>Start with the master, then activate one phase.</h3><p>The master defines scope and engineering obligations. Phase prompts create controlled implementation increments. Registers provide requirement and evidence tracking.</p><div class="downloads">
<a href="ROOF-ERP-MASTER-BUILD-PROMPT-V2.md">Master Markdown</a><a href="ROOF-ERP-REQUIREMENTS.csv">Requirements CSV</a><a href="ROOF-ERP-ACCEPTANCE-SCENARIOS.csv">Acceptance CSV</a><a href="ROOF-ERP-SAGE-SOURCE-COVERAGE.csv">Sage source checklist</a><a href="ROOF-ERP-DELIVERY-VERIFICATION.json">Delivery verification</a></div></header>
${sections}</main></body></html>`;
writeFileSync(resolve(here,'ROOF-ERP-MASTER-BLUEPRINT.html'),html);
console.log(JSON.stringify({html:'ROOF-ERP-MASTER-BLUEPRINT.html',tocEntries:nav.length,bytes:Buffer.byteLength(html),words}));
