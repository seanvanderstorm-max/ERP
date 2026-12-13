import assert from 'node:assert/strict';

export const worksheetButton=(root,name)=>root.getByRole('button',{name,exact:true});
export const getWorksheet=page=>page.getByRole('region',{name:'Claim variance worksheet',exact:true});
export async function openWorksheet(page){
  const sheet=getWorksheet(page);
  await worksheetButton(sheet,'Open variance worksheet').click();
  return sheet;
}
export async function setDecision(sheet,code,disposition,note){
  const row=sheet.getByRole('group',{name:code,exact:true});
  await row.getByLabel('Disposition').selectOption(disposition);await row.getByLabel('Review note').fill(note);
}
export async function saveWorksheet(page,claimId,caption){
  const [r]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/claims/'+claimId+'/variance-worksheet'),
    worksheetButton(getWorksheet(page),caption).click()
  ]);
  assert.equal(r.status(),201,await r.text());return (await r.json()).event;
}
