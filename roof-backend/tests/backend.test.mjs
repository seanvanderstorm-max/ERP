import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import fs from 'node:fs/promises';
import { calculate, splitPieces, rateBand, roundQuantity, normalizeLengths, quoteLines, categoryAllowance, stockCandidateScore, containsStockLength, stockCandidates, accumulateLabourLine, findRateItem } from '../src/calculations.mjs';
import { createServer } from '../src/server.mjs';

test('quantity rounding preserves the recovered tolerance and unusual negative behavior', () => {
  assert.equal(roundQuantity({value:2.009}).quantity, 2);
  assert.equal(roundQuantity({value:2.011}).quantity, 3);
  assert.equal(roundQuantity({value:-2.5}).quantity, -1);
  assert.equal(roundQuantity({value:0}).quantity, 0);
});
test('band lookup uses threshold tolerance, final fallback and earliest matching index', () => {
  const input = {thresholds:[10,20,30], rates:[5,4,3]};
  assert.deepEqual(rateBand({...input,quantity:10.0005}), {band:1,rate:5});
  assert.deepEqual(rateBand({...input,quantity:10.002}), {band:2,rate:4});
  assert.deepEqual(rateBand({...input,quantity:90}), {band:3,rate:3});
  assert.deepEqual(rateBand({thresholds:[],rates:[],quantity:10}), {band:null,rate:0});
  assert.deepEqual(rateBand({thresholds:[100,1],rates:[7,9],quantity:50}), {band:1,rate:7});
});
test('category lookup does not invent absent category 9 or silently fill missing settings', () => {
  assert.deepEqual(categoryAllowance({category:9,settings:{}}), {offset:null,allowance:0});
  assert.deepEqual(categoryAllowance({category:23,settings:{'0x540':150}}), {offset:'0x540',allowance:150});
  assert.throws(() => categoryAllowance({category:0,settings:{}}), /missing 0x3a8/);
});
test('split equalizes pieces after per-joint allowance, preserving fallback', () => {
  assert.deepEqual(splitPieces({mode:0,stockLength:6000,allowance:150,runLength:12000}), {count:3,pieceLength:4100,fallback:false});
  assert.deepEqual(splitPieces({mode:0,stockLength:0.5,allowance:10,runLength:9}), {count:1,pieceLength:9,fallback:true});
});
test('split uses integer-truncated operands, not floating point ceiling', () => {
  assert.deepEqual(splitPieces({mode:2,stockLength:3.1,allowance:0,runLength:6.9}), {count:2,pieceLength:3.45,fallback:false});
  assert.equal(Math.ceil(6.9/3.1), 3);
});
test('fixed-stock mode adds allowance per initial piece then recounts', () => {
  assert.deepEqual(splitPieces({mode:1,stockLength:6000,allowance:150,runLength:12000}), {count:3,pieceLength:6000,fallback:false});
});
test('invalid split domains fail explicitly instead of looping or returning infinity', () => {
  assert.throws(() => splitPieces({mode:0,stockLength:10,allowance:10,runLength:20}), {code:'NON_TERMINATING_DOMAIN'});
  assert.throws(() => splitPieces({mode:0,stockLength:10,allowance:0,runLength:0.5}), {code:'UNSUPPORTED_DOMAIN'});
  assert.throws(() => splitPieces({mode:0,stockLength:Infinity,allowance:0,runLength:2}));
});
test('equalized mode covers its adjusted run without exceeding stock over a deterministic grid', () => {
  for (const stockLength of [100,150,800]) for (const allowance of [0,10,50]) for (const runLength of [220,901,1600]) {
    const {count,pieceLength} = splitPieces({mode:0,stockLength,allowance,runLength});
    if (count > 1) {
      assert.ok(pieceLength <= stockLength + 1e-9);
      assert.ok(Math.abs(count*pieceLength-(count-1)*allowance-runLength)<1e-8);
    }
  }
});
test('normalization preserves the 0.9 expression and does not mutate inputs', () => {
  const lengths = [10,10.05,10.2,11];
  assert.deepEqual(normalizeLengths({lengths,increment:1}).lengths, [10,10,11,11]);
  assert.deepEqual(lengths, [10,10.05,10.2,11]);
  assert.deepEqual(normalizeLengths({lengths,increment:0}).lengths, lengths);
  assert.throws(() => normalizeLengths({lengths,increment:1,mode:'imperial'}), {code:'UNIMPLEMENTED_RULE'});
});
test('measurement factors and provenance stay explicit', () => {
  assert.equal(calculate('convert-measurement',{value:304.8,dimension:'length',system:'imperial'}).result.value, 1);
  assert.equal(calculate('convert-measurement',{value:1000000,dimension:'area',system:'metric'}).result.value, 1);
  assert.equal(calculate('convert-measurement',{value:10000000000,dimension:'area',system:'metric'}).result.value, 10000);
  for (const value of [-1,Infinity,NaN]) assert.throws(() => calculate('convert-measurement',{value,dimension:'area',system:'metric'}));
  assert.equal(calculate('round-quantity',{value:2}).provenance.runtimeParityVerified,false);
  assert.throws(() => calculate('roof-solver', {}), {code:'UNIMPLEMENTED_RULE'});
});
test('new quote policy rounds each line exactly and rejects unsafe totals', () => {
  assert.equal(quoteLines({lines:[{unitPriceCents:101,quantityMilli:500},{unitPriceCents:101,quantityMilli:500}]}).subtotalCents,102);
  assert.equal(quoteLines({lines:[]}).subtotalCents,0);
  assert.throws(() => quoteLines({lines:[{unitPriceCents:Number.MAX_SAFE_INTEGER,quantityMilli:2000}]}),/safe integer/);
  assert.throws(() => quoteLines({lines:[{unitPriceCents:1,quantityMilli:0.5}]}),/integer/);
});
test('stock score preserves the asymmetric recovered expression', () => {
  assert.equal(stockCandidateScore({primaryCount:2,primaryLength:6,secondaryCount:1,secondaryLength:3}).score, Math.sqrt(1.5));
  assert.equal(stockCandidateScore({primaryCount:1,primaryLength:6,secondaryCount:0,secondaryLength:0}).score,0);
});
test('membership uses a near-zero terminator before later values', () => {
  assert.equal(containsStockLength({value:6,lengths:[3,0,6]}).found,false);
  assert.equal(containsStockLength({value:6.0005,lengths:[3,6]}).found,true);
  assert.equal(containsStockLength({value:6.002,lengths:[3,6]}).found,false);
});
test('stock candidate generation keeps native remainder tolerance and does not claim optimization', () => {
  const stockLengths=[3000,6000];
  const r=stockCandidates({runLength:10000,stockLengths});
  assert.equal(r.candidates[0].primaryCount,4); assert.equal(r.candidates[1].primaryCount,2);
  assert.equal(r.selectedCandidate,null); assert.deepEqual(stockLengths,[3000,6000]);
  const short=stockCandidates({runLength:6000.5,stockLengths:[6000]}).candidates[0];
  assert.equal(short.excessLength,-0.5);
  assert.deepEqual(stockCandidates({runLength:5000,stockLengths:[0]}).effectiveStockLengths,[5000]);
  assert.equal(stockCandidates({runLength:8000,stockLengths:[6000,3000]}).candidates[0].primaryCount,2);
  assert.throws(()=>stockCandidates({runLength:10,stockLengths:Array(26).fill(1)}));
});
test('labour merge adds quantity to every matching row without silently recomputing amount', () => {
  const rows=[{description:'Ridge',quantity:2,rate:5,amount:10},{description:'RIDGE',quantity:1,rate:5.0005,amount:5.0005}];
  const result=accumulateLabourLine({rows,description:'ridge',quantity:3,alternateQuantity:8,rate:5,mode:0,skipMarker:'',nonMergeDescription:'Special'});
  assert.equal(result.action,'merged'); assert.deepEqual(result.matchedRows,[0,1]);
  assert.equal(result.rows[0].quantity,5); assert.equal(result.rows[0].amount,10);
  assert.equal(result.rows[1].quantity,4); assert.equal(rows[0].quantity,2);
});
test('labour append, special-description, marker and capacity paths preserve distinct outcomes', () => {
  const input={rows:[],description:'Ridge',quantity:3,alternateQuantity:8,rate:5,mode:1,skipMarker:'',nonMergeDescription:'Special'};
  assert.deepEqual(accumulateLabourLine(input).rows,[{description:'Ridge',quantity:8,rate:5,amount:40}]);
  assert.equal(accumulateLabourLine({...input,skipMarker:'x'}).action,'skipped');
  assert.throws(()=>accumulateLabourLine({...input,skipMarker:'\0x'}),/embedded NULs/);
  const rows=Array.from({length:500},()=>({description:'Special',quantity:1,rate:5,amount:5}));
  assert.equal(accumulateLabourLine({...input,rows}).action,'capacity-reached');
  assert.equal(accumulateLabourLine({...input,rows:rows.slice(0,1),description:'Special'}).rows.length,2);
});
test('rate item search is case-sensitive, first-match and one-based across all 100 slots', () => {
  const names=Array(100).fill(''); names[0]='Ridge'; names[3]='Ridge'; names[99]='Valley';
  assert.deepEqual(findRateItem({name:'Ridge',names}),{found:true,index:1});
  assert.deepEqual(findRateItem({name:'ridge',names}),{found:false,index:0});
  assert.deepEqual(findRateItem({name:'Valley',names}),{found:true,index:100});
  assert.deepEqual(findRateItem({name:'',names}),{found:true,index:2});
  assert.throws(()=>findRateItem({name:'Ridge',names:['Ridge']}),/100 native/);
});
test('DAB directory supports both tagged layouts, type masks and linked blocks', () => {
  for (const [tag,stride] of [['!!LFILE!!',54],['!!NFILE!!',32]]) {
    const bytes=Buffer.alloc(1024);bytes.write(tag,24,'latin1');bytes[4+stride-1]=16;bytes.writeUInt32LE(512,0);
    const offset=512+4;bytes.writeUInt32LE(1234,offset);bytes.writeUInt32LE(5678,offset+4);
    bytes.write('Model A',offset+20,'latin1');bytes[offset+stride-1]=1;
    const response=calculate('read-dab-directory',{dataBase64:bytes.toString('base64')});
    assert.equal(response.result.blocksVisited,2);assert.equal(response.result.entries.length,1);
    assert.equal(response.result.entries[0].name,'Model A');assert.equal(response.result.entries[0].value1,5678);
    assert.equal(response.result.geometryDecoded,false);
    assert.equal(response.provenance.sourceSha256,'0eeff5c2cfb093fd735fdec6b48a699a2c715370f985f9832236682df3464bf2');
    assert.equal(calculate('read-dab-directory',{dataBase64:bytes.toString('base64'),typeMask:2}).result.entries.length,0);
  }
});
test('DAB parser rejects corrupt links, cycles, unknown layouts and noncanonical input', () => {
  const bytes=Buffer.alloc(1024);bytes.write('!!LFILE!!',24,'latin1');
  const run=()=>calculate('read-dab-directory',{dataBase64:bytes.toString('base64')});
  bytes.writeUInt32LE(512,0);bytes.writeUInt32LE(512,512);assert.throws(run,/cycle/);
  bytes.writeUInt32LE(1024,0);assert.throws(run,/outside/);
  bytes.writeUInt32LE(7,0);assert.throws(run,/unaligned/);
  bytes.fill(0);assert.throws(run,/Only recognized/);
  assert.throws(()=>calculate('read-dab-directory',{dataBase64:'%%%'}));
  assert.throws(()=>calculate('read-dab-directory',{dataBase64:null}),{code:'INVALID_INPUT'});
});
test('planar loop measurements subtract holes, retain boundary lengths and ignore winding', () => {
  const outer=[[0,0],[10,0],[10,10],[0,10]],hole=[[1,1],[3,1],[3,3],[1,3]];
  const a=calculate('measure-planar-loops',{loops:[outer,hole]}).result;
  assert.equal(a.area,96);assert.equal(a.perimeter,48);
  assert.deepEqual(a.centroid,[5.125,5.125]);assert.equal(a.topologyValidated,false);
  const b=calculate('measure-planar-loops',{loops:[outer.toReversed(),hole.toReversed()]}).result;
  assert.deepEqual(b,a);
  const triangle=calculate('measure-planar-loops',{loops:[[[0,0],[6,0],[0,3]]]}).result;
  assert.equal(triangle.area,9);assert.deepEqual(triangle.centroid,[2,1]);
});
test('planar loop input rejects degeneracy, excess holes and invalid points', () => {
  const run=loops=>calculate('measure-planar-loops',{loops});
  assert.throws(()=>run([]));assert.throws(()=>run([[[0,0],[1,0],[2,0]]]));
  assert.throws(()=>run([[[0,0],[1,0],[0,1]],[[0,0],[2,0],[0,2]]]));
  assert.throws(()=>run([[[0,0,0],[1,0],[0,1]]]));
});
test('quote summary matches the displayed 1999 tutorial totals without asserting runtime parity', async () => {
  const input=JSON.parse(await fs.readFile(new URL('../examples/historical-quote-summary.json',import.meta.url),'utf8'));
  const response=calculate('quote-summary',input);
  assert.equal(response.result.materialTotalCents,966388);
  assert.equal(response.result.labourTotalCents,886722);
  assert.equal(response.result.taxCents,185311);
  assert.equal(response.result.totalCents,2038421);
  assert.equal(response.provenance.runtimeParityVerified,false);
  assert.equal(response.provenance.address,null);
});
test('quote summary makes half-cent rounding and input bounds explicit', () => {
  const input={materialSubtotalCents:1,labourSubtotalCents:1,materialMarkupBasisPoints:5000,labourMarkupBasisPoints:5000,taxBasisPoints:1250};
  assert.equal(calculate('quote-summary',input).result.totalCents,5);
  assert.throws(()=>calculate('quote-summary',{...input,taxBasisPoints:-1}));
  assert.throws(()=>calculate('quote-summary',{...input,materialSubtotalCents:1.5}));
  assert.throws(()=>calculate('quote-summary',{...input,materialSubtotalCents:Number.MAX_SAFE_INTEGER}));
});
test('HTTP API serves actual computations, metadata and clear unsupported/error responses', async (t) => {
  const server = await createServer(); server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await (await fetch(base+'/health')).json()).status, 'ok');
  const caps = await (await fetch(base+'/v1/capabilities')).json();
  assert.equal(caps.featureModules.reduce((n,m)=>n+m.capabilities.length,0),169);
  assert.ok(caps.featureModules.every(m=>m.capabilities.every(c=>c.implementationStatus==='not-fully-implemented')));
  const post = (path,body,headers={}) => fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body});
  const response = await post('/v1/calculate/split-pieces',JSON.stringify({mode:0,stockLength:6000,allowance:150,runLength:12000}));
  assert.equal(response.status,200); assert.equal((await response.json()).result.count,3);
  assert.equal((await post('/v1/calculate/roof-solver','{}')).status,501);
  assert.equal((await post('/v1/calculate/round-quantity','{"value":null}')).status,422);
  assert.equal((await post('/v1/calculate/round-quantity','{')).status,422);
  assert.equal((await post('/v1/calculate/round-quantity','{}',{'Content-Type':'text/plain'})).status,415);
  assert.equal((await post('/v1/calculate/round-quantity','{}',{'Origin':'https://example.com'})).status,403);
  assert.equal((await post('/v1/calculate/round-quantity',JSON.stringify({padding:'x'.repeat(270000)}))).status,413);
  const hostStatus = await new Promise((resolve,reject) => {
    http.get(base+'/health',{headers:{Host:'example.com'}},response=>{response.resume();resolve(response.statusCode);}).on('error',reject);
  });
  assert.equal(hostStatus,403);
  assert.equal((await fetch(base+'/missing')).status,404);
});
