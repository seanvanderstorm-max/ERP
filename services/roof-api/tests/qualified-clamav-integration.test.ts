import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type Socket} from 'node:net';
import {once} from 'node:events';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,branchAId} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {createRecord} from '../src/commands/receipt.js';
import {uploadDocument,rescanDocument,downloadDocument} from '../src/documents/service.js';
import {createQualifiedClamavScanner} from '../src/documents/qualified-clamav.js';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1kAAAAASUVORK5CYII=','base64');
const day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function version(ms:number){const d=new Date(ms);return `ClamAV 1.4.6/12345/${day[d.getUTCDay()]} ${months[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2,' ')} ${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}:${String(d.getUTCSeconds()).padStart(2,'0')} ${d.getUTCFullYear()}\0`;}
async function daemon(){let stale=false,missing=false;const sockets=new Set<Socket>(),now=Date.now()-1000;
 const server=createServer(socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.on('error',()=>{});let bytes=Buffer.alloc(0),done=false;socket.on('data',(chunk:Buffer)=>{if(done)return;bytes=Buffer.concat([bytes,chunk]);if(bytes.subarray(0,9).toString()==='zVERSION\0'){done=true;socket.end(version(now-(stale?49*3600000:0)));return;}if(bytes.length<14)return;const n=bytes.readUInt32BE(10);if(bytes.length<18+n)return;done=true;const data=bytes.subarray(14,14+n).toString('ascii');socket.end(data.includes('EICAR')&&!missing?'stream: Eicar-Signature FOUND\0':'stream: OK\0');});});
 server.listen(0,'127.0.0.1');await once(server,'listening');const addr=server.address();if(!addr||typeof addr==='string')throw Error('loopback unavailable');return {port:addr.port,setStale:(v:boolean)=>stale=v,setMissing:(v:boolean)=>missing=v,close:async()=>{for(const s of sockets)s.destroy();await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}};
}
test('stale definitions and failed self-test never produce a clean upload or rescan; guarded clean path preserves bytes',async()=>{
 const db=await setupDatabase(),d=await daemon();try{
 const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://test.invalid',subject:'guarded-test',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'test',reason:'Guard integration'});
 const ctx={...tenantAWriter,subject:m.id,grants},customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'guard-customer',payload:{displayName:'Guard customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'guard-property',payload:{customerId:customer.id,addressLine1:'1 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'guard-job',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'GUARD1',name:'Guard job'}})).result.record;
 const input={jobId:job.id,key:'guard-upload',filename:'roof.png',mediaType:'image/png',bytes:png},scanner=createQualifiedClamavScanner({port:d.port,maxSignatureAgeHours:24,timeoutMs:1000});
 d.setStale(true);const original=(await uploadDocument(db.pool,ctx,input,{scanner})).result;assert.equal(original.version.scanState,'quarantined');await assert.rejects(downloadDocument(db.pool,ctx,job.id,original.document.id,original.version.id),{code:'DOCUMENT_QUARANTINED'});
 await assert.rejects(rescanDocument(db.pool,ctx,job.id,original.document.id,original.version.id,1,'stale-rescan',{scanner}),{code:'DOCUMENT_SCANNER_UNAVAILABLE'});
 d.setStale(false);d.setMissing(true);await assert.rejects(rescanDocument(db.pool,ctx,job.id,original.document.id,original.version.id,1,'failed-control',{scanner}),{code:'DOCUMENT_SCANNER_UNAVAILABLE'});
 d.setMissing(false);const clean=await rescanDocument(db.pool,ctx,job.id,original.document.id,original.version.id,1,'clean-rescan',{scanner});assert.equal(clean.result.version.scanState,'clean');assert.equal(clean.result.version.number,2);assert.equal(clean.result.sourceVersionId,original.version.id);assert.deepEqual((await downloadDocument(db.pool,ctx,job.id,original.document.id,clean.result.version.id)).bytes,png);
 }finally{await d.close();await db.close();}
});
