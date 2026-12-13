import {test} from 'node:test';
import assert from 'node:assert/strict';
import {receiptReviewReport} from '../src/lib/receipt-review-report.mjs';
import {parseBulkCsv} from '../src/lib/bulk-csv.mjs';

const input={kind:'jobs',tenantId:'tenant',entityId:'entity',completedAt:'2026-11-07T01:02:03.000Z',exportedAt:'2026-11-07T02:03:04.000Z',rows:[{row:2,sourceId:' 001 ',status:'possible_match'},{row:3,sourceId:'=SUM(1,2)',status:'no_visible_match'},{row:4,sourceId:' 001 ',status:'possible_match'}]};
test('private JSON report preserves all exact IDs and warns about stale advisory results',()=>{
 const report=JSON.parse(receiptReviewReport(input,'json'));assert.deepEqual(report.rows,input.rows);assert.equal(report.completedAt,input.completedAt);assert.equal(report.exportedAt,input.exportedAt);assert.match(report.limitations,/does not mean/);assert.equal('destinationId' in report.rows[0],false);
});
test('spreadsheet CSV neutralizes formulas, includes advisory notice and preserves duplicates',()=>{
 const {headers,rows}=parseBulkCsv(receiptReviewReport(input,'csv'));const id=headers.indexOf('source_id'),notice=headers.indexOf('advisory_notice');assert.equal(rows[0][id],' 001 ');assert.equal(rows[1][id],"'=SUM(1,2)");assert.equal(rows[2][id],' 001 ');assert.match(rows[0][notice],/does not mean/);
});
test('reports preserve 10,000 rows and reject incomplete or invalid states',()=>{
 const rows=Array.from({length:10000},(_,i)=>({row:i+2,sourceId:String(i).padStart(6,'0'),status:'no_visible_match'}));assert.deepEqual(JSON.parse(receiptReviewReport({...input,rows},'json')).rows,rows);
 assert.equal(parseBulkCsv(receiptReviewReport({...input,rows},'csv')).rows.length,10000);
 for(const bad of [[],[{row:2,sourceId:'',status:'possible_match'}],[{row:2,sourceId:'ok',status:'unknown'}]])assert.throws(()=>receiptReviewReport({...input,rows:bad},'json'));
 assert.throws(()=>receiptReviewReport(input,'pdf'));
});
test('filtered reports explicitly identify their partial selection and preserve exact IDs',()=>{
 const data={...input,rows:[...input.rows,{row:5,sourceId:' 雪😀 ',status:'no_visible_match'}]};
 const json=JSON.parse(receiptReviewReport(data,'json','possible_match'));
 assert.equal(json.format,'roofus-advisory-import-review-subset-v1');assert.equal(json.selection,'possible_match');assert.equal(json.includedCount,2);assert.equal(json.totalReviewed,4);assert.match(json.limitations,/partial report/);assert.deepEqual(json.rows,[input.rows[0],input.rows[2]]);
 const csv=parseBulkCsv(receiptReviewReport(data,'csv','no_visible_match')),at=name=>csv.headers.indexOf(name);
 assert.equal(csv.rows.length,2);assert.equal(csv.rows[0][at('source_id')],"'=SUM(1,2)");assert.equal(csv.rows[1][at('source_id')],' 雪😀 ');
 for(const row of csv.rows){assert.equal(row[at('selection')],'no_visible_match');assert.equal(row[at('included_count')],'2');assert.equal(row[at('total_reviewed')],'4');assert.match(row[at('advisory_notice')],/partial report/);}
 assert.throws(()=>receiptReviewReport(data,'json','wrong'));
 assert.throws(()=>receiptReviewReport({...data,rows:[data.rows[0]]},'json','no_visible_match'));
});
test('filtered reports retain every matching row beyond the displayed page',()=>{
 const rows=Array.from({length:10000},(_,i)=>({row:i+2,sourceId:'id-'+String(i).padStart(5,'0'),status:i%2?'possible_match':'no_visible_match'}));
 const report=JSON.parse(receiptReviewReport({...input,rows},'json','possible_match'));
 assert.equal(report.includedCount,5000);assert.equal(report.totalReviewed,10000);assert.equal(report.rows.at(-1).sourceId,'id-09999');
 const csv=parseBulkCsv(receiptReviewReport({...input,rows},'csv','possible_match'));assert.equal(csv.rows.length,5000);
});

test('repeated-ID report is an explicitly partial exact-ID and status selection',()=>{
 const rows=[{row:2,sourceId:'=ID',status:'possible_match'},{row:3,sourceId:' =ID',status:'possible_match'},{row:4,sourceId:'=ID',status:'no_visible_match'},{row:5,sourceId:'=id',status:'possible_match'},{row:6,sourceId:'=id',status:'possible_match'},{row:7,sourceId:'unique',status:'no_visible_match'}];
 const data={...input,rows};
 const json=JSON.parse(receiptReviewReport(data,'json','possible_match',true));
 assert.equal(json.format,'roofus-advisory-import-review-repeated-subset-v1');assert.equal(json.selection,'possible_match');assert.equal(json.repeatedOnly,true);assert.equal(json.includedCount,3);assert.equal(json.totalReviewed,6);assert.deepEqual(json.rows,[rows[0],rows[3],rows[4]]);assert.match(json.limitations,/partial report/);assert.match(json.limitations,/does not prove/);
 const csv=parseBulkCsv(receiptReviewReport(data,'csv','all',true)),at=name=>csv.headers.indexOf(name);
 assert.equal(csv.rows.length,4);assert.deepEqual(csv.rows.map(row=>row[at('source_id')]),["'=ID","'=ID","'=id","'=id"]);
 for(const row of csv.rows){assert.equal(row[at('selection')],'all');assert.equal(row[at('repeated_only')],'true');assert.equal(row[at('included_count')],'4');assert.equal(row[at('total_reviewed')],'6');assert.match(row[at('advisory_notice')],/partial report/);}
 assert.throws(()=>receiptReviewReport({...data,rows:[rows[0],rows[1]]},'json','all',true),/No rows/);
 assert.throws(()=>receiptReviewReport(data,'json','all','true'),/selection/);
 assert.throws(()=>receiptReviewReport(data,'pdf','all',true),/format/);
});

test('repeated-ID report includes all qualifying rows over 100 pages',()=>{
 const rows=Array.from({length:10000},(_,i)=>({row:i+2,sourceId:i%2?'x':' x',status:'possible_match'}));
 const report=JSON.parse(receiptReviewReport({...input,rows},'json','possible_match',true));
 assert.equal(report.includedCount,10000);assert.deepEqual(report.rows,rows);
});
