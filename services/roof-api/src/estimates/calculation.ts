import {validateBoundLine} from './quantity-conversion.js';
import {ApiError} from '../domain/errors.js';
type Values=Record<string,any>;
export const ENGINE_VERSION='estimate-v1';
const cap=100000000000000n;
const fail=(s:string):never=>{throw new ApiError('INVALID_ESTIMATE',400,s);};
export function exact(v:Values,keys:string[],required=keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k))||required.some(k=>!Object.hasOwn(v,k)))fail('Invalid or missing estimate fields');}
export function estimateText(v:unknown,max:number,required=false){if(typeof v!=='string'||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)||required&&!v.trim())fail('Invalid or missing estimate text');return String(v).trim();}
function decimal(v:unknown,places:number,max:bigint,positive=false):{value:bigint;text:string}|null{
 if(v===null)return null;
 if(typeof v!=='string'||!new RegExp(`^(?:0|[1-9]\\d*)(?:\\.\\d{1,${places}})?$`).test(v)||v.length>24)fail('Use bounded plain decimal strings; no exponents or negative values');
 const [whole,fraction='']=String(v).split('.'),value=BigInt(whole!)*10n**BigInt(places)+BigInt(fraction.padEnd(places,'0'));
 if(value>max||positive&&value===0n)fail('Decimal value is outside the supported range');
 const trimmed=fraction.replace(/0+$/,'');return {value,text:whole+(trimmed?'.'+trimmed:'')};
}
const round=(n:bigint,d:bigint)=>n<0n?-((-n+d/2n)/d):(n+d/2n)/d;
function bounded(n:bigint){if(n>cap||n< -cap)fail('Estimate amount exceeds the supported limit');return n;}
function key(v:unknown){if(typeof v!=='string'||!/^[-A-Za-z0-9_]{1,64}$/.test(v))fail('Stable assembly and line keys required');return String(v);}
function date(v:unknown){if(v===null)return null;if(typeof v!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail('Valid price as-of date required');return String(v);}
export function normalizeCommercial(input:Values,source:Values){
 exact(input,['assemblies','discount','taxPolicy']);if(!Array.isArray(input.assemblies)||input.assemblies.length>20)fail('At most 20 assemblies are supported');
 const discount=decimal(input.discount,2,cap);if(!discount)fail('An explicit discount, including zero, is required');
 exact(input.taxPolicy,['status','ratePercent','reason']);const tax=input.taxPolicy;
 if(!['unresolved','not_applicable','explicit'].includes(tax.status))fail('Explicit tax policy state required');
 const rate=decimal(tax.ratePercent,2,10000n);if(tax.status!=='explicit'&&rate!==null)fail('Only explicit tax policies may specify a rate');
 const taxPolicy={status:tax.status,ratePercent:rate?.text??null,reason:estimateText(tax.reason,2000)};
 const assemblyKeys=new Set(),lineKeys=new Set();let count=0;
 const assemblies=input.assemblies.map((a:Values)=>{
  exact(a,['key','label','notes','lines']);const assemblyKey=key(a.key);if(assemblyKeys.has(assemblyKey))fail('Duplicate assembly key');assemblyKeys.add(assemblyKey);
  if(!Array.isArray(a.lines)||a.lines.length>100)fail('At most 100 component lines are supported');
  const lines=a.lines.map((l:Values)=>{
   if(++count>100)fail('At most 100 component lines are supported');
   exact(l,['key','label','category','quantity','unit','quantityBasis','measurementIndex','sourceNote','wastePercent','unitCost','priceProvenance','pricing','taxClass','notes','takeoffBinding'],['key','label','category','quantity','unit','quantityBasis','measurementIndex','sourceNote','wastePercent','unitCost','priceProvenance','pricing','taxClass','notes']);const lineKey=key(l.key);if(lineKeys.has(lineKey))fail('Duplicate line key');lineKeys.add(lineKey);
   if(!['material','labor','equipment','subcontract','other'].includes(l.category))fail('Explicit cost category required');
   if(l.unit!==null&&!['ft','sq_ft','squares','in','count','hour','day','each','lot'].includes(l.unit))fail('Unsupported or ambiguous unit');
   const qty=decimal(l.quantity,6,1000000000000n,true),cost=decimal(l.unitCost,4,10000000000n),waste=decimal(l.wastePercent,2,10000n);
   if(!waste)fail('Explicit waste percentage required');if(['count','each'].includes(l.unit)&&qty&&qty.value%1000000n!==0n)fail('Count and each quantities must be whole numbers');
   if(!['unresolved','estimated','inspection_verified','takeoff_reviewed'].includes(l.quantityBasis))fail('Explicit quantity basis required');
   if(l.measurementIndex!==null&&(!Number.isInteger(l.measurementIndex)||l.measurementIndex<0||l.measurementIndex>29))fail('Invalid inspection measurement reference');
   if(l.quantityBasis==='inspection_verified'){
    const m=source?.findings?.measurements?.[l.measurementIndex];if(!m||m.basis!=='verified'||m.unit!==l.unit||!qty)fail('Verified quantity must reference a matching pinned inspection measurement');
    const measured=decimal(String(m.value),6,1000000000000n,true);if(!measured||measured.value!==qty!.value)fail('Verified quantity must equal its pinned measurement; record derivations as estimated assumptions');
   }else if(l.measurementIndex!==null)fail('Only inspection-verified quantities may link a measurement');
   exact(l.priceProvenance,['kind','reference','asOf']);const p=l.priceProvenance;if(!['unresolved','manual','supplier_quote'].includes(p.kind))fail('Explicit price provenance required');
   const priceProvenance={kind:p.kind,reference:estimateText(p.reference,1000),asOf:date(p.asOf)};
   exact(l.pricing,['mode','markupPercent','unitPrice']);const pricing=l.pricing;if(!['markup','manual'].includes(pricing.mode))fail('Explicit customer pricing mode required');
   const markup=decimal(pricing.markupPercent,2,100000n),sell=decimal(pricing.unitPrice,4,10000000000n);
   if(pricing.mode==='markup'&&sell!==null||pricing.mode==='manual'&&markup!==null)fail('Do not mix markup and manual customer pricing');
   if(!['unresolved','taxable','non_taxable'].includes(l.taxClass))fail('Explicit line tax classification required');
   if(tax.status==='not_applicable'&&l.taxClass==='taxable')fail('A taxable line conflicts with a not-applicable tax decision');
   if(l.takeoffBinding)validateBoundLine(l);else if(l.quantityBasis==='takeoff_reviewed')fail('Takeoff quantity basis requires retained binding evidence');
   return {...(l.takeoffBinding?{takeoffBinding:l.takeoffBinding}:{}),key:lineKey,label:estimateText(l.label,200,true),category:l.category,quantity:qty?.text??null,unit:l.unit,quantityBasis:l.quantityBasis,measurementIndex:l.measurementIndex,sourceNote:estimateText(l.sourceNote,2000),wastePercent:waste!.text,unitCost:cost?.text??null,priceProvenance,pricing:{mode:pricing.mode,markupPercent:markup?.text??null,unitPrice:sell?.text??null},taxClass:l.taxClass,notes:estimateText(l.notes,2000)};
  });return {key:assemblyKey,label:estimateText(a.label,200,true),notes:estimateText(a.notes,2000),lines};
 });return {assemblies,discount:discount!.text,taxPolicy};
}
export function calculateEstimate(input:Values,source:Values){
 const data=normalizeCommercial(input,source),unresolved:{lineKey?:string;code:string;message:string}[]=[];
 const issue=(code:string,message:string,lineKey?:string)=>unresolved.push({...(lineKey?{lineKey}:{}),code,message});
 const raw:{key:string;assemblyKey:string;category:string;cost:bigint|null;sale:bigint|null;discount:bigint;tax:bigint|null;taxClass:string}[]=[];
 for(const a of data.assemblies){if(!a.lines.length)issue('EMPTY_ASSEMBLY',`Add component lines to ${a.label}`);for(const l of a.lines){
  const q=decimal(l.quantity,6,1000000000000n,true),w=decimal(l.wastePercent,2,10000n)!,c=decimal(l.unitCost,4,10000000000n),p=l.priceProvenance;
  if(!q||!l.unit)issue('QUANTITY_REQUIRED','Resolve quantity and unit',l.key);
  if(l.quantityBasis==='unresolved'||l.quantityBasis==='estimated'&&!l.sourceNote)issue('QUANTITY_BASIS_REQUIRED','Record quantity basis and assumptions',l.key);
  const costResolved=!!c&&p.kind!=='unresolved'&&!!p.reference&&!!p.asOf;
  if(!costResolved)issue('PRICE_REQUIRED','Resolve cost, price provenance/reference and as-of date',l.key);
  const extended=(price:bigint)=>bounded(round(q!.value*(10000n+w.value)*price*100n,100000000000000n));
  const cost=q&&l.unit&&costResolved?extended(c!.value):null;
  let sale:bigint|null=null;
  if(l.pricing.mode==='markup'){const m=decimal(l.pricing.markupPercent,2,100000n);if(cost!==null&&m)sale=bounded(round(cost*(10000n+m.value),10000n));else issue('SALE_REQUIRED','Resolve markup and its cost basis',l.key);}
  else{const s=decimal(l.pricing.unitPrice,4,10000000000n);if(q&&l.unit&&s)sale=extended(s.value);else issue('SALE_REQUIRED','Resolve customer unit price and quantity',l.key);}
  if(l.taxClass==='unresolved')issue('TAX_CLASS_REQUIRED','Resolve line tax classification',l.key);
  raw.push({key:l.key,assemblyKey:a.key,category:l.category,cost,sale,discount:0n,tax:null,taxClass:l.taxClass});
 }}
 if(!raw.length)issue('LINES_REQUIRED','Add at least one component line');
 const cost=raw.length&&raw.every(l=>l.cost!==null)?bounded(raw.reduce((n,l)=>n+l.cost!,0n)):null;
 const subtotal=raw.length&&raw.every(l=>l.sale!==null)?bounded(raw.reduce((n,l)=>n+l.sale!,0n)):null;
 const discount=decimal(data.discount,2,cap)!.value;
 if(subtotal!==null&&discount>subtotal)fail('Discount exceeds customer subtotal');
 if(subtotal===null&&discount>0n)issue('DISCOUNT_BASIS_REQUIRED','Resolve customer prices before allocating a discount');
 if(subtotal!==null&&subtotal>0n){
  const allocations=raw.map(l=>({line:l,remainder:(discount*l.sale!)%subtotal,base:(discount*l.sale!)/subtotal}));let remaining=discount-allocations.reduce((n,a)=>n+a.base,0n);
  allocations.sort((a,b)=>a.remainder===b.remainder?(a.line.key<b.line.key?-1:a.line.key>b.line.key?1:0):a.remainder>b.remainder?-1:1);
  for(const a of allocations){a.line.discount=a.base+(remaining>0n?1n:0n);if(remaining>0n)remaining--;}
 }
 const rate=decimal(data.taxPolicy.ratePercent,2,10000n),taxResolved=data.taxPolicy.status!=='unresolved'&&!!data.taxPolicy.reason&&(data.taxPolicy.status==='not_applicable'||rate!==null);
 if(!taxResolved)issue('TAX_POLICY_REQUIRED','Record an explicit tax decision, rate when applicable, and reason');
 for(const l of raw)if(l.sale!==null&&subtotal!==null&&taxResolved&&l.taxClass!=='unresolved')l.tax=l.taxClass==='taxable'?bounded(round((l.sale-l.discount)*rate!.value,10000n)):0n;
 const tax=raw.length&&raw.every(l=>l.tax!==null)?bounded(raw.reduce((n,l)=>n+l.tax!,0n)):null,net=subtotal===null?null:subtotal-discount,profit=cost===null||net===null?null:net-cost;
 return {engineVersion:ENGINE_VERSION,currency:'USD',costCents:cost?.toString()??null,salesSubtotalCents:subtotal?.toString()??null,discountCents:discount.toString(),netSalesCents:net?.toString()??null,taxCents:tax?.toString()??null,totalCents:net!==null&&tax!==null?bounded(net+tax).toString():null,grossProfitCents:profit?.toString()??null,marginBps:profit!==null&&net!==null&&net>0n?round(profit*10000n,net).toString():null,costByCategory:Object.fromEntries(['material','labor','equipment','subcontract','other'].map(category=>{const lines=raw.filter(l=>l.category===category);return [category,lines.every(l=>l.cost!==null)?lines.reduce((n,l)=>n+l.cost!,0n).toString():null];})),lines:raw.map(l=>({key:l.key,assemblyKey:l.assemblyKey,costCents:l.cost?.toString()??null,salesCents:l.sale?.toString()??null,discountCents:l.discount.toString(),netSalesCents:l.sale===null?null:(l.sale-l.discount).toString(),taxCents:l.tax?.toString()??null})),unresolved};
}

