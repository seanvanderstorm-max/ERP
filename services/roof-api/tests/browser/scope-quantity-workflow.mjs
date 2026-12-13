import assert from 'node:assert/strict';

const sources=[
  {title:'Carrier estimate',kind:'estimate',line:'Estimate line',endpoint:'carrier-estimate',reference:'C-QTY',
    first:'12.125',unit:'SQ',revised:'15.5',revisedUnit:'LF'},
  {title:'Contractor scope',kind:'scope',line:'Scope line',endpoint:'contractor-scope',reference:'B-QTY',
    first:'7.75',unit:'LF',revised:'8.25',revisedUnit:'EA'}
];

export async function verifyScopeQuantities(page){
  const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
  const panel=s=>page.getByRole('region',{name:s.title,exact:true});
  const group=(s,i)=>panel(s).getByRole('group',{name:s.line+' '+i,exact:true});
  async function save(s){
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/'+s.endpoint)),
      button(panel(s),'Save '+s.title.toLowerCase()).click()
    ]);
    assert.equal(response.status(),201,await response.text());
    const event=(await response.json()).event;
    assert.equal(event.subtotalCents,'10341');
    assert.deepEqual(event.lines.map(l=>l.amountCents),['10333','8']);
    assert.ok(!Object.hasOwn(event.lines[1],'quantity')&&!Object.hasOwn(event.lines[1],'unit'),
      'A line without source measurements must keep both fields absent.');
    return event;
  }
  async function fillLine(s,i,code,description,amount){
    const row=group(s,i);
    await row.getByLabel('Line code',{exact:true}).fill(code);
    await row.getByLabel('Line description',{exact:true}).fill(description);
    await row.getByLabel('Line amount (USD)',{exact:true}).fill(amount);
  }
  async function editQuantity(s,quantity,unit){
    await group(s,1).getByLabel('Quantity 1',{exact:true}).fill(quantity);
    await group(s,1).getByLabel('Unit 1',{exact:true}).selectOption(unit);
  }
  for(const source of sources){
    const scope=panel(source),noun=source.title.toLowerCase();
    await button(scope,'Open '+noun).click();
    await button(scope,'Enter '+noun).click();
    await scope.getByLabel(source.title+' reference',{exact:true}).fill(source.reference+'-1');
    await fillLine(source,1,'RF','Measured roof work','103.33');
    await editQuantity(source,source.first,source.unit);
    await button(scope,'Add '+source.kind+' line').click();
    await fillLine(source,2,'FEE','Fixed fee without source measurements','0.08');
    const initial=await save(source);
    assert.equal(initial.revision,1);
    assert.equal(initial.lines[0].quantity,source.first);
    assert.equal(initial.lines[0].unit,source.unit);
    await button(scope,'Revise '+noun).click();
    assert.equal(await group(source,1).getByLabel('Quantity 1',{exact:true}).inputValue(),source.first);
    assert.equal(await group(source,1).getByLabel('Unit 1',{exact:true}).inputValue(),source.unit);
    await scope.getByLabel(source.title+' reference',{exact:true}).fill(source.reference+'-2');
    await editQuantity(source,source.revised,source.revisedUnit);
    const next=await save(source);
    assert.equal(next.revision,2);
    assert.equal(next.lines[0].quantity,source.revised);
    assert.equal(next.lines[0].unit,source.revisedUnit);
    assert.notEqual(next.sha256,initial.sha256);
  }

  await page.reload();
  await button(page.getByRole('navigation',{name:'Main navigation'}),'Jobs').click();
  const job=page.getByRole('article').filter({has:page.getByText('Manual estimate job',{exact:true})});
  await button(job,'Open job').click();
  await button(page,'Open this job’s claims').click();
  await button(page,'Open claim').click();
  for(const s of sources){
    const scope=panel(s);
    await button(scope,'Open '+s.title.toLowerCase()).click();
    await button(scope,'View '+s.kind+' history').click();
    const history=scope.getByRole('heading',{name:'Saved '+s.kind+' versions',exact:true}).locator('..');
    for(const [revision,qty,unit] of [[1,s.first,s.unit],[2,s.revised,s.revisedUnit]]){
      const detail=history.locator('details').filter({hasText:s.reference+'-'+revision});
      await detail.locator('summary').click();
      const measured=detail.getByRole('listitem').filter({hasText:'Measured roof work'});
      assert.ok((await measured.innerText()).includes(qty),'Saved version displays the exact source quantity');
      assert.match(await measured.innerText(),new RegExp('\\b'+unit+'\\b'));
      const fixed=detail.getByRole('listitem').filter({hasText:'Fixed fee'});
      assert.ok(!(await fixed.innerText()).includes(qty));
    }
  }
  console.log('P7GZ signed-in Chromium saved and revised quantities and units on carrier and contractor lines, retained unmeasured fees and subtotals, and reopened both immutable versions from the job.');
}
