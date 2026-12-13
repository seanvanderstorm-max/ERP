import assert from 'node:assert/strict';

export async function checkUnit(article,label,key,code,amounts){
  const selector=article.getByRole('combobox',{name:'Accounts for '+label.toLowerCase(),exact:true});
  await selector.selectOption(key);
  const table=article.getByRole('table',{name:label+' account detail',exact:true});
  const row=table.getByRole('row').filter({has:article.page().getByRole('rowheader',{name:code,exact:true})});
  await row.waitFor();
  assert.deepEqual((await row.getByRole('cell').allTextContents()).slice(-amounts.length),amounts);
}
