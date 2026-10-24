import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve('../..'),dist=path.join(root,'dist'),origin='http://127.0.0.1:8787';
async function walk(dir){const result=[];for(const entry of await fs.readdir(dir,{withFileTypes:true})){const p=path.join(dir,entry.name);if(entry.isDirectory())result.push(...await walk(p));else result.push(p);}return result;}
const adapterKey=JSON.parse(await fs.readFile('.local/delivery-adapter-key.json','utf8')).key;
const secrets=[process.env.DATABASE_URL,process.env.MIGRATION_DATABASE_URL,adapterKey,'Browser roof geometry','Main sloped plane','Browser roof quantities','Takeoff-bound estimate','Explicit takeoff association','Synthetic takeoff customer','test-user-a','RoofUs synthetic accuracy fixture','offline-fixture-replay','Explicitly select labelled synthetic candidate source'].filter(Boolean);let count=0;
for(const file of await walk(dist)){assert.ok(!file.endsWith('.map')&&!file.endsWith('.env'));assert.ok(!file.includes(path.join('docs','rollout')));const bytes=await fs.readFile(file);for(const value of secrets)assert.ok(!bytes.includes(Buffer.from(value)),'Private data found in public build');count++;}
for(const suffix of ['/.env','/services/roof-api/.local/development.env','/docs/rollout/rollout-status.json','/src/takeoffs/service.ts','/src/extraction/service.ts','/tests/fixtures/extraction/corpus.json'])assert.equal((await fetch(origin+suffix)).status,404);
await fs.writeFile('../../docs/rollout/phase3f-public-build-scan.json',JSON.stringify({verifiedAt:new Date().toISOString(),filesScanned:count,sourceMaps:false,privateEnvironmentPublished:false,privateAdapterKeyPublished:false,privateFixturesPublished:false,nestedRolloutDocumentsPublished:false,restrictedPathsDenied:true},null,2)+'\n');console.log('Public build scanned: '+count+' files; private data and internal documents excluded.');
