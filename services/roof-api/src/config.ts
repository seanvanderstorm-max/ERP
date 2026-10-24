export function runtimeEnvironment(){
  const databaseUrl = process.env.DATABASE_URL;
  if(!databaseUrl)throw Error('DATABASE_URL is required');
  const runtime=new URL(databaseUrl);
  if(!['postgres:','postgresql:'].includes(runtime.protocol))throw Error('PostgreSQL URL required');
  return {databaseUrl};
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
