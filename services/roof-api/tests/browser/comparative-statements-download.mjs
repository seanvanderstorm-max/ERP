import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {base,openComparison,read} from './comparative-statements-driver.mjs';

export async function download({session,event,result,login},extension){
  const {page}=session;
  const title='Download approved comparative '+extension.toUpperCase();
  const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:title,exact:true}).click()]);
  await page.getByText('Download verified against the approved edition.',{exact:true}).waitFor();
  const bytes=await readFile(await file.path());
  assert.equal(file.suggestedFilename(),result.filename);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),result[extension+'Sha256']);
  const url=base+'/'+event.workbookId+'/exports/'+event.revision+'.'+extension+'?sha256='+event.sha256;
  const reader=await login('non-exporting-reader',{grants:session.ctx.grants.filter(g=>g!=='finance:export')});
  await openComparison(reader,event.workbookId);
  assert.equal(await reader.page.getByRole('button',{name:title,exact:true}).count(),0);
  await read(reader,url,403);
  return {bytes,url};
}
