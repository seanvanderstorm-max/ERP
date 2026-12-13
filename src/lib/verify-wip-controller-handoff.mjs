// Standalone verifier for the downloaded controller handoff. Uses the same public JSON format in Node and the browser.
const format='roofus-wip-controller-handoff-v1';
const hashPattern=/^[a-f0-9]{64}$/;
const figureKeys=['earnedCents','grossBilledCents','retainedIncludedCents','billedExcludingRetainageCents','positionCents',
  'overbilledCents','underbilledCents','externalControlCents','differenceCents','openDifferenceCents'];

function check(ok,reason){if(!ok)throw new Error(reason);}
function obj(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}
function canonical(v){
  if(Array.isArray(v))return v.map(canonical);
  if(obj(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
  return v;
}
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function cents(v){
  check(typeof v==='string'&&/^(0|-?[1-9]\d*)$/.test(v),'A workpaper contains an invalid whole-cent amount.');
  return BigInt(v);
}
function unique(values,description){check(new Set(values).size===values.length,'Duplicate '+description+'.');}
function array(v,name){check(Array.isArray(v),'Missing '+name+'.');return v;}
function pin(ref,event,label){
  check(ref?.id===event?.id&&ref?.revision===event?.revision&&ref?.sha256===event?.sha256&&hashPattern.test(event?.sha256),
    'The '+label+' source edition does not match its frozen reference.');
}
async function digestBody(v,label){
  check(obj(v)&&hashPattern.test(v.sha256),'Missing checksum for '+label+'.');
  const {sha256,...body}=v;
  const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical(body))));
  const hex=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  check(hex===sha256,'Checksum mismatch in '+label+'.');
}
function fields(record,expected,label){
  check(obj(record),'Missing '+label+'.');
  for(const [key,value] of Object.entries(expected)){
    const normalized=typeof value==='bigint'?String(value):value;
    check(record[key]===normalized,label+' does not reconcile for '+key+'.');
  }
}
function billingAmounts(bill){
  const groups=array(bill.items,'gross billing source lines'),byKey=new Map(),reversed=new Map();
  let invoice=0n,credit=0n,reversal=0n,held=0n,tax=0n;
  for(const g of groups){
    const s=g.source;
    check(g.status==='available'&&obj(s)&&typeof g.key==='string'&&s.economicKey===g.key&&!byKey.has(g.key),'Unresolved or repeated gross billing line.');
    check(s.jobId===bill.jobId&&s.branchId===bill.branchId&&s.billingDate<=bill.cutoff&&s.bookStatus==='externally_recorded','Billing source does not belong to this job and cutoff.');
    const reports=array(g.reports,'billing reports');check(reports.length>0&&reports.some(r=>equal(r,s)),'Missing the selected original billing line.');
    for(const r of reports){
      check(r.economicKey===g.key&&r.jobId===bill.jobId&&r.branchId===bill.branchId&&hashPattern.test(r.sha256)&&
        ['kind','grossCents','retainedCents','taxCents','billingDate'].every(k=>r[k]===s[k]),'Corroborating billing reports disagree.');
    }
    const gross=cents(s.grossCents),hold=cents(s.retainedCents),declaredTax=cents(s.taxCents),direction=gross||declaredTax;
    check(direction!==0n&&hold*direction>=0n&&declaredTax*direction>=0n&&(hold<0n?-hold:hold)<=(gross<0n?-gross:gross),'Invalid signed retainage or tax on a billing line.');
    if(s.kind==='invoice'){check(direction>0n,'Invoice has the wrong sign.');invoice+=gross;}
    else if(s.kind==='credit'){check(direction<0n,'Credit has the wrong sign.');credit+=gross;}
    else{check(s.kind==='reversal'&&typeof g.reversesKey==='string','Missing original billing line for a reversal.');reversal+=gross;
      const r=reversed.get(g.reversesKey)??[0n,0n,0n,0n];[gross,hold,declaredTax,gross-hold].forEach((n,i)=>r[i]+=n);reversed.set(g.reversesKey,r);}
    byKey.set(g.key,s);held+=hold;tax+=declaredTax;
  }
  for(const [key,r] of reversed){
    const s=byKey.get(key);check(s&&s.kind!=='reversal','A reversed billing line is missing.');
    const gross=cents(s.grossCents),retained=cents(s.retainedCents);
    for(const [i,n] of [gross,retained,cents(s.taxCents),gross-retained].entries()){
      check(r[i]*n<=0n&&(r[i]<0n?-r[i]:r[i])<=(n<0n?-n:n),'Reversals exceed the original billing line.');
    }
  }
  const gross=invoice+credit+reversal;
  fields(bill.totals,{invoiceGrossCents:invoice,creditGrossCents:credit,reversalGrossCents:reversal,grossBilledCents:gross,
    retainedIncludedCents:held,taxCents:tax,netDueBeforePaymentsCents:gross-held+tax},'Billing reconciliation');
  return {gross,held};
}
function earnedAmount(row){
  const c=row.position.candidate,allocations=array(row.acceptances,'customer acceptances');
  pin(c.earned.price,row.price,'signed price');
  if(c.method==='cost_to_cost'){
    check(row.measurement?.decision==='accept'&&row.forecast&&allocations.length===0,'Missing accepted cost-to-cost measurement.');
    pin(c.earned.measurement,row.measurement,'earned work');pin(c.earned.forecast,row.forecast,'cost forecast');
    const m=row.measurement.data,forecast=row.forecast.totals,price=cents(row.price.data.closingCents);
    pin(m.position.price,row.price,'measurement price');pin(m.position.forecast,row.forecast,'measurement forecast');
    const actual=cents(forecast.eligibleActualCents),estimate=cents(forecast.eligibleForecastCents);
    check(actual>=0n&&estimate>0n&&price>=0n,'Unusable cost-to-cost basis.');
    const raw=(2n*price*actual+estimate)/(2n*estimate);
    if(actual>estimate)check(m.ceiling?.decision==='apply_contract_ceiling','Missing approved completion ceiling.');
    const earned=actual>estimate?price:raw;
    fields(m,{status:'available',eligibleActualCents:actual,eligibleForecastCents:estimate,rawEarnedCents:raw,earnedCents:earned},'Earned work');
    return earned;
  }
  check(c.method==='point_in_time_acceptance'&&row.measurement===null&&row.forecast===null,'Unknown or mixed recognition method.');
  const pins=array(c.earned.acceptances,'accepted obligation pins');
  check(pins.length===allocations.length,'Missing customer acceptance evidence.');
  unique(allocations.map(e=>e.obligation.code),'accepted obligation');
  let earned=0n;
  for(const e of allocations){pin(pins.find(p=>p.id===e.id),e,'customer acceptance');
    check(e.decision==='verify'&&e.mode==='observed'&&e.acceptedDate<=row.position.cutoff&&cents(e.allocatedCents)>=0n,'Unverified or undated customer acceptance.');earned+=cents(e.allocatedCents);}
  return earned;
}
async function checkWorkpaper(row,scope){
  const job=row.job,close=row.close,frozen=close?.candidate,p=row.position?.candidate;
  check(obj(job)&&typeof job.id==='string'&&frozen?.currency==='USD'&&p?.currency==='USD'&&frozen.cutoff===scope.cutoff&&p.cutoff===scope.cutoff,
    'Workpaper has a missing or different cutoff or currency.');
  check(close.action==='review_close'&&close.decision==='accept'&&row.position.decision==='accept','Workpaper close or position lacks independent acceptance.');
  const events=[close,row.position,row.billing,row.price,row.rollforward,...array(row.acceptances,'acceptances'),...array(row.openItems,'open differences'),
    ...[row.measurement,row.forecast,row.control,row.retainage].filter(e=>e!==null)];
  for(const e of events){
    check(obj(e)&&e.jobId===job.id&&e.branchId===scope.branchId&&typeof e.id==='string'&&Number.isSafeInteger(e.revision)&&e.revision>0,'Source edition is outside this job or branch.');
    await digestBody(e,'source '+e.id);
  }
  await digestBody(frozen,'frozen close');await digestBody(p,'accepted position');
  check(frozen.jobId===job.id&&close.cutoff===scope.cutoff&&row.position.cutoff===scope.cutoff&&row.billing.cutoff===scope.cutoff&&row.rollforward.cutoff===scope.cutoff,'Mismatched source cutoff.');
  for(const k of ['position','billing','price','rollforward','measurement','forecast','control','retainage']){
    if(row[k]===null)check(frozen[k]===null,'Missing frozen '+k+'.');else pin(frozen[k],row[k],k);
  }
  const expectedPaths={close:'/v1/jobs/'+job.id+'/wip-workpaper/positions/'+scope.cutoff+'/close/revisions/'+close.revision,
    acceptances:frozen.acceptances.map(a=>a.apiPath),openItems:frozen.openItems.map(i=>i.apiPath)};
  for(const k of ['position','billing','price','rollforward','measurement','forecast','control','retainage'])expectedPaths[k]=frozen[k]?.apiPath??null;
  check(equal(expectedPaths,row.sourcePaths)&&Object.values(expectedPaths).flat().every(v=>v===null||typeof v==='string'&&v.startsWith('/v1/jobs/'+job.id+'/')&&!v.includes('..')),
    'Source paths differ from the frozen workpaper.');
  pin(p.billing,row.billing,'gross billing');
  check(frozen.acceptances.length===row.acceptances.length,'Missing frozen customer acceptance.');
  for(const a of row.acceptances)pin(frozen.acceptances.find(h=>h.id===a.id),a,'frozen customer acceptance');
  const {gross,held}=billingAmounts(row.billing),earned=earnedAmount(row),net=earned-gross;
  fields(p.earned,{earnedCents:earned},'Earnings evidence');fields(p.amounts,{earnedCents:earned,grossBilledCents:gross,retainedIncludedCents:held,positionCents:net,
    overbilledCents:net<0n?-net:0n,underbilledCents:net>0n?net:0n},'Job position');
  const roll=row.rollforward.candidate;await digestBody(roll,'rollforward');
  pin(roll.closing.position,row.position,'rollforward ending position');
  const movement=['priceEarnedCents','actualCostEarnedCents','forecastEarnedCents','measurementAdjustmentCents','billingEffectCents'].reduce((n,k)=>n+cents(roll.effects[k]),0n);
  check(roll.tied===true&&cents(roll.effects.netMovementCents)===movement&&cents(roll.opening.positionCents)+movement===net&&cents(roll.closing.positionCents)===net,
    'Rollforward does not tie to the accepted closing position.');
  if(row.retainage){pin(row.retainage.billing,row.billing,'retainage billing');
    fields(row.retainage.amounts,{grossBilledCents:gross,retainedIncludedCents:held,billedExcludingRetainageCents:gross-held,retainageAddedCents:0n},'Customer retainage');}
  let external=null,difference=null;
  if(row.control){
    const control=row.control,report=control.control;pin(control.position,row.position,'accounting control comparison');
    check(control.decision==='accept'&&control.cutoff===scope.cutoff&&report.throughDate===scope.cutoff&&report.currency==='USD'&&
      ['underbilling_positive','overbilling_positive'].includes(report.signConvention),'Incorrect external control cutoff, review or sign convention.');
    external=cents(report.externalCents)*(report.signConvention==='underbilling_positive'?1n:-1n);difference=net-external;
    fields(control.amounts,{roofUsPositionCents:net,normalizedExternalCents:external,differenceCents:difference},'External control');
  }
  check(frozen.controlStatus===(row.control?'accepted':'missing'),'Missing external control disclosure.');
  unique(row.openItems.map(i=>i.itemId),'open difference');check(frozen.openItems.length===row.openItems.length,'Missing frozen open difference.');
  let open=0n;for(const i of row.openItems){
    const h=frozen.openItems.find(r=>r.itemId===i.itemId);pin(h,i,'open difference');
    check(i.status==='open'&&i.date<=scope.cutoff&&i.originCutoff<=scope.cutoff&&h.differenceCents===i.differenceCents,'Incorrect open difference at cutoff.');open+=cents(i.differenceCents);
  }
  const figures={earnedCents:earned,grossBilledCents:gross,retainedIncludedCents:held,billedExcludingRetainageCents:gross-held,positionCents:net,
    overbilledCents:net<0n?-net:0n,underbilledCents:net>0n?net:0n,externalControlCents:external,differenceCents:difference,openDifferenceCents:open};
  fields(row.figures,figures,'Exported workpaper');fields(frozen.figures,figures,'Frozen workpaper');
  return figures;
}

export async function verifyControllerHandoff(pack,expectedPackSha256){
  check(obj(pack)&&pack.format===format&&pack.scope?.currency==='USD'&&typeof pack.scope.branchId==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(pack.scope.cutoff)&&
    pack.financialEffect==='none','Unsupported RoofUs handoff format or scope.');
  await digestBody(pack,'controller handoff');
  const anchored=expectedPackSha256!==undefined&&expectedPackSha256!==null&&expectedPackSha256!=='';
  if(anchored)check(typeof expectedPackSha256==='string'&&hashPattern.test(expectedPackSha256)&&expectedPackSha256===pack.sha256,'The handoff differs from the authenticated receipt checksum.');
  const rows=array(pack.workpapers,'accepted workpapers');unique(rows.map(r=>r.job?.id),'job workpaper');
  const coverage=pack.coverage;
  check(coverage?.population==='branch_jobs_with_cutoff_activity'&&coverage.includedFrozenCount===rows.length&&Number.isSafeInteger(coverage.knownWithoutAcceptedCloseCount)&&
    coverage.knownWithoutAcceptedCloseCount>=0&&typeof coverage.restrictedSourceScope==='boolean','Branch cutoff coverage does not reconcile.');
  const sum=Object.fromEntries(figureKeys.map(k=>[k,0n]));let controls=0,open=0,controlledPosition=0n;
  for(const row of rows){
    const figures=await checkWorkpaper(row,pack.scope);
    for(const k of figureKeys)if(figures[k]!==null)sum[k]+=figures[k];
    if(row.control){controls++;controlledPosition+=figures.positionCents;}open+=row.openItems.length;
  }
  if(!controls){sum.externalControlCents=null;sum.differenceCents=null;}
  fields(pack.totals,{...sum,jobCount:rows.length,controlCount:controls,uncontrolledCount:rows.length-controls,openItemCount:open,controlledPositionCents:controlledPosition},'Handoff totals');
  return {sha256:pack.sha256,cutoff:pack.scope.cutoff,branchId:pack.scope.branchId,jobCount:rows.length,controlCount:controls,openItemCount:open,totals:pack.totals,receiptMatched:anchored};
}

// Vite serves this same source as a downloadable file. Node I/O runs only when invoked as a program.
const runtime=globalThis.process;
if(runtime?.release?.name==='node'&&runtime.argv[1]){
  const nodeImport=specifier=>import(/* @vite-ignore */ specifier);
  nodeImport('node:url').then(async({pathToFileURL})=>{
    if(pathToFileURL(runtime.argv[1]).href!==import.meta.url)return;
    const [file,receipt,...extra]=runtime.argv.slice(2);
    check(file&&!extra.length,'Usage: node verify-roofus-wip.mjs PACK.json [RECEIPT_SHA256]');
    const {readFile}=await nodeImport('node:fs/promises');
    const result=await verifyControllerHandoff(JSON.parse(await readFile(file,'utf8')),receipt);
    runtime.stdout.write(JSON.stringify(result,null,2)+'\n');
  }).catch(error=>{runtime.stderr.write(error.message+'\n');runtime.exitCode=1;});
}
