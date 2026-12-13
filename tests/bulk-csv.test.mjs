import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseBulkCsv,encodeBulkCsv,mapBulkRows,mapBulkSourceIds,chunkMappedBulkRows,assertCrosswalkTargets,bulkValidationReport} from '../src/lib/bulk-csv.mjs';

test('CSV parsing preserves quoted commas, quotes, line breaks and leading-zero identifiers',()=>{
 const rows=parseBulkCsv('\ufeffid,name,note\r\n001,"A, B","first\r\nsecond"\r\n002,"A ""quote""",ok\r\n');
 assert.deepEqual(rows,{headers:['id','name','note'],rows:[['001','A, B','first\r\nsecond'],['002','A "quote"','ok']]});
});
test('job preview accepts drafts only and disallows mapping one source column twice',()=>{
 const uuid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const source={headers:['branch','customer','property','number','name','state'],rows:[[uuid,uuid,uuid,'001','Roof','ready']]};
 const mapping={branchId:0,customerId:1,propertyId:2,number:3,name:4,state:5};
 assert.ok(mapBulkRows('jobs',source,mapping).errors.some(e=>e.message.includes('state')));
 source.rows[0][5]='draft';assert.equal(mapBulkRows('jobs',source,mapping).errors.length,0);
 assert.throws(()=>mapBulkRows('jobs',source,{...mapping,name:3}));
});
test('malformed data, ambiguous headers and ragged rows are rejected instead of truncated',()=>{
 for(const csv of ['', 'id,id\n1,2', 'id,\n1,2','id,name\n1', 'id,name\n1,"x', 'id,name\n1,"x"z', 'id,name\r1,x', 'id,name\n1,not"valid', 'id\n\0'])assert.throws(()=>parseBulkCsv(csv));
 assert.throws(()=>parseBulkCsv('id\na\nb',{maxRows:1}));
});
test('spreadsheet-safe CSV escapes formula triggers and correctly quotes embedded content',()=>{
 const out=encodeBulkCsv(['name','note'],[['=1+1','A, "B"'],['  @SUM(1)','normal'],['safe','first\nsecond']]);
 assert.deepEqual(parseBulkCsv(out),{headers:['name','note'],rows:[["'=1+1",'A, "B"'],["'  @SUM(1)",'normal'],['safe','first\nsecond']]});
});
test('source IDs preserve exact whitespace, case, and leading zeros and duplicates fail across the file',()=>{
 const source=parseBulkCsv('id,name\n 001 ,A\n001,B\n001,C\nAbc,D\nabc,E\n');
 const mapped=mapBulkSourceIds(source,0);assert.deepEqual(mapped.ids,[' 001 ','001','001','Abc','abc']);assert.equal(mapped.errors.length,1);assert.equal(mapped.errors[0].row,4);
 assert.throws(()=>mapBulkSourceIds(source,''));
 const invalid=mapBulkSourceIds({headers:['id'],rows:[[' '],['\ud800'],['x'.repeat(513)]]},0);assert.equal(invalid.errors.length,3);
});
test('validation issue report includes all local errors in logical record order without raw values',()=>{
 const source=parseBulkCsv('sourceId,displayName\n"PRIVATE_SECRET\nvalue",Name\n'+Array.from({length:15},()=> 'SECRET_ID,').join('\n')+'\n');
 const fields=mapBulkRows('customers',source,{displayName:1}),ids=mapBulkSourceIds(source,0);
 const csv=bulkValidationReport(fields.errors,ids.errors),report=parseBulkCsv(csv);
 assert.deepEqual(report.headers,['data_record_number','check','issue']);
 assert.equal(report.rows.length,29);assert.equal(report.rows[0][0],'2');assert.equal(report.rows.at(-1)[0],'16');
 assert.equal(report.rows.filter(r=>r[1]==='Mapped field').length,15);assert.equal(report.rows.filter(r=>r[1]==='Original ID').length,14);
 assert.doesNotMatch(csv,/PRIVATE_SECRET|SECRET_ID/);assert.match(csv,/Source ID is repeated in this file\./);
 assert.throws(()=>bulkValidationReport([],[]));assert.throws(()=>bulkValidationReport([{row:1,message:'bad'}],[]));
 assert.match(bulkValidationReport([{row:2,message:'=1+1'}],[]),/\x27=1\+1/);
});
test('mapped batch boundaries are deterministic and obey actual JSON UTF-8 byte size',()=>{
 const hash='a'.repeat(64),ids=Array.from({length:250},(_,i)=>` ${i}漢\\"`),records=ids.map((_,i)=>({displayName:'雪\\"'.repeat(100)+i}));
 const chunks=chunkMappedBulkRows('customers',hash,records,ids,4096),again=chunkMappedBulkRows('customers',hash,records,ids,4096),encoder=new TextEncoder();
 assert.deepEqual(chunks,again);assert.ok(chunks.length>3);assert.deepEqual(chunks.flat().map(x=>x.sourceId),ids);
 chunks.forEach((rows,chunkIndex)=>{assert.ok(rows.length<=100);assert.ok(encoder.encode(JSON.stringify({kind:'customers',fileSha256:hash,chunkIndex,rows})).length<=4096);});
 assert.throws(()=>chunkMappedBulkRows('customers',hash,[{displayName:'X'.repeat(1000)}],['a'],100));
});
test('crosswalk downloads reject missing, disabled and archived targets',()=>{
 const mappings=[{sourceId:'s',destinationId:'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA'}],id=mappings[0].destinationId.toLowerCase();
 assert.doesNotThrow(()=>assertCrosswalkTargets('customers',mappings,[{id,disabledAt:null}]));
 assert.throws(()=>assertCrosswalkTargets('customers',mappings,[]));assert.throws(()=>assertCrosswalkTargets('customers',mappings,[{id,disabledAt:'2026-01-01'}]));assert.throws(()=>assertCrosswalkTargets('customers',mappings,[{id}]));
 assert.throws(()=>assertCrosswalkTargets('jobs',mappings,[{id,state:'archived'}]));assert.throws(()=>assertCrosswalkTargets('jobs',mappings,[{id}]));assert.doesNotThrow(()=>assertCrosswalkTargets('jobs',mappings,[{id,state:'ready'}]));
});
