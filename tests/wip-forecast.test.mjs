import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {buildSync} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {commitmentCommand,commitmentPath,forecastAmounts,forecastCommand,forecastDraft,validCommitmentGroup,validForecast,validForecastView} from '../src/lib/wip-forecast.mjs';
import {costCategories} from '../src/lib/wip-cost-inventory.mjs';
import {classPath} from '../src/lib/wip-cost-classification.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},day='2026-10-01',sha='a'.repeat(64);
const pin={id:id(4),revision:1,sha256:sha},proof={kind:'external_reference',reference:'Signed PO-730',sha256:sha};
const s={...pin,jobId:j.id,branchId:j.branchId,customerId:j.customerId,sourceKind:'external_commitment',sourceId:id(6),apiPath:commitmentPath(j)+'/'+id(6)+'/revisions/1',
  sourceSystem:'Supplier ledger',accountReference:'Tarrant',vendorName:'Supplier',reference:'PO-730',lineReference:'1',kind:'purchase_order',category:'materials',commitmentDate:day,asOfDate:day,
  committedCents:'500000',remainingCents:'300000',eligibleForForecast:true};
const group={key:sha,status:'available',source:s,reports:[s]},classification={...pin,apiPath:classPath(j,day)+'/revisions/1'};
const basis={sha256:sha,classification,adjustment:null,scope:{external:'available'},conflicts:false,categories:Object.keys(costCategories).map(category=>({
  category,actualCents:category==='labor'?'3200000':'0',eligibleActualCents:category==='labor'?'3200000':'0',commitmentCents:category==='materials'?'300000':'0'}))};
const r={jobId:j.id,cutoff:day,revision:0,sha256:null,latest:null,latestRestricted:false,latestSummary:null,sourceCurrent:false,basis,canSave:true,financialEffect:'none'};
const zeroFields=()=>Object.fromEntries(Object.keys(costCategories).map(category=>[category,{eligibleCommitmentCents:category==='materials'?'3000':'0',remainingEstimateCents:category==='labor'?'45000':'0',eligibleRemainingEstimateCents:category==='labor'?'45000':'0',basis:'Verified schedule and supplier balances.'}]));
test('converted contracts and directly entered jobs keep their respective forecast entry points',()=>{
  const workspace=buildSync({entryPoints:['src/ProtectedWorkspace.jsx'],outdir:'out',write:false,bundle:true,format:'esm',metafile:true,packages:'external',external:['*?url&no-inline']});
  const imports=file=>workspace.metafile.inputs[file].imports.map(item=>item.path);
  assert.ok(imports('src/ContractsWorkspace.jsx').includes('src/WipForecast.jsx'));
  assert.ok(imports('src/WipPolicyAssignment.jsx').includes('src/WipWorkpaperForecast.jsx'));
  const bundle=buildSync({stdin:{contents:"export {default as contract} from './src/WipForecast.jsx'; export {default as job} from './src/WipWorkpaperForecast.jsx';",resolveDir:process.cwd()},
    bundle:true,format:'cjs',platform:'node',packages:'external',write:false});
  const m={exports:{}};new Function('require','module',bundle.outputFiles[0].text)(createRequire(import.meta.url),m);
  const props={api:{},ctx:{subject:'controller',entityId:id(9),tenantId:id(10),branchIds:[j.branchId],grants:['finance:read','finance:entity','commercial-schedules:read']}};
  assert.match(renderToStaticMarkup(React.createElement(m.exports.contract,{...props,record:{id:id(11),jobId:j.id}})),/Open WIP forecast/);
  assert.match(renderToStaticMarkup(React.createElement(m.exports.job,{...props,job:j,cutoff:day})),/Open cost forecast/);
});
test('observed remaining obligations are independently bounded and future credits retain their sign',()=>{
  const form={...s,committed:'5000',remaining:'3000',description:'Remaining supplier balance',evidence:proof};assert.equal(commitmentCommand(null,form,day).remainingCents,'300000');
  assert.throws(()=>commitmentCommand(null,{...form,remaining:'5000.01'},day),/remaining amount/);assert.ok(validCommitmentGroup(group,j,day));
  const d=zeroFields();d.other.remainingEstimateCents='-5.50';d.other.eligibleRemainingEstimateCents='-3.25';assert.equal(forecastCommand(r,d,'').categories.find(c=>c.category==='other').eligibleRemainingEstimateCents,'-325');
  d.other.eligibleRemainingEstimateCents='-5.51';assert.throws(()=>forecastCommand(r,d,''),/Eligible amounts/);assert.equal(forecastDraft(r).labor.remainingEstimateCents,'');
});
test('actual $32,000 plus $3,000 still committed and $45,000 of other work forecasts $80,000',async()=>{
  assert.ok(await validForecastView(r,j,day));const cmd=forecastCommand(r,zeroFields(),'');
  const categories=basis.categories.map((c,i)=>{const d=cmd.categories[i],etc=BigInt(c.commitmentCents)+BigInt(d.remainingEstimateCents);return {...c,...d,toCompleteCents:String(etc),eligibleToCompleteCents:String(etc),
    forecastCents:String(BigInt(c.actualCents)+etc),eligibleForecastCents:String(BigInt(c.eligibleActualCents)+etc)};});
  const totals=Object.fromEntries(Object.keys(forecastAmounts).map(k=>[k,String(categories.reduce((sum,c)=>sum+BigInt(c[k]),0n))]));
  const body={id:id(7),revision:1,previousSha256:null,jobId:j.id,branchId:j.branchId,customerId:j.customerId,cutoff:day,actor:'controller',createdAt:day+'T18:00:00Z',action:'prepare_forecast',
    classification,adjustment:null,basisSha256:sha,commitments:[group],scope:{external:'available'},categories,totals,reason:null,financialEffect:'none'};
  const e={...body,sha256:await handoffReportHash(body)};assert.ok(await validForecast(e,j,day));assert.equal(e.totals.forecastCents,'8000000');
  assert.equal(await validForecast({...e,totals:{...e.totals,forecastCents:'8200000'}},j,day),false);
  const dup={...body,commitments:[group,group]};assert.equal(await validForecast({...dup,sha256:await handoffReportHash(dup)},j,day),false);
  const simulation={...group,status:'simulation',source:{...s,eligibleForForecast:false,remainingCents:null}};assert.equal(validCommitmentGroup(simulation,j,day),false);
});
test('remove only the same work shared by the estimate and commitment, within both eligible and excluded portions',async()=>{
  const d=zeroFields();d.materials.remainingEstimateCents='4500';d.materials.eligibleRemainingEstimateCents='2900';d.materials.eligibleCommitmentCents='2100';
  const overlap={key:group.key,source:s,amount:'1800',eligible:'1300',basis:'The estimate includes the same roofing membrane on PO-730.'};
  const cmd=forecastCommand(r,d,'',[overlap]);assert.deepEqual(cmd.overlaps[0],{key:sha,sourceSha256:s.sha256,amountCents:'180000',eligibleAmountCents:'130000',basis:overlap.basis});
  assert.throws(()=>forecastCommand(r,d,'',[overlap,overlap]),/only once/);
  assert.throws(()=>forecastCommand(r,d,'',[{...overlap,amount:'2000',eligible:'1000'}]),/gross, eligible or excluded/);
  assert.throws(()=>forecastCommand(r,d,'',[{...overlap,amount:'3000.01'}]),/remaining amount/);
  const rows=cmd.categories.map(v=>{const part=basis.categories.find(c=>c.category===v.category),material=v.category==='materials',overlapCents=material?'180000':'0',eligibleOverlapCents=material?'130000':'0';
    const etc=BigInt(part.commitmentCents)+BigInt(v.remainingEstimateCents)-BigInt(overlapCents),eligibleEtc=BigInt(v.eligibleCommitmentCents)+BigInt(v.eligibleRemainingEstimateCents)-BigInt(eligibleOverlapCents);
    return {...v,...part,overlapCents,eligibleOverlapCents,toCompleteCents:String(etc),eligibleToCompleteCents:String(eligibleEtc),forecastCents:String(etc+BigInt(part.actualCents)),eligibleForecastCents:String(eligibleEtc+BigInt(part.eligibleActualCents))};});
  const totals=Object.fromEntries([...Object.keys(forecastAmounts),'overlapCents','eligibleOverlapCents'].map(k=>[k,String(rows.reduce((n,v)=>n+BigInt(v[k]),0n))]));
  const body={id:id(12),revision:1,previousSha256:null,jobId:j.id,branchId:j.branchId,customerId:j.customerId,cutoff:day,actor:'controller',createdAt:day+'T18:00:00Z',action:'prepare_forecast',
    classification,adjustment:null,basisSha256:sha,commitments:[group],scope:{external:'available'},categories:rows,totals,reason:null,financialEffect:'none',overlaps:[{...cmd.overlaps[0],category:'materials',source:s}]};
  assert.ok(await validForecast({...body,sha256:await handoffReportHash(body)},j,day));assert.equal(rows.find(v=>v.category==='materials').forecastCents,'570000');
  const forged={...body,overlaps:[{...body.overlaps[0],amountCents:'120000'}]};assert.equal(await validForecast({...forged,sha256:await handoffReportHash(forged)},j,day),false);
  assert.throws(()=>forecastCommand({...r,latest:body},d,''),/previously recorded overlap/);
  assert.deepEqual(forecastCommand({...r,latest:body},d,'',[]).overlaps,[]);
});
