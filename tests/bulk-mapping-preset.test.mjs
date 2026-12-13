import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBulkMappingPreset,readBulkMappingPreset,MAPPING_PRESET_MAX_BYTES} from '../src/lib/bulk-mapping-preset.mjs';

const headers=['Original ID','customer','number','name','branch','property','state'];
const mapping={branchId:4,customerId:1,propertyId:5,number:2,name:3,state:''};
const input=()=>JSON.parse(createBulkMappingPreset('jobs',headers,mapping,true,0));

test('mapping presets round-trip exact headers and choices without containing uploaded rows',()=>{
 const data=input();assert.deepEqual(readBulkMappingPreset(data,'jobs',headers),{mapping,captureIds:true,sourceIdColumn:0});
 assert.deepEqual(Object.keys(data),['format','kind','headers','mapping','captureIds','sourceIdColumn']);
 assert.equal(data.mapping.state,null);assert.ok(JSON.stringify(data).length<MAPPING_PRESET_MAX_BYTES);
 const without=JSON.parse(createBulkMappingPreset('jobs',headers,mapping,false,''));
 assert.equal(without.sourceIdColumn,null);assert.equal(readBulkMappingPreset(without,'jobs',headers).sourceIdColumn,'');
});

test('unknown versions and fields, altered headers, wrong type and invalid mappings fail closed',()=>{
 const variants=[
  {...input(),format:'roofus-bulk-mapping-preset-v2'}, {...input(),extra:'unexpected'},
  {...input(),kind:'properties'}, {...input(),headers:[...headers].reverse()},
  {...input(),headers:headers.map((h,i)=>i===0?'Original id':h)},
  {...input(),mapping:{...input().mapping,name:2}}, {...input(),mapping:{...input().mapping,name:-1}},
  {...input(),mapping:{...input().mapping,name:'3'}}, {...input(),mapping:{...input().mapping,unknown:0}},
  {...input(),mapping:{...input().mapping,name:null}},
  {...input(),sourceIdColumn:null}, {...input(),captureIds:false},
  JSON.parse(JSON.stringify(input()).replace('"kind":','"__proto__":{"polluted":true},"kind":'))
 ];
 for(const value of variants)assert.throws(()=>readBulkMappingPreset(value,'jobs',headers));
 assert.equal({}.polluted,undefined);
 assert.throws(()=>createBulkMappingPreset('jobs',headers,{...mapping,name:2},false,''));
 assert.throws(()=>createBulkMappingPreset('customers',['x'.repeat(65537)],{displayName:0},false,''));
});
