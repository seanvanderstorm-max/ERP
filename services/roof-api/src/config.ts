export function runtimeEnvironment(){
  const databaseUrl = process.env.DATABASE_URL;
  if(!databaseUrl)throw Error('DATABASE_URL is required');
  const runtime=new URL(databaseUrl);
  if(!['postgres:','postgresql:'].includes(runtime.protocol))throw Error('PostgreSQL URL required');
  return {databaseUrl};
}

// A scanner is enabled only with an explicit freshness policy and a declared
// UTC daemon clock. This declaration does not verify the daemon timezone or host clock.
export function documentScannerEnvironment(env:NodeJS.ProcessEnv=process.env):{port:number;maxSignatureAgeHours:number}|undefined{
 const mode=env.ROOF_DOCUMENT_SCANNER,port=env.ROOF_CLAMAV_PORT,age=env.ROOF_CLAMAV_MAX_SIGNATURE_AGE_HOURS,tz=env.ROOF_CLAMAV_DAEMON_TIMEZONE;
 if(env.ROOF_CLAMAV_HOST!==undefined)throw Error('ROOF_CLAMAV_HOST is unsupported; the scanner connects only to 127.0.0.1');
 if(mode===undefined){if(port!==undefined||age!==undefined||tz!==undefined)throw Error('ClamAV configuration requires explicit scanner enablement');return undefined;}
 if(mode!=='clamav')throw Error('ROOF_DOCUMENT_SCANNER must be clamav when set');
 if(typeof port!=='string'||!/^([1-9][0-9]{0,4})$/.test(port)||Number(port)>65535)throw Error('ROOF_CLAMAV_PORT must be a canonical port in 1–65535');
 if(typeof age!=='string'||!/^([1-9][0-9]{0,2})$/.test(age)||Number(age)>48)throw Error('ROOF_CLAMAV_MAX_SIGNATURE_AGE_HOURS must be a canonical integer in 1–48');
 if(tz!=='UTC')throw Error('ROOF_CLAMAV_DAEMON_TIMEZONE must explicitly be UTC');
 return {port:Number(port),maxSignatureAgeHours:Number(age)};
}
export function databaseEnvironment() {
  const {databaseUrl}=runtimeEnvironment();
  const migrationUrl = process.env.MIGRATION_DATABASE_URL;
  if (!migrationUrl) throw new Error('MIGRATION_DATABASE_URL is required for owner operations');
  const runtime = new URL(databaseUrl), owner = new URL(migrationUrl);
  if (!['postgres:', 'postgresql:'].includes(runtime.protocol) || !['postgres:', 'postgresql:'].includes(owner.protocol)) throw new Error('PostgreSQL URLs required');
  if (runtime.hostname !== owner.hostname || runtime.port !== owner.port || runtime.pathname !== owner.pathname) throw new Error('Runtime and migration must target the same database');
  if (runtime.username === owner.username) throw new Error('Separate runtime and migration roles required');
  const testName=runtime.pathname.slice(1);
  const testMarker=({'roof_phase1a_test':'roof_phase1a_synthetic','roof_phase2a_test':'roof_phase2a_synthetic'} as Record<string,string>)[testName];
  const testDatabase=!!testMarker&&process.env.ROOF_TEST_DATABASE===testMarker;
  return {databaseUrl,migrationUrl,testDatabase,testName,testMarker,restoreName:testName==='roof_phase2a_test'?'roof_phase2a_restore':'roof_phase1a_restore',restoreMarker:testName==='roof_phase2a_test'?'roof_phase2a_synthetic_restore':'roof_phase1a_synthetic_restore'};
}
