import {vendorStatementFixture} from './vendor-statement-fixture.js';
export async function settlementStartup(db:Parameters<typeof vendorStatementFixture>[0]){
 const flags=['ROOF_SHADOW_POSTING','ROOF_DISBURSEMENT_SHADOW_POSTING'],before=flags.map(k=>process.env[k]);
 if(process.env.ROOF_TEST_DATABASE!=='true'&&!process.env.DATABASE_URL?.includes('roof_phase2a_test'))throw Error('A marked test database is required.');
 try{for(const k of flags)process.env[k]='synthetic_only';const f=await vendorStatementFixture(db);const credit=await f.postVendorCredit();await f.postCreditApplication(credit,'300');return {...f,credit};}
 finally{flags.forEach((k,i)=>{if(before[i]===undefined)delete process.env[k];else process.env[k]=before[i];});}
}