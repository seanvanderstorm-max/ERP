import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {mkdtemp,readFile,rm,rmdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import {makeOpenReconcilingItem} from './wip-reconciling-fixture.mjs';
import {externalProof} from './wip-billing-fixture.mjs';
import {saveRollforward} from './wip-rollforward-fixture.mjs';
import {freezeCutoff,reviewCloseAction} from './wip-close-fixture.mjs';
import {waitForStaffSessionWindow} from './independent-claim-reviewer.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {locateStaffCutoff} from './wip-measurement-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function canonical(value){
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value!==null&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
  return JSON.stringify(value);
}
async function downloadBytes(page,control){
  const [download]=await Promise.all([page.waitForEvent('download'),control.click()]);
  const parts=[];for await(const bytes of await download.createReadStream())parts.push(bytes);
  return Buffer.concat(parts);
}

async function runDownloadedVerifier(page,area,bytes,receipt){
  const link=area.getByRole('link',{name:'Download offline verifier',exact:true});
  const url=new URL(await link.getAttribute('href'),page.url());
  assert.equal(url.origin,new URL(page.url()).origin);assert.match(url.pathname,/^\/assets\/[A-Za-z0-9_-]+\.mjs$/);
  const [response,moduleBytes]=await Promise.all([page.request.get(url.href),downloadBytes(page,link)]);
  assert.equal(response.status(),200);
  assert.match(response.headers()['content-type'],/javascript/);
  assert.ok((await response.body()).equals(moduleBytes));
  await response.dispose();
  const source=await readFile(new URL('../../../../src/lib/verify-wip-controller-handoff.mjs',import.meta.url));
  assert.ok(moduleBytes.equals(source),'The browser download must match the standalone verifier source byte for byte.');
  const dir=await mkdtemp(path.join(tmpdir(),'roofus-offline-verifier-'));
  const moduleFile=path.join(dir,'verify-roofus-wip.mjs'),packFile=path.join(dir,'handoff.json');
  try{
    await writeFile(moduleFile,moduleBytes);await writeFile(packFile,bytes);
    const {stdout}=await promisify(execFile)(process.execPath,[moduleFile,packFile,receipt.packSha256],{windowsHide:true,timeout:20000});
    const checked=JSON.parse(stdout);
    assert.equal(checked.receiptMatched,true);assert.equal(checked.sha256,receipt.packSha256);
    assert.deepEqual(checked.totals,JSON.parse(bytes).totals);
  }finally{
    await rm(moduleFile,{force:true});await rm(packFile,{force:true});await rmdir(dir);
  }
}

export async function verifyControllerHandoff(page,fixture){
  const item=await makeOpenReconcilingItem(page,fixture,{owner:'Texas controller desk'}),position=item.control.position;
  await waitForStaffSessionWindow(page);
  const roll=await saveRollforward(page,position,'First accepted position anchors the controller handoff.');
  const close=await freezeCutoff(page,fixture,position);
  const branch=fixture.ctx.branchIds[0],path='/v1/branches/'+branch+'/wip-controller-handoff';
  const area=page.getByRole('region',{name:'Controller handoff',exact:true});
  async function preview(){
    await button(page.getByRole('navigation',{name:'Main navigation',exact:true}),'Jobs').click();
    await button(page,'Controller handoff').click();
    await area.getByLabel('Handoff branch',{exact:true}).selectOption(branch);
    await area.getByLabel('Handoff cutoff',{exact:true}).fill(position.cutoff);
    return readOnClick(page,path,button(area,'Preview controller handoff'));
  }
  const showed=await preview();
  await area.getByRole('textbox',{name:'Handoff review reason',exact:true}).fill('Verified the approved job, signed contract, billing, QuickBooks control and outstanding investigation.');
  const {receipt}=await savedCommand(page,path+'/reviews',()=>button(area,'Issue controller handoff receipt').click());
  assert.equal(receipt.packSha256,showed.pack.sha256);
  const [response,bytes]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===receipt.downloadPath),
    downloadBytes(page,button(area,'Download reviewed handoff').first())]);
  if(process.env.ROOF_RETAIN_SYNTHETIC_HANDOFF==='1'&&process.env.ROOF_BROWSER_SYNTHETIC==='roof_phase2a_synthetic'){
    const privateDir=new URL('../../../../.private/segments/',import.meta.url);
    const stem=fixture.phase==='P7KT1'?'kt1-fixture-':'kt-fixture-';
    await writeFile(new URL(stem+'pack.json',privateDir),bytes);
    await writeFile(new URL(stem+'receipt.json',privateDir),JSON.stringify(receipt,null,2)+'\n');
  }
  assert.equal(response.status(),200);assert.equal(response.headers()['x-content-sha256'],hash(bytes));
  assert.equal(response.headers()['x-roofus-pack-sha256'],receipt.packSha256);
  assert.equal(bytes.byteLength,Number(receipt.byteLength));assert.equal(hash(bytes),receipt.byteSha256);
  const pack=JSON.parse(bytes.toString('utf8')),{sha256,...body}=pack;
  assert.equal(sha256,receipt.packSha256);assert.equal(hash(canonical(body)),sha256);
  assert.equal(bytes.toString('utf8'),canonical(pack)+'\n');
  const [row]=pack.workpapers;
  assert.equal(pack.workpapers.length,1);assert.equal(row.job.id,fixture.job.id);
  for(const [source,original] of [[row.close,close.frozen],[row.position,position.accepted],[row.rollforward,roll.event],
    [row.billing,position.billing.event],[row.measurement,position.earned.accepted],[row.control,item.control.accepted],[row.openItems[0],item.event]])
    assert.equal(source.sha256,original.sha256);
  const totals=pack.totals,fig=row.figures;
  const earned=BigInt(row.measurement.data.earnedCents);
  const gross=row.billing.items.reduce((n,g)=>n+BigInt(g.source.grossCents),0n);
  const hold=row.billing.items.reduce((n,g)=>n+BigInt(g.source.retainedCents),0n);
  const net=earned-gross,external=BigInt(row.control.amounts.normalizedExternalCents);
  const outstanding=row.openItems.reduce((n,e)=>n+BigInt(e.differenceCents),0n);
  const amounts=[earned,gross,hold,net,external,net-external,outstanding].map(String);
  assert.deepEqual(amounts,['3200000','3500000','350000','-300000','-301537','1537','1537']);
  for(const included of [fig,totals])assert.deepEqual(['earnedCents','grossBilledCents','retainedIncludedCents','positionCents','externalControlCents','differenceCents','openDifferenceCents'].map(k=>included[k]),amounts);
  const verify=button(area,'Verify downloaded handoff');
  const upload=async(payload,expected)=>{
    await area.getByLabel('Handoff JSON file',{exact:true}).setInputFiles({name:'reviewed-handoff.json',mimeType:'application/json',buffer:payload});
    await area.getByLabel('Expected receipt SHA-256',{exact:true}).fill(expected);await verify.click();
  };
  await upload(bytes,receipt.packSha256);
  const result=area.getByRole('region',{name:'Independent handoff verification',exact:true});
  await result.getByText('Receipt checksum matched.',{exact:true}).waitFor();
  await result.getByText(receipt.packSha256,{exact:true}).waitFor();
  if(fixture.phase==='P7KT1')await runDownloadedVerifier(page,area,bytes,receipt);
  const changed=structuredClone(body);changed.totals.grossBilledCents='3500001';
  const changedSha=hash(canonical(changed)),edited=Buffer.from(canonical({...changed,sha256:changedSha})+'\n');
  await upload(edited,changedSha);await result.getByRole('alert').filter({hasText:'does not reconcile for grossBilledCents'}).waitFor();
  await navigateToCollectionJob(page);await locateStaffCutoff(page,position.cutoff);
  await button(position.area,'Open contract position').click();await button(close.area,'Open cutoff close').click();
  await close.area.getByRole('textbox',{name:'Reopening correction reason',exact:true}).fill('Reopen for further controller support after the first handoff.');
  await savedCommand(page,close.path,()=>button(close.area,'Request cutoff reopening').click());
  await reviewCloseAction(page,fixture,position,{reopen:true,subject:'handoff-reopening-reviewer',reason:'Approved investigation of later evidence after the original handoff.'});
  await button(item.control.area,'Open external control comparison').click();
  await button(item.area,'Open reconciling items').click();
  await button(item.area,'Open reconciling item '+item.owner).click();
  await button(item.area,'Resolve reconciling item').click();
  const resolve=button(item.area,'Save item disposition'),form=resolve.locator('xpath=ancestor::form[1]');
  await form.getByLabel('Item disposition',{exact:true}).selectOption('accepted_difference');
  await form.getByLabel('Disposition date',{exact:true}).fill(position.cutoff);
  await form.getByRole('textbox',{name:'Disposition reason',exact:true}).fill('Controller accepted the explained $15.37 timing difference and confirmed the underlying entry.');
  await externalProof(form,'Controller journal memorandum explaining the cutoff difference.');
  await savedCommand(page,item.path+'/'+item.event.itemId,()=>resolve.click());
  const corrected=await freezeCutoff(page,fixture,position,{subject:'handoff-successor-reviewer',reason:'Issue the corrected close after documenting the control difference disposition.'});
  const refreshed=await preview();
  assert.equal(refreshed.pack.workpapers[0].close.sha256,corrected.frozen.sha256);
  assert.equal(refreshed.pack.totals.openItemCount,0);assert.notEqual(refreshed.pack.sha256,receipt.packSha256);
  await button(area,'Open handoff receipts').click();
  const historical=area.getByRole('article',{name:'Handoff receipt '+receipt.id,exact:true});
  const old=await downloadBytes(page,button(historical,'Download reviewed handoff'));assert.ok(old.equals(bytes));
  if(fixture.phase==='P7KT1')console.log('P7KT1 signed-in Chromium downloaded the standalone JavaScript verifier through the normal web server and ran those exact bytes offline against the reviewed handoff and authenticated receipt. Its independently reconstructed figures matched the signed-in preview. The visible verifier rejected false totals and the historical receipt retained its original bytes.');
  else console.log('P7KT signed-in Chromium downloaded the reviewed branch handoff, verified its exact JSON bytes and source editions, and independently rebuilt $32,000 earned, $35,000 gross billed, $3,000 overbilled and $15.37 outstanding. The visible verifier rejected altered totals and the original receipt still downloaded after reopening the cutoff.');
}
