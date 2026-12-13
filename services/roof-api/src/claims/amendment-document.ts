import {escapeHtml as html,formatUsd} from '../deliveries/artifact.js';
import type {V} from './amendment-base.js';

/** Preserve v1 rendering so stored customer copies can be verified independently. */
export function renderCustomerAmendmentV1(a:V,doc:V){
  const rows=(kind:string,heading:string)=>{
    const items=a.pricing.items.filter((item:V)=>item.kind===kind);
    if(!items.length)return '';
    const lines=items.map((item:V)=>`<tr><td>${html(item.label)}</td><td>${formatUsd(item.amountCents)}</td></tr>`).join('');
    return `<section><h2>${heading}</h2><table><thead><tr><th scope="col">Description</th><th scope="col">USD</th></tr></thead><tbody>${lines}</tbody></table></section>`;
  };
  return Buffer.from(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${html(a.title)} · ${html(doc.companyName)}</title><style>
body{max-width:46rem;margin:3rem auto;padding:0 1.5rem;color:#182b34;font:16px/1.5 system-ui,sans-serif}
header{border-bottom:3px solid #165746;padding-bottom:1rem}h1,h2{line-height:1.2}h1{margin:.25rem 0 1rem}h2{font-size:1.15rem;margin:1.5rem 0 .5rem}
p,td,dd{overflow-wrap:anywhere}dl{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem}dd{margin:0}
table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:.45rem;border-bottom:1px solid #cad2d0}th:last-child,td:last-child{text-align:right;white-space:nowrap}
footer{margin-top:2rem;border-top:1px solid #6e8980}.total{font-weight:700;font-size:1.15rem}@media print{body{max-width:none;margin:0}tr,dl,footer{break-inside:avoid}}
</style></head><body><header><p>${html(doc.companyName)}</p><p>Proposed contract amendment · Edition ${doc.revision}</p><h1>${html(a.title)}</h1>
<dl><dt>Customer</dt><dd>${html(a.base.customerName)}</dd><dt>Job</dt><dd>${html(doc.jobNumber)} · ${html(doc.jobName)}</dd>
<dt>Original contract</dt><dd>${html(a.base.contractReference)} · Signed ${html(a.base.signedDate)}</dd><dt>Issued</dt><dd>${html(doc.issueDate)}</dd></dl></header>
<section><h2>Proposed change</h2><p>${html(a.description)}</p></section>${rows('addition','Additions')}${rows('deduction','Deductions')}
<p class="total">Net proposed change ${formatUsd(a.pricing.totals.netChangeCents)}</p>${rows('alternate','Quoted alternates')}
<footer><p>Original signed contract amount ${formatUsd(a.base.originalAmountCents)}</p></footer></body></html>\n`,'utf8');
}
export function renderCustomerAmendment(a:V,doc:V){
  const original=renderCustomerAmendmentV1(a,doc);
  if(!a.acceptedCounter)return original;
  const terms='<section><h2>Revised customer terms</h2><p>'+html(a.acceptedCounter.counterTerms)+'</p></section>';
  return Buffer.from(original.toString('utf8').replace('<footer>',()=>terms+'<footer>'),'utf8');
}
