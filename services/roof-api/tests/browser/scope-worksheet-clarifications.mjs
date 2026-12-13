import assert from 'node:assert/strict';
import {enterScopeSource,reopenSavedClaim,saveScopeSource} from './scope-source-entry.mjs';
import {openWorksheet,saveWorksheet,setDecision,worksheetButton as button} from './scope-worksheet-browser.mjs';

export const afterDays=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
export async function startWorksheetWithQuestions(page,{claim}){
  for(const side of ['carrier','contractor']){
    await enterScopeSource(page,side,'Roof details '+side+' 1',[
      {code:'RF',amount:side==='carrier'?'100.00':'110.00'},{code:'FLASH',amount:side==='carrier'?'25.00':'30.00'}
    ]);
  }
  const sheet=await openWorksheet(page);await button(sheet,'Prepare variance worksheet').click();
  for(const code of ['RF','FLASH'])await setDecision(sheet,code,'needs_clarification','Review original '+code+' line');
  const prepared=await saveWorksheet(page,claim.id,'Submit worksheet for review');
  const region=page.getByRole('region',{name:'Worksheet clarification questions',exact:true});
  await button(sheet,'Open worksheet questions').click();
  const path='/v1/claims/'+claim.id+'/worksheet-clarifications';
  const audit=async()=>{
    const r=await page.request.get(new URL(path,page.url()).href);
    assert.equal(r.status(),200,await r.text());return r.json();
  };
  const questions=[
    {key:'RF',owner:'Estimator on call',due:afterDays(3),text:'Which field drawing confirms the ridge run?'},
    {key:'FLASH',owner:'Project engineer',due:afterDays(7),text:'Confirm field photos for the flashing detail.'}
  ];
  for(const q of questions){
    await region.getByRole('combobox',{name:'Worksheet line',exact:true}).selectOption(q.key);
    await region.getByLabel('Question owner',{exact:true}).fill(q.owner);
    await region.getByLabel('Question due date',{exact:true}).fill(q.due);
    await region.getByLabel('Worksheet question',{exact:true}).fill(q.text);
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path),
      button(region,'Record worksheet question').click()
    ]);
    assert.equal(response.status(),201,await response.text());
    await region.getByRole('article',{name:'Worksheet question '+q.key,exact:true}).getByText(q.text,{exact:true}).waitFor();
  }
  return {sheet,region,path,prepared,audit,questions};
}
export async function verifyWorksheetQuestions(page,fixture){
  const {prepared,audit,questions}=await startWorksheetWithQuestions(page,fixture);
  const initial=await audit();assert.equal(initial.openCount,2);
  for(const q of questions){
    const item=initial.items.find(i=>i.question===q.text);
    assert.equal(item.ownerName,q.owner);assert.equal(item.dueDate,q.due);assert.equal(item.status,'open');
    assert.equal(item.resolution,null);assert.equal(item.worksheet.sha256,prepared.sha256);
    assert.equal(item.line.key,q.key);assert.deepEqual(item.line.line,prepared.lines.find(l=>l.code===q.key));
  }
  const editor=page.getByRole('region',{name:'Contractor scope',exact:true});
  await button(editor,'Revise contractor scope').click();
  await editor.getByLabel('Contractor scope reference',{exact:true}).fill('Roof details contractor 2');
  await editor.getByRole('group',{name:'Scope line 1',exact:true}).getByLabel('Line amount (USD)',{exact:true}).fill('120.00');
  await saveScopeSource(page,'contractor');
  await reopenSavedClaim(page);
  const sheet=await openWorksheet(page);
  await button(sheet,'Revise variance worksheet').click();
  for(const code of ['RF','FLASH'])await setDecision(sheet,code,'needs_clarification','Review updated '+code+' source');
  const revised=await saveWorksheet(page,fixture.claim.id,'Submit worksheet for review');
  assert.equal(revised.revision,2);
  await button(sheet,'Open worksheet questions').click();
  const region=page.getByRole('region',{name:'Worksheet clarification questions',exact:true});
  const final=await audit();assert.equal(final.worksheet.sha256,revised.sha256);assert.equal(final.openCount,2);
  for(const q of questions){
    const before=initial.items.find(i=>i.question===q.text),current=final.items.find(i=>i.id===before.id);
    assert.equal(current.worksheet.revision,1);assert.equal(current.worksheet.sha256,prepared.sha256);
    assert.deepEqual(current.line,before.line);assert.equal(current.dueDate,q.due);
    const card=region.getByRole('article',{name:'Worksheet question '+q.key,exact:true});
    await card.getByText(q.text,{exact:true}).waitFor();
    const text=await card.innerText();
    for(const word of [q.owner,q.due,'Open'])assert.ok(text.includes(word),text);
  }
  const tab=await page.context().newPage();
  try{
    await tab.goto(new URL('/workspace',page.url()).href);
    await button(tab.getByRole('navigation',{name:'Main navigation'}),'Insurance claims').click();
    await button(tab,'Unanswered carrier requests').click();
    await tab.getByRole('region',{name:'Unanswered carrier requests',exact:true}).getByText('No unanswered requests match these filters').waitFor();
  }finally{await tab.close();}
  console.log('P7HP signed-in Chromium recorded two separately owned internal questions with distinct deadlines and original worksheet lines, retained both through a revised worksheet, and confirmed no carrier request was created.');
}
