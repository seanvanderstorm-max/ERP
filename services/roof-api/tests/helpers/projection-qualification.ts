/** Synthetic PostgreSQL qualification model only. It is not wired to the live
 * application, and helper-only capture is not a production insert barrier. */
import {randomBytes,createHash} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {databaseEnvironment} from '../../src/config.js';
import {parseReceiptMappings,receiptSourceDigest,MAX_RECEIPT_BYTES} from '../../src/bulk-import/receipt-projection.js';
import type {RecordKind} from '../../src/domain/records.js';

type Scope={tenant:string;entity:string;kind:RecordKind};
type Receipt={kind:string;key:string;response:unknown};
type Row={kind:string;key:string;response:unknown};
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value),'utf8').digest('hex');
const boundedText=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=512&&!v.includes('\0')&&(v as string&{isWellFormed():boolean}).isWellFormed();
const scopeArgs=(s:Scope)=>{if(!s||!boundedText(s.tenant)||!boundedText(s.entity)||!['customers','properties','jobs'].includes(s.kind))throw Error('Invalid synthetic scope');return [s.tenant,s.entity,s.kind];};
const checkReceipt=(r:Receipt)=>{if(!r||!boundedText(r.kind)||!boundedText(r.key))throw Error('Invalid synthetic receipt identity');};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
async function guard(client:Pool|PoolClient){
 const cfg=databaseEnvironment();
 if(!cfg.testDatabase||cfg.testName!=='roof_phase2a_test')throw Error('Explicit synthetic database required');
 const r=await client.query("SELECT current_database() AS name, shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()");
 if(r.rows[0]?.name!==cfg.testName||r.rows[0]?.marker!==cfg.testMarker)throw Error('Synthetic database marker missing');
}

export class ProjectionQualification {
 private constructor(private pool:Pool,readonly schema:string){}
 private get db(){return '"'+this.schema+'"';}
 static async create(pool:Pool){
  await guard(pool);const schema='p7w_synthetic_'+randomBytes(8).toString('hex'),q='"'+schema+'"';
  await pool.query(`CREATE SCHEMA ${q}`);
  try{
   await guard(pool);
   await pool.query(`CREATE TABLE ${q}.scope(tenant text NOT NULL,entity text NOT NULL,kind text NOT NULL,capture boolean NOT NULL DEFAULT false,cursor_kind text,cursor_key text,revision bigint NOT NULL DEFAULT 0,PRIMARY KEY(tenant,entity,kind));
    CREATE TABLE ${q}.receipt(tenant text NOT NULL,entity text NOT NULL,entity_kind text NOT NULL,kind text NOT NULL,key text NOT NULL,response jsonb NOT NULL,PRIMARY KEY(tenant,entity,entity_kind,kind,key),FOREIGN KEY(tenant,entity,entity_kind) REFERENCES ${q}.scope(tenant,entity,kind));
    CREATE TABLE ${q}.marker(tenant text NOT NULL,entity text NOT NULL,entity_kind text NOT NULL,kind text NOT NULL,key text NOT NULL,response_hash text NOT NULL,mapping_count int NOT NULL,PRIMARY KEY(tenant,entity,entity_kind,kind,key),FOREIGN KEY(tenant,entity,entity_kind,kind,key) REFERENCES ${q}.receipt(tenant,entity,entity_kind,kind,key));
    CREATE TABLE ${q}.entry(tenant text NOT NULL,entity text NOT NULL,entity_kind text NOT NULL,kind text NOT NULL,key text NOT NULL,ordinal int NOT NULL,source_id text NOT NULL,source_digest text NOT NULL,destination_id uuid NOT NULL,PRIMARY KEY(tenant,entity,entity_kind,kind,key,ordinal),FOREIGN KEY(tenant,entity,entity_kind,kind,key) REFERENCES ${q}.marker(tenant,entity,entity_kind,kind,key));`);
  }catch(e){await guard(pool);await pool.query(`DROP SCHEMA ${q} CASCADE`);throw e;}
  return new ProjectionQualification(pool,schema);
 }
 static async reopen(pool:Pool,schema:string){await guard(pool);if(!/^p7w_synthetic_[0-9a-f]{16}$/.test(schema))throw Error('Invalid synthetic schema');return new ProjectionQualification(pool,schema);}
 async destroy(){await guard(this.pool);await this.pool.query(`DROP SCHEMA ${this.db} CASCADE`);}
 private async tx<T>(fn:(c:PoolClient)=>Promise<T>,repeatable=false):Promise<T>{const c=await this.pool.connect();try{await c.query(repeatable?'BEGIN ISOLATION LEVEL REPEATABLE READ':'BEGIN');const r=await fn(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
 async addScope(s:Scope){await this.pool.query(`INSERT INTO ${this.db}.scope(tenant,entity,kind) VALUES($1,$2,$3)`,scopeArgs(s));}
 private async lock(c:PoolClient,s:Scope){const r=await c.query(`SELECT * FROM ${this.db}.scope WHERE tenant=$1 AND entity=$2 AND kind=$3 FOR UPDATE`,scopeArgs(s));if(r.rowCount!==1)throw Error('Scope unavailable');return r.rows[0];}
 async activate(s:Scope){return this.tx(async c=>{await this.lock(c,s);await c.query(`UPDATE ${this.db}.scope SET capture=true,revision=revision+1 WHERE tenant=$1 AND entity=$2 AND kind=$3`,scopeArgs(s));});}
 /** Seed an explicitly synthetic pre-activation historical receipt. */
 async seed(s:Scope,r:Receipt){checkReceipt(r);return this.tx(async c=>{const row=await this.lock(c,s);if(row.capture)throw Error('Synthetic history cannot be seeded after capture');await c.query(`INSERT INTO ${this.db}.receipt VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[...scopeArgs(s),r.kind,r.key,JSON.stringify(r.response)]);});}
 private async project(c:PoolClient,s:Scope,r:Row,injectFailure=false){
  const size=await c.query('SELECT octet_length($1::jsonb::text)::int AS n',[JSON.stringify(r.response)]);
  if(size.rows[0].n>MAX_RECEIPT_BYTES)throw Error('Synthetic receipt too large');
  const maps=parseReceiptMappings(s.kind,r.kind,r.response).map((m,ordinal)=>({ordinal,sourceId:m.sourceId,sourceDigest:receiptSourceDigest(m.sourceId),destinationId:m.destinationId.toLowerCase()}));
  const args=[...scopeArgs(s),r.kind,r.key],old=await c.query(`SELECT response_hash,mapping_count FROM ${this.db}.marker WHERE tenant=$1 AND entity=$2 AND entity_kind=$3 AND kind=$4 AND key=$5`,args);
  if(old.rowCount){const entries=await c.query(`SELECT ordinal,source_id AS "sourceId",source_digest AS "sourceDigest",destination_id::text AS "destinationId" FROM ${this.db}.entry WHERE tenant=$1 AND entity=$2 AND entity_kind=$3 AND kind=$4 AND key=$5 ORDER BY ordinal`,args);if(old.rows[0].response_hash!==hash(r.response)||old.rows[0].mapping_count!==maps.length||!equal(entries.rows,maps))throw Error('Projection conflict');return;}
  await c.query(`INSERT INTO ${this.db}.marker VALUES($1,$2,$3,$4,$5,$6,$7)`,[...args,hash(r.response),maps.length]);
  for(const m of maps){await c.query(`INSERT INTO ${this.db}.entry VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::uuid)`,[...args,m.ordinal,m.sourceId,m.sourceDigest,m.destinationId]);if(injectFailure)throw Error('Injected transaction failure');}
 }
 /** Serialize with the same scope lock as backfill and activation. */
 async capture(s:Scope,r:Receipt,injectFailure=false){checkReceipt(r);return this.tx(async c=>{
  const state=await this.lock(c,s);if(!state.capture)throw Error('Capture not active');
  const args=[...scopeArgs(s),r.kind,r.key];const existing=await c.query(`SELECT kind,key,response FROM ${this.db}.receipt WHERE tenant=$1 AND entity=$2 AND entity_kind=$3 AND kind=$4 AND key=$5`,args);
  if(existing.rowCount){const same=await c.query('SELECT $1::jsonb=$2::jsonb AS same',[JSON.stringify(existing.rows[0].response),JSON.stringify(r.response)]);if(!same.rows[0].same)throw Error('Receipt replay conflict');const marker=await c.query(`SELECT 1 FROM ${this.db}.marker WHERE tenant=$1 AND entity=$2 AND entity_kind=$3 AND kind=$4 AND key=$5`,args);if(!marker.rowCount)throw Error('Projection incomplete');await this.project(c,s,existing.rows[0]);return 'replayed';}
  await c.query(`INSERT INTO ${this.db}.receipt VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[...args,JSON.stringify(r.response)]);
  if(injectFailure)throw Error('Injected transaction failure');
  const inserted=await c.query(`SELECT kind,key,response FROM ${this.db}.receipt WHERE tenant=$1 AND entity=$2 AND entity_kind=$3 AND kind=$4 AND key=$5`,args);await this.project(c,s,inserted.rows[0]);
  await c.query(`UPDATE ${this.db}.scope SET revision=revision+1 WHERE tenant=$1 AND entity=$2 AND kind=$3`,scopeArgs(s));return 'captured';
 });}
 async backfill(s:Scope,limit:number,injectFailure=false){if(!Number.isInteger(limit)||limit<1||limit>20)throw Error('Invalid batch');return this.tx(async c=>{
  const state=await this.lock(c,s);if(!state.capture)throw Error('Capture not active');
  const rows=await c.query(`SELECT kind,key,response FROM ${this.db}.receipt WHERE tenant=$1 AND entity=$2 AND entity_kind=$3 AND ($4::text IS NULL OR (kind,key)>($4,$5)) ORDER BY kind,key LIMIT $6`,[...scopeArgs(s),state.cursor_kind,state.cursor_key,limit]);
  for(const r of rows.rows)await this.project(c,s,r,injectFailure);
  if(rows.rowCount){const last=rows.rows.at(-1);await c.query(`UPDATE ${this.db}.scope SET cursor_kind=$4,cursor_key=$5,revision=revision+1 WHERE tenant=$1 AND entity=$2 AND kind=$3`,[...scopeArgs(s),last.kind,last.key]);}
  return rows.rowCount??0;
 });}
 /** Audit the entire model under the scope barrier, including earlier keys. */
 async audit(s:Scope){return this.tx(async c=>{
  const state=await this.lock(c,s);if(!state.capture)throw Error('Capture not active');
  const receipts=await c.query(`SELECT kind,key,response,octet_length(response::text)::int AS bytes FROM ${this.db}.receipt WHERE tenant=$1 AND entity=$2 AND entity_kind=$3 ORDER BY kind,key`,scopeArgs(s));
  const markers=await c.query(`SELECT kind,key,response_hash,mapping_count FROM ${this.db}.marker WHERE tenant=$1 AND entity=$2 AND entity_kind=$3 ORDER BY kind,key`,scopeArgs(s));
  if(receipts.rowCount!==markers.rowCount)throw Error('Projection incomplete');
  for(let i=0;i<receipts.rows.length;i++){
   const r=receipts.rows[i],m=markers.rows[i];if(r.bytes>MAX_RECEIPT_BYTES||r.kind!==m.kind||r.key!==m.key||m.response_hash!==hash(r.response))throw Error('Projection incomplete');
   const maps=parseReceiptMappings(s.kind,r.kind,r.response).map((x,ordinal)=>({ordinal,sourceId:x.sourceId,sourceDigest:receiptSourceDigest(x.sourceId),destinationId:x.destinationId.toLowerCase()}));
   const actual=await c.query(`SELECT ordinal,source_id AS "sourceId",source_digest AS "sourceDigest",destination_id::text AS "destinationId" FROM ${this.db}.entry WHERE tenant=$1 AND entity=$2 AND entity_kind=$3 AND kind=$4 AND key=$5 ORDER BY ordinal`,[...scopeArgs(s),r.kind,r.key]);
   if(m.mapping_count!==maps.length||!equal(actual.rows,maps))throw Error('Projection incomplete');
  }
  return {receipts:receipts.rowCount,revision:String(state.revision)};
 },true);}
}
