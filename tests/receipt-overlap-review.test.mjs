import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareReceiptReview,mergeReceiptReview,filterReceiptReview,filterRepeatedReceiptReview,findReceiptReviewPositions} from '../src/lib/receipt-overlap-review.mjs';

test('repeated-ID view compares exact IDs across the full upload and keeps filtered row order',()=>{
 const rows=[
  {row:2,sourceId:' 001 ',status:'possible_match'},
  {row:3,sourceId:'001',status:'no_visible_match'},
  {row:4,sourceId:'ABC',status:'possible_match'},
  {row:5,sourceId:'abc',status:'no_visible_match'},
  {row:6,sourceId:'é',status:'possible_match'},
  {row:7,sourceId:'e\u0301',status:'no_visible_match'},
  {row:8,sourceId:' 001 ',status:'possible_match'},
  {row:9,sourceId:'ABC',status:'possible_match'}
 ];
 const view=filterRepeatedReceiptReview(rows,rows);
 assert.deepEqual(view.map(r=>r.row),[2,4,8,9]);
 assert.deepEqual(filterRepeatedReceiptReview(filterReceiptReview(rows,'no_visible_match'),rows),[]);
 assert.deepEqual(filterRepeatedReceiptReview([{row:2,sourceId:'same',status:'possible_match'}],[{row:2,sourceId:'same',status:'possible_match'},{row:3,sourceId:'same',status:'no_visible_match'}]).map(r=>r.row),[2]);
 assert.deepEqual(findReceiptReviewPositions(view,' 001 '),[0,2]);
 assert.deepEqual(filterRepeatedReceiptReview([{row:2,sourceId:'only'}],[{row:2,sourceId:'only'}]),[]);
 assert.deepEqual(filterRepeatedReceiptReview([],[]),[]);
 assert.throws(()=>filterRepeatedReceiptReview(null,rows));
});

test('exact ID finder preserves whitespace, Unicode, duplicate positions and the selected view',()=>{
 const rows=Array.from({length:10000},(_,i)=>({row:i+2,sourceId:`id-${i}`,status:'no_visible_match'}));
 rows[0]={row:2,sourceId:' 001 雪 ',status:'possible_match'};
 rows[506]={row:508,sourceId:' 001 雪 ',status:'possible_match'};
 rows[9999]={row:10001,sourceId:' 001 雪 ',status:'no_visible_match'};
 assert.deepEqual(findReceiptReviewPositions(rows,' 001 雪 '),[0,506,9999]);
 assert.deepEqual(findReceiptReviewPositions(filterReceiptReview(rows,'possible_match'),' 001 雪 '),[0,1]);
 assert.deepEqual(findReceiptReviewPositions(rows,'001 雪'),[]);
 assert.deepEqual(findReceiptReviewPositions(rows,''),[]);
 assert.deepEqual(findReceiptReviewPositions(rows,' 001 雪\n'),[]);
});

test('review preserves exact IDs, duplicates, row numbers and batches distinct IDs',()=>{
 const source={headers:['id'],rows:[[' 001 '],['001'],[' 001 '],...Array.from({length:101},(_,i)=>['x'+i])]};
 const out=prepareReceiptReview(source,0);
 assert.equal(out.rows.length,104);assert.equal(out.rows[2].row,4);assert.equal(out.rows[2].sourceId,' 001 ');
 assert.deepEqual(out.chunks.map(x=>x.length),[103]);
 const answers=out.chunks.flat().map(sourceId=>({sourceId,status:sourceId===' 001 '?'possible_match':'no_visible_match'}));
 const rows=mergeReceiptReview(out.rows,answers);assert.equal(rows[0].status,'possible_match');assert.equal(rows[2].status,'possible_match');assert.equal(rows[1].status,'no_visible_match');
});
test('review refuses invalid input and incomplete or inconsistent results',()=>{
 for(const value of ['', '  ', 'x'.repeat(513), '\ud800', 'x\0z'])assert.throws(()=>prepareReceiptReview({headers:['id'],rows:[[value]]},0));
 const plan=prepareReceiptReview({headers:['id'],rows:[['a'],['b']]},0);
 assert.throws(()=>mergeReceiptReview(plan.rows,[{sourceId:'a',status:'possible_match'}]));
 assert.throws(()=>mergeReceiptReview(plan.rows,[{sourceId:'a',status:'possible_match'},{sourceId:'b',status:'wrong'}]));
});

test('review splits heavily escaped and multibyte IDs within full JSON request limits',()=>{
 const rows=Array.from({length:205},(_,i)=>[String(i).padStart(3,'0')+'\u0001'.repeat(500)+'😀']);
 const plan=prepareReceiptReview({headers:['id'],rows},0);
 assert.ok(plan.chunks.length>3,'escaped IDs must be split by actual request size');
 assert.deepEqual(plan.chunks.flat(),rows.map(row=>row[0]));
 for(const chunk of plan.chunks){
  assert.ok(chunk.length>0&&chunk.length<=500);
  for(const kind of ['customers','properties','jobs']){
   const bytes=new TextEncoder().encode(JSON.stringify({kind,sourceIds:chunk})).length;
   assert.ok(bytes<=200*1024,`${kind} request is ${bytes} bytes`);
  }
 }
});

test('byte-aware review preserves all 10,000 IDs in order and never repeats duplicates',()=>{
 const rows=Array.from({length:10000},(_,i)=>[`${String(i).padStart(5,'0')} quote\" slash\\ 雪`]);
 rows[9999]=rows[0];
 const plan=prepareReceiptReview({headers:['id'],rows},0);
 assert.equal(plan.rows.length,10000);
 assert.equal(plan.chunks.flat().length,9999);
 assert.deepEqual(plan.chunks.flat(),rows.slice(0,-1).map(row=>row[0]));
 assert.equal(plan.rows[9999].sourceId,rows[0][0]);
 assert.equal(plan.chunks.length,20);
 for(const chunk of plan.chunks)assert.ok(chunk.length<=500&&new TextEncoder().encode(JSON.stringify({kind:'properties',sourceIds:chunk})).length<=200*1024);
});

test('ten thousand short IDs use twenty batches without loss',()=>{
 const rows=Array.from({length:10000},(_,i)=>[String(i)]),plan=prepareReceiptReview({headers:['id'],rows},0);
 assert.equal(plan.chunks.length,20);
 assert.ok(plan.chunks.every(chunk=>chunk.length===500));
 assert.deepEqual(plan.chunks.flat(),rows.map(row=>row[0]));
});

test('presentation filters preserve all 10,000 rows, order and repeated IDs',()=>{
 const rows=Array.from({length:10000},(_,i)=>({row:i+2,sourceId:i%4===0?'repeated':String(i),status:i%3===0?'possible_match':'no_visible_match'}));
 const possible=filterReceiptReview(rows,'possible_match'),none=filterReceiptReview(rows,'no_visible_match');
 assert.equal(filterReceiptReview(rows,'all').length,10000);
 assert.equal(possible.length,3334);assert.equal(none.length,6666);
 assert.deepEqual(possible.map(row=>row.row),rows.filter(row=>row.status==='possible_match').map(row=>row.row));
 assert.equal(possible[0].sourceId,'repeated');assert.equal(possible.at(-1).row,10001);
 assert.deepEqual(filterReceiptReview([{row:2,sourceId:'a',status:'no_visible_match'}],'possible_match'),[]);
 assert.throws(()=>filterReceiptReview(rows,'other'));
});
