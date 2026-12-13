import assert from 'node:assert/strict';
import {test} from 'node:test';
import {proposalHash} from '../src/proposals/presentation.js';
import {linkedPackageFixture} from './helpers/linked-package.js';

test('preview evidence follows the selected package edition across changed source editions and a reversed worksheet link',async()=>{
  const f=await linkedPackageFixture();
  try{
    const preview=(await f.getPackage('/package-preview')).json(),path='/package-preview/discrepancies?sourceSha256=';
    const current=await f.getPackage(path+preview.sourceSha256);assert.equal(current.statusCode,200,current.body);
    const data=current.json(),[field,flash]=data.items;assert.equal(data.items.length,2);assert.equal(data.edition,null);
    assert.equal(data.financialEffect,'none');assert.equal(data.sourceSha256,proposalHash(preview.report));
    assert.deepEqual([field.key,flash.key],['FIELD','FLASH']);assert.deepEqual(field.line,f.worksheet.lines[0]);
    assert.deepEqual(field.carrierSource,f.worksheet.carrier);assert.deepEqual(field.contractorSource,f.worksheet.contractor);
    assert.equal(field.line.carrier.scopeReason,'Addition absent from diagram');assert.equal(field.line.contractor.measuredQuantity,'12.5');
    assert.equal(field.line.carrier.sourceLocator,'Page 3');assert.equal(field.line.contractor.sourceLocator,'Roof plan S-4');
    assert.deepEqual(field.reviewReasons,['amount','measured_quantity','inclusion']);assert.deepEqual(flash.reviewReasons,['amount']);
    assert.deepEqual(field.link,{id:f.link.id,revision:1,sha256:f.link.sha256});
    const edition=await f.prepare(),savedPath=path+edition.sourceSha256+'&editionRevision='+edition.revision;
    const old=await f.getPackage(savedPath);assert.equal(old.statusCode,200,old.body);const saved=old.json();
    assert.deepEqual(saved.items,data.items);assert.deepEqual(saved.edition,{id:edition.id,revision:edition.revision,sha256:edition.sha256});
    const revised=await f.post('/contractor-scope',{...f.source,expectedRevision:1,expectedSha256:f.contractor.sha256,sourceReference:'Remeasured addition',
      lines:[{...f.contractorLines[0],measuredQuantity:'13.75'},...f.contractorLines.slice(1)]});
    assert.equal(revised.statusCode,201,revised.body);
    assert.deepEqual((await f.getPackage(path+preview.sourceSha256)).json(),data);
    await f.reverseLink();const unlinked=(await f.getPackage('/package-preview')).json();
    assert.equal((await f.getPackage(path+preview.sourceSha256)).statusCode,409);assert.deepEqual((await f.getPackage(path+unlinked.sourceSha256)).json().items,[]);
    assert.deepEqual((await f.getPackage(savedPath)).json(),saved);assert.equal((await f.getPackage(savedPath,'offsite')).statusCode,404);
    assert.equal((await f.getPackage(path+unlinked.sourceSha256+'&editionRevision=1')).statusCode,409);
    assert.equal((await f.getPackage(path+edition.sourceSha256+'&editionRevision=9')).statusCode,404);
    assert.equal((await f.getPackage(path+'bad')).statusCode,400);
    assert.equal((await f.getPackage(path+edition.sourceSha256+'&editionRevision=0')).statusCode,400);
    const archived=(await f.getPackage('/package-editions/'+edition.revision)).json().edition;
    assert.deepEqual(archived.report,preview.report);assert.equal(archived.sourceSha256,preview.sourceSha256);assert.equal(archived.sha256,edition.sha256);
  }finally{await f.close();}
});
