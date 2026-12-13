import {proposalHash} from '../proposals/presentation.js';
type V=Record<string,any>;
const escape=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const money=(v:string)=>{const n=BigInt(v),a=n<0n?-n:n;return `${n<0n?'-':''}$${a/100n}.${String(a%100n).padStart(2,'0')}`;};
export {escape as escapeHtml,money as formatUsd};
export function deliveryArtifact(p:V){
 const text=(title:string,value:string)=>`<h2>${escape(title)}</h2><p>${escape(value)}</p>`;
 const scope=text(p.template.headings.scope,p.includedScope)+text(p.template.headings.exclusions,p.exclusions)+text(p.template.headings.alternatives,p.alternativesNote);
 const pricing=`<h2>${escape(p.template.headings.pricing)}</h2>`+(p.pricingPresentation==='itemized'?p.lines.map((l:V)=>`<p><strong>${escape(l.label)}</strong> · ${escape(l.quantity)} ${escape(l.unit)} · Net ${money(l.netSalesCents)} · Tax ${money(l.taxCents)}</p>`).join(''):'')+`<dl>${[['Subtotal','salesSubtotalCents'],['Discount (deduction)','discountCents'],['Net price','netSalesCents'],['Tax','taxCents'],['Total USD','totalCents']].map(([label,key])=>`<dt>${label}</dt><dd>${money(p.totals[key!])}</dd>`).join('')}</dl>`;
 const sections={scope,pricing,terms:text(p.template.headings.terms,p.paymentTerms)};
 const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${escape(p.title)}</title><style>body{max-width:760px;margin:32px auto;padding:24px;font:16px system-ui;color:#19313c;background:#fff}h1,h2{color:#087652}p{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7}dt{float:left;clear:left}dd{text-align:right;padding:6px}aside{padding:16px;border:2px solid #b45309;color:#78350f}section{border-bottom:1px solid #cbd5e1;padding:16px 0}</style></head><body><aside>SYNTHETIC TEST ARTIFACT — no customer delivery or legally executed signature.</aside><header><p>${escape(p.companyName)}</p><h1>${escape(p.title)}</h1><p>For ${escape(p.customer.displayName)}\n${escape(p.property.addressLine1)}\n${escape(p.property.city)}, ${escape(p.property.stateCode)} ${escape(p.property.postalCode)}</p><p>Issued ${escape(p.issueDate)} · Valid through ${escape(p.validUntil)}</p></header>${p.template.sectionOrder.map((k:string)=>`<section>${sections[k as keyof typeof sections]}</section>`).join('')}<footer>Renderer delivery-html-v1 · Frozen customer proposal</footer></body></html>`;
 return {html,sha256:proposalHashBytes(html),rendererVersion:'delivery-html-v1'};
}
import {createHash} from 'node:crypto';
export const proposalHashBytes=(value:string)=>createHash('sha256').update(Buffer.from(value,'utf8')).digest('hex');
export {proposalHash};
