import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadWording, persistWording, templateDraft, validateWording } from '../src/lib/personal-email-wording.mjs';

const id = 'final-approved-invoice';
const values = { subject: 'Update for {{job}}', body: 'Hello {{customer}},\nA note about {{invoice}}.' };
test('personal wording substitutes only the current record and leaves original wording intact', () => {
  const withData = templateDraft(id, { customerName:'Jamie', invoiceNumber:'INV-20', jobLabel:'Parker' }, values);
  assert.deepEqual(withData,{ subject:'Update for Parker', body:'Hello Jamie,\nA note about INV-20.' });
  assert.deepEqual(templateDraft(id, {}, values), {
    subject:'Update for your roofing project',body:'Hello there,\nA note about your invoice.',
  });
  assert.match(values.body,/\{\{customer\}\}/);
});

test('protected preferences use the account API, optimistic version, and only reusable fields', async () => {
  const writes=[];
  const record = {templateId:id, ...values, version:'version-2'};
  const api = {
    request: async path => {
      assert.equal(path,'/v1/me/collection-email-templates');
      return {templates:[record]};
    },
    mutate: async (path, options) => {
      assert.equal(path,'/v1/me/collection-email-templates/'+id);
      writes.push(options);
      return options.method==='DELETE' ? {reset:true} : {template:record};
    },
  };
  assert.deepEqual((await loadWording(api,false))[id],record);
  assert.deepEqual(await persistWording(api,false,id,{...values,recipient:'customer@example.com'},'version-1'),record);
  assert.equal(await persistWording(api,false,id,null,'version-2'),null);
  assert.deepEqual(writes,[
    {method:'PUT',payload:{...values,expectedVersion:'version-1'}},
    {method:'DELETE',payload:{expectedVersion:'version-2'}},
  ]);
});

test('protected saves cannot silently fall back to the sample store and invalid subject/body are refused', async () => {
  await assert.rejects(loadWording(null,false),/Sign in/);
  await assert.rejects(persistWording(null,false,id,values,null),/Sign in/);
  assert.throws(()=>validateWording({...values,subject:'Hi\r\nCc: someone'}));
  assert.throws(()=>validateWording({...values,body:' '.repeat(20)}));
  assert.throws(()=>validateWording({...values,body:'a'.repeat(10001)}));
});
