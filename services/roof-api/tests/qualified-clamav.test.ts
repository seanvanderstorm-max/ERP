import {test} from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {createServer,type Socket} from 'node:net';
import {once} from 'node:events';
import {createQualifiedClamavScanner,parseClamavVersion} from '../src/documents/qualified-clamav.js';
const fixtureStamp=Date.now()-1000;
const days=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function version(ms:number,db=12345){const d=new Date(ms);return `ClamAV 1.4.6/${db}/${days[d.getUTCDay()]} ${months[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2,' ')} ${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}:${String(d.getUTCSeconds()).padStart(2,'0')} ${d.getUTCFullYear()}\0`;}
const wire=(s:string)=>Buffer.from(s,'ascii');
type Handler=(type:'version'|'scan',content:Buffer,s:Socket,index:number)=>void;
async function daemon(handler:Handler){
 const seen:{type:string;content:Buffer}[]=[],sockets=new Set<Socket>();
 const server=createServer(socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.on('error',()=>{});let input=Buffer.alloc(0),done=false;socket.on('data',(chunk:Buffer)=>{
  if(done)return;input=Buffer.concat([input,chunk]);if(input.subarray(0,9).equals(wire('zVERSION\0'))){done=true;seen.push({type:'version',content:Buffer.alloc(0)});handler('version',Buffer.alloc(0),socket,seen.length-1);return;}
  if(input.length<14)return;const length=input.readUInt32BE(10),total=18+length;if(input.length<total)return;
  assert.equal(input.subarray(0,10).toString('ascii'),'zINSTREAM\0');assert.equal(input.readUInt32BE(14+length),0);done=true;const content=Buffer.from(input.subarray(14,14+length));seen.push({type:'scan',content});handler('scan',content,socket,seen.length-1);
 });});server.listen(0,'127.0.0.1');await once(server,'listening');const a=server.address();if(!a||typeof a==='string')throw Error('Expected loopback');
 return {port:a.port,seen,close:async()=>{for(const s of sockets)s.destroy();await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}};
}
const answer=(s:Socket,v:string)=>s.end(wire(v));
const good:Handler=(type,content,s)=>{if(type==='version')return answer(s,version(fixtureStamp));if(content.includes(wire('EICAR')))return answer(s,'stream: Eicar-Signature FOUND\0');answer(s,'stream: OK\0');};

test('VERSION requires exact valid UTC date, version, freshness and framing',()=>{
 const now=Date.UTC(2026,10,1,21),max=24*3600000;assert.ok(parseClamavVersion(wire(version(now-1000)),now,max));
 for(const bad of [version(now+1000),version(now-max-1000),version(now).replace('Sun','Mon'),version(now).replace('Nov  1','Feb 30'),version(now).replace('ClamAV','Other'),version(now).replace('/12345/','/0/'),version(now).replace('\0',''),version(now).replace('\0',' UTC\0'),version(now)+'extra',version(now)+'other\0'])assert.equal(parseClamavVersion(wire(bad),now,max),null,bad);
});
test('fresh unchanged VERSION, clean and EICAR controls gate each document',async()=>{
 const d=await daemon(good);try{const input=Buffer.from('private job document'),scanner=createQualifiedClamavScanner({port:d.port,maxSignatureAgeHours:24,timeoutMs:1000});assert.equal(await scanner.scan(input,'text/csv'),'clean');assert.deepEqual(d.seen.map(x=>x.type),['version','scan','scan','scan','version']);assert.deepEqual(d.seen[3]!.content,input);assert.equal(d.seen[2]!.content.length,68);assert.equal(createHash('md5').update(d.seen[2]!.content).digest('hex'),'44d88612fea8a8f36de82e1278abb02f');assert.equal(await scanner.scan(input,'text/csv'),'clean');assert.equal(d.seen.length,10);}finally{await d.close();}
});
test('qualified scanner identity binds policy and the exact current signature database',async()=>{
 let signatureDatabase=12345;
 const d=await daemon((type,content,s)=>type==='version'?answer(s,version(fixtureStamp,signatureDatabase)):good(type,content,s,0));
 try{
  const scanner=createQualifiedClamavScanner({port:d.port,maxSignatureAgeHours:24,timeoutMs:1000});
  assert.equal(scanner.qualificationIdentity,null);
  assert.equal(await scanner.scan(wire('document'),'text/plain'),'clean');
  const original=scanner.qualificationIdentity;assert.match(original??'',/^[a-f0-9]{64}$/);
  signatureDatabase=12346;
  assert.equal(await scanner.scan(wire('document'),'text/plain'),'clean');
  assert.match(scanner.qualificationIdentity??'',/^[a-f0-9]{64}$/);
  assert.notEqual(scanner.qualificationIdentity,original,'A new signature database must have a distinct approval identity.');
 }finally{await d.close();}
});
test('stale, future, malformed and changed versions never release content',async()=>{
 for(const variant of ['stale','future','malformed','changed']){let count=0;const d=await daemon((type,content,s)=>{if(type==='version'){count++;return answer(s,variant==='malformed'?'bad\0':version(fixtureStamp+(variant==='future'?3600000:variant==='stale'?-49*3600000:0),variant==='changed'&&count>1?12346:12345));}return good(type,content,s,0);});try{assert.equal(await createQualifiedClamavScanner({port:d.port,maxSignatureAgeHours:24,timeoutMs:1000}).scan(wire('doc'),'text/csv'),'quarantined',variant);assert.equal(d.seen.length,variant==='changed'?5:1);}finally{await d.close();}}
});
test('invalid controls or misleading alerts fail closed',async()=>{
 for(const variant of ['bad-clean','missing-eicar','generic-found','misleading-eicar','multiframe']){const d=await daemon((type,content,s)=>{if(type==='version')return answer(s,version(fixtureStamp));const value=content.toString('ascii');if(value.includes('EICAR'))return answer(s,variant==='missing-eicar'?'stream: OK\0':variant==='generic-found'?'stream: Heuristics.Limits.Exceeded FOUND\0':variant==='misleading-eicar'?'stream: NOT_EICAR FOUND\0':'stream: Eicar-Signature FOUND\0');if(value.includes('harmless'))return answer(s,variant==='bad-clean'?'stream: Eicar-Signature FOUND\0':variant==='multiframe'?'stream: OK\0stream: OK\0':'stream: OK\0');return good(type,content,s,0);});try{assert.equal(await createQualifiedClamavScanner({port:d.port,maxSignatureAgeHours:24,timeoutMs:1000}).scan(wire('doc'),'text/csv'),'quarantined',variant);assert.ok(d.seen.length<=3);}finally{await d.close();}}
});
test('detected documents remain rejected',async()=>{
 const d=await daemon((type,content,s)=>{if(type==='scan'&&content.equals(wire('infected fixture')))return answer(s,'stream: Some-Malware FOUND\0');return good(type,content,s,0);});try{assert.equal(await createQualifiedClamavScanner({port:d.port,maxSignatureAgeHours:24,timeoutMs:1000}).scan(wire('infected fixture'),'text/csv'),'rejected');}finally{await d.close();}
});
test('timeout and concurrency cap quarantine without leaked sockets',async()=>{
 const d=await daemon(()=>{});try{const scanner=createQualifiedClamavScanner({port:d.port,maxSignatureAgeHours:24,timeoutMs:200});const jobs=Array.from({length:4},()=>scanner.scan(wire('doc'),'text/csv'));assert.equal(await scanner.scan(wire('doc'),'text/csv'),'quarantined');assert.deepEqual(await Promise.all(jobs),Array(4).fill('quarantined'));assert.equal(d.seen.length,4);}finally{await d.close();}
});
test('snapshots bytes and configuration before any asynchronous qualification',async()=>{
 const d=await daemon((type,content,s,i)=>{if(type==='version'&&i===0)return void setTimeout(()=>good(type,content,s,i),50);good(type,content,s,i);});try{const options={port:d.port,maxSignatureAgeHours:24,timeoutMs:1000},scanner=createQualifiedClamavScanner(options),input=wire('original bytes');const result=scanner.scan(input,'text/csv');input.fill(88);options.port=1;options.maxSignatureAgeHours=1;options.timeoutMs=100;assert.equal(await result,'clean');assert.equal(d.seen[3]!.content.toString(),'original bytes');}finally{await d.close();}
});
test('wall clock jumps during a scan prevent release',async()=>{
 const actual=Date.now,base=actual();let clock=base;Date.now=()=>clock;
 const d=await daemon((type,content,s,i)=>{if(type==='version'&&i===0){clock+=10000;answer(s,version(fixtureStamp));return;}good(type,content,s,i);});
 try{assert.equal(await createQualifiedClamavScanner({port:d.port,maxSignatureAgeHours:24,timeoutMs:1000}).scan(wire('doc'),'text/csv'),'quarantined');assert.equal(d.seen.length,1);}finally{Date.now=actual;await d.close();}
});
