import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runtimeEnvironment,databaseEnvironment} from '../src/config.js';
import {setupDatabase} from './helpers/database.js';
test('runtime configuration needs no migration-owner credentials',()=>{
  const old=process.env.MIGRATION_DATABASE_URL;
  try{
    delete process.env.MIGRATION_DATABASE_URL;
    const cfg=runtimeEnvironment();
    assert.equal(cfg.databaseUrl,process.env.DATABASE_URL);
    assert.equal(Object.hasOwn(cfg,'migrationUrl'),false);
  }finally{if(old===undefined)delete process.env.MIGRATION_DATABASE_URL;else process.env.MIGRATION_DATABASE_URL=old;}
});

test('fixture setup refuses the preserved preview even with a valid synthetic marker',async()=>{
 const old={DATABASE_URL:process.env.DATABASE_URL,MIGRATION_DATABASE_URL:process.env.MIGRATION_DATABASE_URL,ROOF_TEST_DATABASE:process.env.ROOF_TEST_DATABASE};
 try{
  process.env.DATABASE_URL='postgresql://runtime@127.0.0.1:55439/roof_phase1a_test';process.env.MIGRATION_DATABASE_URL='postgresql://owner@127.0.0.1:55439/roof_phase1a_test';process.env.ROOF_TEST_DATABASE='roof_phase1a_synthetic';
  await assert.rejects(setupDatabase(),/preview fixture resets are forbidden/);
 }finally{for(const [key,value] of Object.entries(old))if(value===undefined)delete process.env[key];else process.env[key]=value;}
});
test('isolated CRM test database requires its exact name and marker',()=>{
  const old={DATABASE_URL:process.env.DATABASE_URL,MIGRATION_DATABASE_URL:process.env.MIGRATION_DATABASE_URL,ROOF_TEST_DATABASE:process.env.ROOF_TEST_DATABASE};
  try{
    process.env.DATABASE_URL='postgresql://runtime@127.0.0.1:55439/roof_phase2a_test';process.env.MIGRATION_DATABASE_URL='postgresql://owner@127.0.0.1:55439/roof_phase2a_test';process.env.ROOF_TEST_DATABASE='roof_phase2a_synthetic';
    assert.equal(databaseEnvironment().testDatabase,true);process.env.ROOF_TEST_DATABASE='roof_phase1a_synthetic';assert.equal(databaseEnvironment().testDatabase,false);
  }finally{for(const [key,value] of Object.entries(old))if(value===undefined)delete process.env[key];else process.env[key]=value;}
});
