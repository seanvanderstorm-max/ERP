/** Synthetic-only SQL boundary experiment. No production routes, schema or
 * live capture. Session GUCs are caller-set and DO NOT authenticate a tenant. */
import {randomBytes} from 'node:crypto';
import type {Pool} from 'pg';
import {databaseEnvironment} from '../../src/config.js';

async function guard(pool:Pool){
 const cfg=databaseEnvironment();
 if(!cfg.testDatabase||cfg.testName!=='roof_phase2a_test')throw Error('Synthetic database required');
 const r=await pool.query("SELECT current_database() AS name,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()");
 if(r.rows[0]?.name!==cfg.testName||r.rows[0]?.marker!==cfg.testMarker)throw Error('Synthetic database marker missing');
}

export async function createCaptureScratch(pool:Pool){
 await guard(pool);const schema='p7y_synthetic_'+randomBytes(8).toString('hex'),q=`"${schema}"`;
 await pool.query(`CREATE SCHEMA ${q}`);
 try{
  await guard(pool);
  await pool.query(`
   CREATE TABLE ${q}.scope(tenant_id uuid NOT NULL,entity_id uuid NOT NULL,entity_kind text NOT NULL,active boolean NOT NULL DEFAULT false,PRIMARY KEY(tenant_id,entity_id,entity_kind));
   CREATE TABLE ${q}.receipt(tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,kind text NOT NULL,key text NOT NULL,response jsonb NOT NULL,PRIMARY KEY(tenant_id,entity_id,subject,kind,key));
   CREATE TABLE ${q}.marker(tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,kind text NOT NULL,key text NOT NULL,mapping_count int NOT NULL,PRIMARY KEY(tenant_id,entity_id,subject,kind,key),FOREIGN KEY(tenant_id,entity_id,subject,kind,key) REFERENCES ${q}.receipt(tenant_id,entity_id,subject,kind,key));
   CREATE TABLE ${q}.entry(tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,kind text NOT NULL,key text NOT NULL,ordinal int NOT NULL,source_id text NOT NULL,source_digest text NOT NULL,destination_id uuid NOT NULL,PRIMARY KEY(tenant_id,entity_id,subject,kind,key,ordinal),FOREIGN KEY(tenant_id,entity_id,subject,kind,key) REFERENCES ${q}.marker(tenant_id,entity_id,subject,kind,key));
   REVOKE ALL ON SCHEMA ${q} FROM PUBLIC; GRANT USAGE ON SCHEMA ${q} TO roof_ops_runtime;
   REVOKE ALL ON ALL TABLES IN SCHEMA ${q} FROM PUBLIC,roof_ops_runtime;
   GRANT SELECT ON ALL TABLES IN SCHEMA ${q} TO roof_ops_runtime;
   DO $rls$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['scope','receipt','marker','entry'] LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY','${schema}',tab);
    EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY','${schema}',tab);
    EXECUTE format('CREATE POLICY scoped ON %I.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)','${schema}',tab);
   END LOOP; END $rls$;
   CREATE FUNCTION ${q}.capture(p_kind text,p_key text,p_response jsonb) RETURNS text
   LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
   DECLARE t uuid; e uuid; v_entity_kind text; subj constant text := '__roofus_bulk_import_v1__';
    n numeric; m jsonb; src text; dest_text text; dest uuid; seen_src bytea[] := ARRAY[]::bytea[]; seen_dest uuid[] := ARRAY[]::uuid[];
    stored jsonb; i integer:=0; len integer; whitespace text; rec record; total integer;
   BEGIN
    t:=nullif(current_setting('app.tenant_id',true),'')::uuid; e:=nullif(current_setting('app.entity_id',true),'')::uuid;
    IF t IS NULL OR e IS NULL OR p_kind IS NULL OR p_key IS NULL OR p_key='' OR length(p_key)>512 OR p_response IS NULL OR jsonb_typeof(p_response)<>'object' OR octet_length(p_response::text)>524288 THEN RAISE EXCEPTION 'invalid capture'; END IF;
    v_entity_kind:=CASE WHEN p_kind='bulk-import-v1:customers' THEN 'customers'
      WHEN p_kind IN ('bulk-import-v1:properties','bulk-reviewed-properties-v1','bulk-planned-properties-chunk-v1') THEN 'properties'
      WHEN p_kind IN ('bulk-import-v1:jobs','bulk-reviewed-jobs-v1','bulk-planned-jobs-chunk-v1') THEN 'jobs' ELSE NULL END;
    IF v_entity_kind IS NULL THEN RAISE EXCEPTION 'invalid capture'; END IF;
    IF jsonb_typeof(p_response->'accepted') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'invalid capture'; END IF;
    n:=(p_response->>'accepted')::numeric; IF n<1 OR n>100 OR trunc(n)<>n THEN RAISE EXCEPTION 'invalid capture'; END IF;
    IF NOT (p_response ? 'mappings') THEN
      IF p_kind<>'bulk-import-v1:'||v_entity_kind THEN RAISE EXCEPTION 'invalid capture'; END IF;
    ELSE
      IF jsonb_typeof(p_response->'mappings') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid capture'; END IF;
      IF jsonb_array_length(p_response->'mappings')<>n THEN RAISE EXCEPTION 'invalid capture'; END IF;
      whitespace:=chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279);
      FOR m IN SELECT value FROM jsonb_array_elements(p_response->'mappings') LOOP
       IF jsonb_typeof(m) IS DISTINCT FROM 'object' OR jsonb_typeof(m->'sourceId') IS DISTINCT FROM 'string' OR jsonb_typeof(m->'destinationId') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'invalid capture'; END IF;
       src:=m->>'sourceId'; dest_text:=m->>'destinationId';
       -- Every well-formed ID of at most 512 UTF-16 units is at most 512
       -- Unicode code points and 1536 UTF-8 bytes. Reject larger values
       -- before the per-character expansion; still check UTF-16 below.
       IF octet_length(src)>1536 OR length(src)>512 THEN RAISE EXCEPTION 'synthetic source too large'; END IF;
       SELECT coalesce(sum(CASE WHEN octet_length(ch)=4 THEN 2 ELSE 1 END),0)::int INTO len FROM regexp_split_to_table(src,'') AS ch;
       IF translate(src,whitespace,'')='' OR len>512 OR dest_text !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN RAISE EXCEPTION 'invalid capture'; END IF;
       dest:=dest_text::uuid;
       IF convert_to(src,'UTF8')=ANY(seen_src) OR dest=ANY(seen_dest) THEN RAISE EXCEPTION 'invalid capture'; END IF;
       seen_src:=array_append(seen_src,convert_to(src,'UTF8')); seen_dest:=array_append(seen_dest,dest);
      END LOOP;
    END IF;
    PERFORM 1 FROM ${q}.scope WHERE tenant_id=t AND entity_id=e AND scope.entity_kind=v_entity_kind AND active FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'capture inactive'; END IF;
    SELECT response INTO stored FROM ${q}.receipt WHERE tenant_id=t AND entity_id=e AND subject=subj AND kind=p_kind AND key=p_key;
    IF FOUND THEN
     IF stored<>p_response THEN RAISE EXCEPTION 'receipt conflict'; END IF;
     SELECT mapping_count INTO total FROM ${q}.marker WHERE tenant_id=t AND entity_id=e AND subject=subj AND kind=p_kind AND key=p_key;
     IF total IS DISTINCT FROM coalesce(array_length(seen_src,1),0) THEN RAISE EXCEPTION 'projection incomplete'; END IF;
     FOR rec IN SELECT ordinal,source_id,source_digest,destination_id FROM ${q}.entry WHERE tenant_id=t AND entity_id=e AND subject=subj AND kind=p_kind AND key=p_key ORDER BY ordinal LOOP
      IF rec.ordinal<>i OR convert_to(rec.source_id,'UTF8') IS DISTINCT FROM seen_src[i+1] OR rec.source_digest IS DISTINCT FROM encode(sha256(seen_src[i+1]),'hex') OR rec.destination_id IS DISTINCT FROM seen_dest[i+1] THEN RAISE EXCEPTION 'projection incomplete'; END IF; i:=i+1;
     END LOOP;
     IF i<>coalesce(array_length(seen_src,1),0) THEN RAISE EXCEPTION 'projection incomplete'; END IF;
     RETURN 'replayed';
    END IF;
    INSERT INTO ${q}.receipt VALUES(t,e,subj,p_kind,p_key,p_response);
    INSERT INTO ${q}.marker VALUES(t,e,subj,p_kind,p_key,coalesce(array_length(seen_src,1),0));
    IF p_response ? 'mappings' THEN
     FOR m IN SELECT value FROM jsonb_array_elements(p_response->'mappings') LOOP
      src:=m->>'sourceId'; INSERT INTO ${q}.entry VALUES(t,e,subj,p_kind,p_key,i,src,encode(sha256(convert_to(src,'UTF8')),'hex'),(m->>'destinationId')::uuid); i:=i+1;
     END LOOP;
    END IF;
    RETURN 'captured';
   END $fn$;
   REVOKE ALL ON FUNCTION ${q}.capture(text,text,jsonb) FROM PUBLIC;
   GRANT EXECUTE ON FUNCTION ${q}.capture(text,text,jsonb) TO roof_ops_runtime;
  `);
 }catch(e){await guard(pool);await pool.query(`DROP SCHEMA ${q} CASCADE`);throw e;}
 return {schema,q,dispose:async()=>{await guard(pool);await pool.query(`DROP SCHEMA ${q} CASCADE`);}};
}
