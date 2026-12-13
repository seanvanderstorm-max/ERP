import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRecord} from '../../dist/src/commands/receipt.js';
import {provisionMembership} from '../../dist/scripts/provision-identity.js';
import {createClaimMeasurement,reviseClaimMeasurement} from '../../dist/tests/helpers/claim-measurement.js';
import {enterScopeSource,saveScopeSource} from './scope-source-entry.mjs';

export async function verifyRoofMeasurementLink(page,{db,ctx,issuer,claim,customerId,propertyId}){
  const member=await provisionMembership(db.owner,{issuer:issuer.url,subject:'measurement-reviewer',tenantId:ctx.tenantId,
    entityId:ctx.entityId,branchIds:ctx.branchIds,grants:ctx.grants,operator:'browser-test',reason:'Independently review synthetic roof plan'});
  const reviewer={...ctx,subject:member.id},original=await createClaimMeasurement(db.pool,ctx,reviewer,claim.jobId);
  const otherJob=(await createRecord(db.pool,ctx,{kind:'jobs',key:randomUUID(),payload:{
    customerId,propertyId,branchId:claim.branchId,number:'OTHER-SCOPE',name:'Second job on this property'}})).result.record;
  const other=await createClaimMeasurement(db.pool,ctx,reviewer,otherJob.id);
  const button=(root,name)=>root.getByRole('button',{name,exact:true});
  const choose=version=>async(group,index)=>{
    const [found]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/claims/'+claim.id+'/roof-measurements'&&r.request().method()==='GET'),
      button(group,'Choose reviewed measurement '+index).click()
    ]);
    assert.equal(found.status(),200,await found.text());
    const {records}=await found.json(),wanted=records.find(row=>row.versionId===version.versionId);
    assert.ok(wanted);assert.equal(wanted.takeoffId,version.record.id);assert.equal(wanted.revision,version.record.revision);
    assert.ok(records.every(row=>row.takeoffId!==other.record.id));
    const select=group.getByLabel('Reviewed measurement '+index,{exact:true});
    assert.equal(await select.locator('option[value="'+other.versionId+'"]').count(),0);
    await select.selectOption(version.versionId);
    await button(group,'Use reviewed measurement '+index).click();
  };
  const source=version=>[{code:'RF',amount:'120.24',prepare:choose(version)},{code:'TRIM',amount:'1.00'}];
  const pin=(event,version)=>{
    const linked=event.lines[0].measurementEvidence;
    assert.equal(linked.takeoffId,version.record.id);assert.equal(linked.versionId,version.versionId);
    assert.equal(linked.revision,version.record.revision);assert.match(linked.sha256,/^[a-f0-9]{64}$/);
    assert.ok(!Object.hasOwn(event.lines[1],'measurementEvidence'));assert.equal(event.subtotalCents,'12124');
    return linked;
  };
  const carrier=await enterScopeSource(page,'carrier','Roof worksheet A',source(original)),first=pin(carrier,original);
  const updated=await reviseClaimMeasurement(db.pool,ctx,reviewer,original);
  const contractor=await enterScopeSource(page,'contractor','Remeasured bid',source(updated)),second=pin(contractor,updated);
  assert.notEqual(first.sha256,second.sha256);
  const compare=page.getByRole('region',{name:'Claim scope comparison',exact:true});
  await button(compare,'Compare carrier and contractor scope').click();
  const table=compare.getByRole('table');
  await table.getByRole('columnheader',{name:'Carrier estimate',exact:true}).waitFor();
  const headings=await table.getByRole('columnheader').allTextContents();
  const roof=table.getByRole('row').filter({has:page.getByRole('rowheader',{name:'RF',exact:true})});
  async function inspect(container,evidence,expected){
    const summary=container.getByText('Reviewed measurement · revision '+evidence.revision,{exact:true});
    await summary.click();
    const details=summary.locator('..');
    const text=await details.innerText();
    for(const key of ['versionId','takeoffId','sha256'])assert.ok(text.includes(evidence[key]),key+' evidence must belong to this exact revision');
    if(expected){
      const [response]=await Promise.all([
        page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/v1/claims/'+claim.id+'/roof-measurements/'+evidence.versionId),
        button(details,'Open reviewed measurement').click()
      ]);
      assert.equal(response.status(),200,await response.text());
      const data=await response.json();
      for(const key of ['versionId','takeoffId','revision','sha256'])assert.equal(data[key],evidence[key]);
      assert.deepEqual(data.quantities,[{key:'roof-1',label:'Main roof plane',baseQuantity:expected.base,quantityWithWaste:expected.withWaste,unit:'sqft'}]);
      await details.getByRole('heading',{name:expected.title,exact:true}).waitFor();
      const quantities=details.getByRole('table',{name:'Reviewed quantities',exact:true});
      const plane=quantities.getByRole('row').filter({hasText:'Main roof plane'});
      const entry=await plane.innerText();
      for(const value of ['roof-1',expected.base,expected.withWaste,'sqft'])assert.ok(entry.includes(value),entry);
    }
  }
  const earlierReview={title:original.record.title,base:'1000',withWaste:'1100'};
  const laterReview={title:updated.record.title,base:'1120',withWaste:'1232'};
  await inspect(roof.locator(':scope > *').nth(headings.indexOf('Carrier estimate')),first,earlierReview);
  await inspect(roof.locator(':scope > *').nth(headings.indexOf('Contractor scope')),second,laterReview);
  assert.equal(await roof.locator(':scope > *').nth(headings.indexOf('Amount difference')).innerText(),'$0.00');
  const editor=page.getByRole('region',{name:'Carrier estimate',exact:true});
  await button(editor,'Revise carrier estimate').click();
  const group=editor.getByRole('group',{name:'Estimate line 1',exact:true});
  await inspect(group,first);
  await button(group,'Remove measurement link 1').click();
  const removed=await saveScopeSource(page,'carrier');
  assert.equal(removed.revision,2);assert.ok(!Object.hasOwn(removed.lines[0],'measurementEvidence'));
  assert.equal(removed.subtotalCents,'12124');
  await button(editor,'View estimate history').click();
  const history=editor.getByRole('heading',{name:'Saved estimate versions',exact:true}).locator('..');
  const originalSource=history.locator(':scope > details').filter({has:page.locator('summary').filter({hasText:'Revision 1 · Roof worksheet A'})});
  await originalSource.locator(':scope > summary').click();
  await inspect(originalSource.getByRole('listitem').filter({hasText:'Observed scope RF'}),first,earlierReview);
  console.log('P7HF signed-in Chromium linked two independently reviewed takeoff versions to carrier and contractor lines, excluded a neighboring job, reopened original evidence after remeasurement and retained history when a link was removed.');
}
