import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateTakeoff} from '../src/takeoffs/calculation.js';
import {geometryInput,roofGeometry} from './helpers/geometry-data.js';
import {takeoffInput,takeoffFixture} from './helpers/takeoff-fixture.js';
import {setupDatabase} from './helpers/database.js';
import {takeoffCommand,takeoffRead,takeoffManifest} from '../src/takeoffs/service.js';
import {bindingFixture} from './helpers/binding-fixture.js';
import {estimateCommand,estimateRead,estimateManifest} from '../src/estimates/service.js';
import {uploadDocument} from '../src/documents/service.js';
import {withScope} from '../src/db/scope.js';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
const code=(value:string)=>(e:any)=>e.code===value;
test('roof geometry independently computes 1000 sqft plan, 5:12 surface area and 3-4-5 linear length',()=>{
 const result=calculateTakeoff(geometryInput()) as any;assert.equal(result.engine,'takeoff-v2');assert.equal(result.lines[0].geometry.planArea,'1000');assert.equal(result.lines[0].baseQuantity,'1083.333333');assert.equal(result.lines[0].quantityWithWaste,'1191.666667');assert.equal(result.lines[1].baseQuantity,'50');assert.equal(result.fieldVerified,false);
});
test('calibration, signed coordinates, winding, metric units, flat planes and irrational pitch reproduce independent quantities',()=>{
 const p=geometryInput();p.scale='999';assert.equal((calculateTakeoff(p) as any).geometry.planArea,'1000','Legacy multiplier must not apply to calibrated roof geometry');
 p.geometry.calibration={drawingDistance:'2',realDistance:'1',notes:'Two drawing units equal one real foot'};let r=calculateTakeoff(p) as any;assert.equal(r.geometry.planArea,'250');assert.equal(r.lines[1].baseQuantity,'25');
 p.geometry.calibration={drawingDistance:'1',realDistance:'1',notes:'Real meters'};p.geometry.unit='m';p.geometry.features=[];p.geometry.planes[0]!.vertices=[{x:'-3.048',y:'-3.048'},{x:'0',y:'-3.048'},{x:'0',y:'0'},{x:'-3.048',y:'0'}];p.geometry.planes[0]!.pitchRise='9';r=calculateTakeoff(p) as any;assert.equal(r.lines[0].geometry.planArea,'100');assert.equal(r.lines[0].baseQuantity,'125');p.geometry.planes[0]!.vertices.reverse();assert.equal((calculateTakeoff(p) as any).lines[0].baseQuantity,'125');
 const flat=geometryInput();flat.geometry.features=[];flat.geometry.planes[0]!.vertices=[{x:'0',y:'0'},{x:'4',y:'0'},{x:'0',y:'3'}];flat.geometry.planes[0]!.pitchRise='0';assert.equal((calculateTakeoff(flat) as any).lines[0].baseQuantity,'6');
 const irrational=geometryInput();irrational.geometry.planes[0]!.pitchRise='12';assert.equal((calculateTakeoff(irrational) as any).lines[0].baseQuantity,'1414.213562');
 const edge=geometryInput();edge.geometry.features[0]={...edge.geometry.features[0]!,lengthBasis:'slope',pitchRise:'3',pitchRun:'4'} as any;assert.equal((calculateTakeoff(edge) as any).lines[1].baseQuantity,'62.5');
 const inch=geometryInput();inch.geometry.unit='in';inch.geometry.planes=[];inch.geometry.features[0]!.end={x:'36',y:'48'};assert.equal((calculateTakeoff(inch) as any).lines[0].baseQuantity,'5');
});
test('invalid, concave, self-intersecting, degenerate, overlapping and excessive geometry is rejected without quantities',()=>{
 const mutate=(fn:(p:any)=>void)=>{const p=geometryInput();fn(p);assert.throws(()=>calculateTakeoff(p));};
 mutate(p=>p.geometry.planes[0].vertices=[{x:'0',y:'0'},{x:'10',y:'10'},{x:'0',y:'10'},{x:'10',y:'0'}]);
 mutate(p=>p.geometry.planes[0].vertices=[{x:'0',y:'0'},{x:'10',y:'0'},{x:'5',y:'5'},{x:'10',y:'10'},{x:'0',y:'10'}]);
 mutate(p=>p.geometry.planes[0].vertices[1]=p.geometry.planes[0].vertices[0]);
 mutate(p=>p.geometry.planes[0].vertices=[{x:'0',y:'0'},{x:'1',y:'0'},{x:'2',y:'0'}]);
 mutate(p=>p.geometry.planes.push({...p.geometry.planes[0],key:'duplicate'}));
 mutate(p=>p.geometry.planes.push({...p.geometry.planes[0],key:'overlap',vertices:[{x:'20',y:'0'},{x:'60',y:'0'},{x:'60',y:'25'},{x:'20',y:'25'}]}));
 mutate(p=>p.geometry.planes.push({...p.geometry.planes[0],key:'contained',vertices:[{x:'1',y:'1'},{x:'2',y:'1'},{x:'2',y:'2'},{x:'1',y:'2'}]}));
 mutate(p=>p.geometry.features.push({...p.geometry.features[0],key:'reverse',start:p.geometry.features[0].end,end:p.geometry.features[0].start}));
 mutate(p=>p.geometry.features.push({...p.geometry.features[0],key:'partial',start:{x:'15',y:'20'},end:{x:'60',y:'80'}}));
 mutate(p=>p.geometry.features[0].end=p.geometry.features[0].start);
 for(const value of ['0','-1','1e2','1.0000001',2])mutate(p=>p.geometry.calibration.drawingDistance=value);
 for(const value of [null,'-1','49','1000001'])mutate(p=>p.geometry.planes[0].pitchRise=value);
 mutate(p=>p.geometry.planes[0].pitchRun='0');mutate(p=>p.geometry.features[0].pitchRise='5');mutate(p=>p.geometry.unit='pixels');mutate(p=>p.geometry.planes[0].vertices[0].x='1000001');
 mutate(p=>p.geometry.planes=Array.from({length:21},(_,i)=>({...p.geometry.planes[0],key:'plane'+i})));mutate(p=>p.geometry.features=Array.from({length:81},(_,i)=>({...p.geometry.features[0],key:'edge'+i})));
 mutate(p=>p.lines=[{...takeoffInput().lines[0],key:'main-plane'}]);
});
test('adjacent planes and touching feature endpoints do not double-count shared boundaries; legacy result stays exact',()=>{
 const p=geometryInput();p.geometry.planes.push({...p.geometry.planes[0]!,key:'adjacent',vertices:[{x:'40',y:'0'},{x:'80',y:'0'},{x:'80',y:'25'},{x:'40',y:'25'}]});p.geometry.features.push({...p.geometry.features[0]!,key:'next-edge',start:{x:'30',y:'40'},end:{x:'60',y:'80'}});
 const r=calculateTakeoff(p) as any;assert.equal(r.geometry.planArea,'2000');assert.equal(r.geometry.surfaceArea,'2166.666666');assert.equal(r.geometry.featureLength,'100');assert.equal(r.lines.length,4);
 const legacy=calculateTakeoff(takeoffInput()) as any;assert.equal(legacy.engine,'takeoff-v1');assert.equal(legacy.lines[0].baseQuantity,'1000');assert.equal(legacy.geometry,undefined);
});
test('bounded 100-quantity geometry, above-one-million takeoff lengths and quantity overflow follow explicit limits',()=>{
 const p=geometryInput(),plane=p.geometry.planes[0]!,edge=p.geometry.features[0]!;
 p.geometry.planes=Array.from({length:20},(_,i)=>({...plane,key:'plane-'+i,pitchRise:'0',wastePercent:'0',vertices:[{x:String(i*20),y:'0'},{x:String(i*20+10),y:'0'},{x:String(i*20+10),y:'10'},{x:String(i*20),y:'10'}]}));
 p.geometry.features=Array.from({length:80},(_,i)=>({...edge,key:'edge-'+i,start:{x:String(i*2),y:'100'},end:{x:String(i*2),y:'101'}}));const result=calculateTakeoff(p) as any;assert.equal(result.lines.length,100);assert.equal(result.geometry.surfaceArea,'2000');assert.equal(result.geometry.featureLength,'80');assert.throws(()=>calculateTakeoff({...p,lines:takeoffInput().lines}));
 const large=geometryInput();large.geometry.planes=[];large.geometry.features[0]!.end={x:'1000000',y:'1000000'};const r=calculateTakeoff(large) as any;assert.equal(r.lines[0].baseQuantity,'1414213.562373');assert.equal(r.geometry.featureLength,'1414213.562373');
 const excessive=geometryInput();excessive.geometry.calibration.drawingDistance='0.000001';excessive.geometry.calibration.realDistance='1000000';assert.throws(()=>calculateTakeoff(excessive));
});
test('reviewed geometry binds surface quantities explicitly while previous approved terms and legacy history remain frozen',async()=>{
 const db=await setupDatabase();try{const f=await bindingFixture(db);await estimateCommand(db.pool,f.ctx,'bind_takeoff',f.input,'bind-old',f.estimate.id,1);await estimateCommand(db.pool,f.ctx,'submit',{reason:'Original'},'submit-old',f.estimate.id,2);const approved=(await estimateCommand(db.pool,f.reviewer,'approve',{notes:'Original terms',acknowledgeLoss:false},'approve-old',f.estimate.id,3)).result.record;
 const {jobId,...revision}=f.takeoffCase;await takeoffCommand(db.pool,f.ctx,'revise',{...revision,input:geometryInput(),reason:'Explicit declared roof geometry'},'geometry-revision',f.takeoff.id,3);const computed=(await takeoffCommand(db.pool,f.ctx,'process',{reason:'Calculate roof geometry'},'geometry-process',f.takeoff.id,4)).result.record;assert.equal(computed.result.engine,'takeoff-v2');assert.equal(computed.result.lines[0].baseQuantity,'1083.333333');await assert.rejects(takeoffCommand(db.pool,f.ctx,'review',{resultSha256:computed.resultSha256,notes:'Self review'},'self',f.takeoff.id,5),code('SEPARATE_REVIEWER_REQUIRED'));await takeoffCommand(db.pool,f.reviewer,'review',{resultSha256:computed.resultSha256,notes:'Reviewed coordinates, calibration and declared pitch'},'geometry-review',f.takeoff.id,5);
 const old=await estimateRead(db.pool,f.ctx,'get',{id:f.estimate.id});assert.equal(old.state,'approved');assert.equal(old.totals.costCents,approved.totals.costCents);assert.equal(old.bindingIssues[0].code,'TAKEOFF_SOURCE_CONFLICT');await estimateCommand(db.pool,f.ctx,'revise',{reason:'Use explicit reviewed geometry'},'estimate-revise',old.id,4);const binding={...f.input,takeoffRevision:6,quantityKey:'main-plane',selection:'with_waste',wastePercent:'0'};const result=await estimateCommand(db.pool,f.ctx,'bind_takeoff',binding,'geometry-bind',old.id,5);const line=result.result.record.commercial.assemblies[0].lines[0];assert.equal(line.quantity,'11.916667');assert.equal(line.wastePercent,'0');assert.equal(line.takeoffBinding.quantity.geometry.planArea,'1000');assert.equal(line.takeoffBinding.assumptions.geometry.calibration.notes,geometryInput().geometry.calibration.notes);
 const handoff=await takeoffRead(db.pool,f.ctx,'handoff',{id:f.takeoff.id});assert.equal(handoff.artifact.assumptions.geometry.unit,'ft');assert.equal((await takeoffRead(db.pool,f.ctx,'versions',{id:f.takeoff.id})).records[2].snapshot.result.engine,'takeoff-v1');assert.equal((await estimateRead(db.pool,f.ctx,'versions',{id:old.id})).records[3].snapshot.totals.costCents,approved.totals.costCents);await estimateManifest(db.pool,f.ctx);await takeoffManifest(db.pool,f.ctx);
 }finally{await db.close();}
});
test('geometry processing obeys private scan gates, scoped revisions, concurrent receipt replay and atomic history',async()=>{
 const db=await setupDatabase(),parallel=new Pool({connectionString:databaseEnvironment().databaseUrl,max:2});try{const f=await takeoffFixture(db,false),input={...f.input,input:geometryInput()},r=(await takeoffCommand(db.pool,f.ctx,'create',input,'intake')).result.record;const failed=(await takeoffCommand(db.pool,f.ctx,'process',{reason:'Unscanned geometry'},'failed',r.id,1)).result.record;assert.equal(failed.state,'failed');assert.equal(failed.result,null);assert.equal(failed.failure,'DOCUMENT_QUARANTINED');
 const clean=(await uploadDocument(db.pool,f.ctx,{...f.upload,key:'clean',documentId:f.file.document.id,expectedRevision:1},{scanner:{name:'synthetic-geometry',scan:async()=> 'clean'}})).result;const {jobId,...revision}=input;await takeoffCommand(db.pool,f.ctx,'revise',{...revision,sourceVersionId:clean.version.id,reason:'Explicit clean source'},'clean-revision',r.id,2);
 const outcomes=await Promise.all(['one','one'].map(key=>takeoffCommand(parallel,f.ctx,'process',{reason:'Calculate once'},key,r.id,3)));assert.equal(outcomes.filter(r=>r.replayed).length,1);assert.equal((await takeoffRead(db.pool,f.ctx,'versions',{id:r.id})).records.length,4);
 await assert.rejects(takeoffCommand(db.pool,f.ctx,'review',{resultSha256:outcomes[0]!.result.record.resultSha256,notes:'Stale'},'old',r.id,3),code('REVISION_CONFLICT'));
 await db.owner.query("CREATE FUNCTION roof_ops.reject_geometry_history() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''synthetic history failure''; END'; CREATE TRIGGER reject_geometry_history BEFORE INSERT ON roof_ops.takeoff_version FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_geometry_history()");try{await assert.rejects(takeoffCommand(db.pool,f.reviewer,'review',{resultSha256:outcomes[0]!.result.record.resultSha256,notes:'Independent geometry review'},'review',r.id,4));assert.equal((await takeoffRead(db.pool,f.ctx,'get',{id:r.id})).state,'review_ready');}finally{await db.owner.query('DROP TRIGGER reject_geometry_history ON roof_ops.takeoff_version; DROP FUNCTION roof_ops.reject_geometry_history()');}
 await takeoffCommand(db.pool,f.reviewer,'review',{resultSha256:outcomes[0]!.result.record.resultSha256,notes:'Independent geometry review'},'review',r.id,4);await takeoffManifest(db.pool,f.ctx);
 const overflow=geometryInput();overflow.geometry.calibration.drawingDistance='0.000001';overflow.geometry.calibration.realDistance='1000000';await takeoffCommand(db.pool,f.ctx,'revise',{...revision,sourceVersionId:clean.version.id,input:overflow,reason:'Retain declared but unsupported output bounds'},'overflow-intake',r.id,5);const unavailable=(await takeoffCommand(db.pool,f.ctx,'process',{reason:'Reject numerical overflow'},'overflow-process',r.id,6)).result.record;assert.equal(unavailable.state,'failed');assert.equal(unavailable.failure,'INVALID_ROOF_GEOMETRY');assert.equal(unavailable.result,null);await takeoffManifest(db.pool,f.ctx);
 }finally{await parallel.end();await db.close();}
});
