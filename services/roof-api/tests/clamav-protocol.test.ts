import {test} from 'node:test';
import {type Socket} from 'node:net';
import {EventEmitter} from 'node:events';
import assert from 'node:assert/strict';
import {createClamavScanner,scanClamavSocket} from '../src/documents/clamav.js';
import {MAX_DOCUMENT_BYTES} from '../src/documents/service.js';
import {fakeClamd,reply} from './helpers/clamav-fixture.js';

test('INSTREAM sends exact bytes and one complete clean frame',async()=>{
 const fake=await fakeClamd(socket=>{socket.write('stream: ');setImmediate(()=>socket.end(Buffer.from('OK\0')));});
 try{
  const input=Buffer.from([0,1,2,255,0,7]);const scanner=createClamavScanner({port:fake.port});
  assert.equal(scanner.name,'clamav-instream');assert.equal(await scanner.scan(input,'application/pdf'),'clean');
  assert.equal(fake.frames.length,1);const frame=fake.frames[0]!;
  assert.equal(frame.subarray(0,10).toString('ascii'),'zINSTREAM\0');assert.equal(frame.readUInt32BE(10),input.length);assert.deepEqual(frame.subarray(14,14+input.length),input);assert.deepEqual(frame.subarray(14+input.length),Buffer.alloc(4));
 }finally{await fake.close();}
});

test('only complete unambiguous clamd replies can yield clean or rejected',async()=>{
 const cases:[string,'clean'|'rejected'|'quarantined'][]=[
  ['stream: OK\0','clean'],['stream: Win.Test.EICAR_HDB-1 FOUND\0','rejected'],
  ['stream: ERROR\0','quarantined'],['stream: OK','quarantined'],['stream: OK\0stream: Virus FOUND\0','quarantined'],
  ['stream: OK\0x','quarantined'],['stream: OK\n','quarantined'],['other: OK\0','quarantined'],['stream:  FOUND\0','quarantined'],
  ['stream: '+('x'.repeat(600))+'\0','quarantined'],
 ];
 for(const [wire,want] of cases){const fake=await fakeClamd(reply(wire));try{assert.equal(await createClamavScanner({port:fake.port,timeoutMs:500}).scan(Buffer.from('a'),'text/csv'),want,JSON.stringify(wire));}finally{await fake.close();}}
 const fake=await fakeClamd(socket=>{socket.write(Buffer.from('stream: OK\0'));setTimeout(()=>socket.end(Buffer.from('stream: other FOUND\0')),15);});
 try{assert.equal(await createClamavScanner({port:fake.port,timeoutMs:500}).scan(Buffer.from('a'),'text/csv'),'quarantined');}finally{await fake.close();}
});

test('scanner disconnects, timeout, size bounds and invalid configuration fail closed',async()=>{
 const hanging=await fakeClamd(()=>{});
 try{
  const scanner=createClamavScanner({port:hanging.port,timeoutMs:75});
  const before=Date.now();assert.equal(await scanner.scan(Buffer.from('a'),'image/png'),'quarantined');assert.ok(Date.now()-before<1000);
  assert.equal(await scanner.scan(Buffer.alloc(0),'image/png'),'quarantined');assert.equal(await scanner.scan(Buffer.alloc(MAX_DOCUMENT_BYTES+1),'image/png'),'quarantined');assert.equal(hanging.frames.length,1);
 }finally{await hanging.close();}
 const drop=await fakeClamd(socket=>socket.destroy());try{assert.equal(await createClamavScanner({port:drop.port,timeoutMs:500}).scan(Buffer.from('a'),'image/png'),'quarantined');}finally{await drop.close();}
 assert.equal(await createClamavScanner({port:drop.port,timeoutMs:300}).scan(Buffer.from('a'),'image/png'),'quarantined');
 for(const options of [{port:0},{port:65536},{port:5,timeoutMs:1},{port:5,timeoutMs:5000},{port:5,host:'example.com'}])assert.throws(()=>createClamavScanner(options as any));
});

test('in-flight scans are bounded and release capacity after timeout',async()=>{
 const fake=await fakeClamd(()=>{});try{
  const scanner=createClamavScanner({port:fake.port,timeoutMs:250});
  const pending=Array.from({length:4},()=>scanner.scan(Buffer.from('a'),'image/png'));
  assert.equal(await scanner.scan(Buffer.from('a'),'image/png'),'quarantined');assert.deepEqual(await Promise.all(pending),Array(4).fill('quarantined'));
  assert.equal(fake.frames.length,4);assert.equal(await scanner.scan(Buffer.from('b'),'image/png'),'quarantined');assert.equal(fake.frames.length,5);
 }finally{await fake.close();}
});

test('an apparent clean before the stream write callback fails closed',async()=>{
 class PendingSocket extends EventEmitter {writes=0;destroyed=false;write(){this.writes++;return true;}destroy(){this.destroyed=true;return this;}}
 const socket=new PendingSocket();const result=scanClamavSocket(socket as unknown as Socket,Buffer.from('bytes'),500);
 socket.emit('connect');assert.equal(socket.writes,4);socket.emit('data',Buffer.from('stream: OK\0'));socket.emit('end');
 assert.equal(await result,'quarantined');assert.equal(socket.destroyed,true);
});
