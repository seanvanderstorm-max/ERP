import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {documentScannerEnvironment} from '../src/config.js';
import {startServer} from '../src/server.js';

test('scanner requires explicit UTC and a canonical bounded age policy and port',()=>{
 const base={ROOF_DOCUMENT_SCANNER:'clamav',ROOF_CLAMAV_PORT:'3310',ROOF_CLAMAV_MAX_SIGNATURE_AGE_HOURS:'24',ROOF_CLAMAV_DAEMON_TIMEZONE:'UTC'};
 assert.equal(documentScannerEnvironment({}),undefined);assert.deepEqual(documentScannerEnvironment(base),{port:3310,maxSignatureAgeHours:24});
 for(const field of ['ROOF_DOCUMENT_SCANNER','ROOF_CLAMAV_PORT','ROOF_CLAMAV_MAX_SIGNATURE_AGE_HOURS','ROOF_CLAMAV_DAEMON_TIMEZONE'] as const){const copy={...base};delete (copy as any)[field];assert.throws(()=>documentScannerEnvironment(copy),field);}
 for(const port of ['','0','-1','01',' 3310','3310 ','65536','3e3','1.5','NaN'])assert.throws(()=>documentScannerEnvironment({...base,ROOF_CLAMAV_PORT:port}),port);
 for(const age of ['','0','-1','01',' 24','24 ','49','168','1.5','NaN'])assert.throws(()=>documentScannerEnvironment({...base,ROOF_CLAMAV_MAX_SIGNATURE_AGE_HOURS:age}),age);
 for(const tz of ['','GMT','utc','America/Chicago'])assert.throws(()=>documentScannerEnvironment({...base,ROOF_CLAMAV_DAEMON_TIMEZONE:tz}),tz);
 for(const bad of [{ROOF_CLAMAV_PORT:'3310'},{ROOF_CLAMAV_MAX_SIGNATURE_AGE_HOURS:'24'},{ROOF_CLAMAV_DAEMON_TIMEZONE:'UTC'},{...base,ROOF_CLAMAV_HOST:'127.0.0.1'},{...base,ROOF_DOCUMENT_SCANNER:'disabled'}])assert.throws(()=>documentScannerEnvironment(bad));
 assert.deepEqual(documentScannerEnvironment({...base,ROOF_CLAMAV_PORT:'65535',ROOF_CLAMAV_MAX_SIGNATURE_AGE_HOURS:'48'}),{port:65535,maxSignatureAgeHours:48});
});

async function availablePort():Promise<number>{
  const server=createServer();
  await new Promise<void>((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const address=server.address();if(!address||typeof address==='string')throw Error('No loopback port');
  const port=address.port;await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));return port;
}
test('standalone startup wires only explicit adapter and rejects bad config before opening a database',async()=>{
  const keys=['DATABASE_URL','ROOF_WEB_ROOT','ROOF_API_PORT','ROOF_DOCUMENT_SCANNER','ROOF_CLAMAV_PORT','ROOF_CLAMAV_HOST','ROOF_CLAMAV_MAX_SIGNATURE_AGE_HOURS','ROOF_CLAMAV_DAEMON_TIMEZONE'] as const;
  const original=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  const authenticate=async()=>{throw Error('No private requests expected');};
  try{
    delete process.env.DATABASE_URL;delete process.env.ROOF_WEB_ROOT;delete process.env.ROOF_CLAMAV_HOST;
    process.env.ROOF_DOCUMENT_SCANNER='clamav';delete process.env.ROOF_CLAMAV_PORT;
    await assert.rejects(startServer(authenticate),/ROOF_CLAMAV_PORT/);
    process.env.DATABASE_URL='postgresql://runtime:test@127.0.0.1:9/unused';
    for(const enabled of [false,true]){
      process.env.ROOF_API_PORT=String(await availablePort());
      if(enabled){process.env.ROOF_DOCUMENT_SCANNER='clamav';process.env.ROOF_CLAMAV_PORT='3310';process.env.ROOF_CLAMAV_MAX_SIGNATURE_AGE_HOURS='24';process.env.ROOF_CLAMAV_DAEMON_TIMEZONE='UTC';}
      else {delete process.env.ROOF_DOCUMENT_SCANNER;delete process.env.ROOF_CLAMAV_PORT;delete process.env.ROOF_CLAMAV_MAX_SIGNATURE_AGE_HOURS;delete process.env.ROOF_CLAMAV_DAEMON_TIMEZONE;}
      const app=await startServer(authenticate);
      try{
        const response=await app.inject({method:'GET',url:'/health'});
        assert.equal(response.statusCode,200);
        assert.equal(response.json().scannerConfigured,enabled);
        assert.equal(response.json().realDataReady,false);
      }finally{await app.close();}
    }
  }finally{for(const key of keys){const value=original[key];if(value===undefined)delete process.env[key];else process.env[key]=value;}}
});
