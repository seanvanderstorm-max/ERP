import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseJobCrosswalk,resolveJobLinks,verifyJobLinkTargets} from '../src/lib/job-relationship-review.mjs';

const tenant='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',entity='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const c1='cccccccc-cccc-4ccc-8ccc-cccccccccccc',c2='dddddddd-dddd-4ddd-8ddd-dddddddddddd',p1='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const scope={tenantId:tenant,entityId:entity},enc=x=>new TextEncoder().encode(typeof x==='string'?x:JSON.stringify(x));
const cross=(kind,mappings)=>({format:'roofus-source-crosswalk-v1',kind,fileSha256:'a'.repeat(64),tenantId:tenant,entityId:entity,mappings});
const customers=()=>cross('customers',[{sourceId:' 001 ',destinationId:c1.toUpperCase()},{sourceId:'001',destinationId:c2}]);
const properties=()=>cross('properties',[{sourceId:'PROPERTY-01',destinationId:p1}]);
const fixture=()=>({headers:['customer','property'],rows:[[' 001 ','PROPERTY-01']]});
const maps=()=>[parseJobCrosswalk(enc(customers()),scope,'customers'),parseJobCrosswalk(enc(properties()),scope,'properties')];
const catalogs=()=>[[{id:c1,disabledAt:null},{id:c2,disabledAt:null}],[{id:p1,customerId:c1}]];

test('exact source IDs resolve to scoped customers and their own property without mutating inputs',()=>{
 const [cm,pm]=maps(),source=fixture(),snapshot=structuredClone(source),resolution=resolveJobLinks(source,0,1,cm,pm),result=verifyJobLinkTargets(resolution,...catalogs());
 assert.deepEqual(source,snapshot);assert.deepEqual(result,{rows:[{customerId:c1,propertyId:p1,issues:[]}],matched:1,issues:0});
});
test('preserves case, leading zeros and spaces and reports unmatched or blank references by row',()=>{
 const [cm,pm]=maps(),source={headers:['c','p'],rows:[[' 001 ','PROPERTY-01'],['001','PROPERTY-01'],['001 ','PROPERTY-01'],['','property-01']]};
 const result=verifyJobLinkTargets(resolveJobLinks(source,0,1,cm,pm),...catalogs());
 assert.equal(result.rows[0].issues.length,0);assert.ok(result.rows[1].issues.includes('Mapped property belongs to a different customer.'));
 assert.ok(result.rows[2].issues.includes('No customer mapping was found.'));assert.equal(result.rows[3].issues.length,2);assert.equal(result.matched,1);assert.equal(result.issues,3);
});
test('wrong kind, company, malformed fields and mismatched mapping types fail closed',()=>{
 for(const change of [x=>x.kind='jobs',x=>x.tenantId=c1,x=>x.entityId=c1,x=>x.format='wrong',x=>x.fileSha256='bad',x=>x.extra=true,x=>x.mappings[0].extra=true,x=>x.mappings[0].sourceId=' ',x=>x.mappings[0].destinationId='bad']){
  const item=customers();change(item);assert.throws(()=>parseJobCrosswalk(enc(item),scope,'customers'));
 }
 assert.throws(()=>parseJobCrosswalk(enc(customers()),scope,'properties'));assert.throws(()=>parseJobCrosswalk(enc(properties()),{tenantId:tenant,entityId:c1},'properties'));
});
test('duplicate source or destination identities and duplicate JSON keys are rejected',()=>{
 let item=customers();item.mappings[1].sourceId=' 001 ';assert.throws(()=>parseJobCrosswalk(enc(item),scope,'customers'));
 item=customers();item.mappings[1].destinationId=c1;assert.throws(()=>parseJobCrosswalk(enc(item),scope,'customers'));
 const raw=JSON.stringify(customers());assert.throws(()=>parseJobCrosswalk(enc(raw.replace('"kind":"customers"','"kind":"customers","\\u006bind":"customers"')),scope,'customers'));
 assert.throws(()=>parseJobCrosswalk(enc(raw.replace('"sourceId":" 001 "','"sourceId":" 001 ","sourceId":"other"')),scope,'customers'));
});
test('malformed encoding, excess sizes or depth, empty mappings and invalid columns are rejected',()=>{
 assert.throws(()=>parseJobCrosswalk(new Uint8Array([0xc3,0x28]),scope,'customers'));
 assert.throws(()=>parseJobCrosswalk(new Uint8Array(5*1024*1024+1),scope,'customers'));
 const empty=customers();empty.mappings=[];assert.throws(()=>parseJobCrosswalk(enc(empty),scope,'customers'));
 assert.throws(()=>parseJobCrosswalk(enc('['.repeat(65)+'0'+']'.repeat(65)),scope,'customers'));
 const [cm,pm]=maps();assert.throws(()=>resolveJobLinks(fixture(),0,0,cm,pm));assert.throws(()=>resolveJobLinks(fixture(),0,2,cm,pm));
});
test('missing, disabled, inaccessible or wrong-parent targets are never marked matched',()=>{
 const [cm,pm]=maps(),resolution=resolveJobLinks(fixture(),0,1,cm,pm);
 for(const [c,p,expected] of [
  [[],[{id:p1,customerId:c1}],'Mapped customer is missing or unavailable.'],
  [[{id:c1,disabledAt:'2020-01-01'}],[{id:p1,customerId:c1}],'Mapped customer is missing or unavailable.'],
  [[{id:c1,disabledAt:null}],[],'Mapped property is missing or unavailable.'],
  [[{id:c1,disabledAt:null}],[{id:p1,customerId:c2}],'Mapped property belongs to a different customer.'],
 ]){const result=verifyJobLinkTargets(resolution,c,p);assert.equal(result.matched,0);assert.ok(result.rows[0].issues.includes(expected));}
});
test('malformed or duplicate catalog entries and fabricated empty resolution fail closed',()=>{
 const [cm,pm]=maps(),resolution=resolveJobLinks(fixture(),0,1,cm,pm),[c,p]=catalogs();
 assert.throws(()=>verifyJobLinkTargets(resolution,[...c,c[0]],p));assert.throws(()=>verifyJobLinkTargets(resolution,c,[{id:p1}]));
 assert.throws(()=>verifyJobLinkTargets({rows:[{customerId:null,propertyId:null,issues:[]}]},c,p));
});
