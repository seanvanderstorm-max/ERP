import {Pool} from 'pg';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {migrate} from '../src/db/migrate.js';
import {seedInspectionChecklist} from '../src/inspections/service.js';
export async function seedDevelopment(owner:Pool){
  const marker=await owner.query("SELECT current_database() AS name,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()");
  if(!((marker.rows[0]?.name==='roof_phase1a_test'&&marker.rows[0]?.marker==='roof_phase1a_synthetic')||(marker.rows[0]?.name==='roof_phase2a_test'&&marker.rows[0]?.marker==='roof_phase2a_synthetic')))throw Error('Only marked synthetic development database may be seeded');
  for(const prefix of ['1','2']){
    const id=(n:number)=>`${prefix}0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
    const context={subject:'development-seed',tenantId:id(1),entityId:id(2),branchIds:[id(3),id(4)],grants:[],requestId:'seed'};
    await withScope(owner,context,async c=>{
      await c.query("INSERT INTO roof_ops.tenant(id,slug,lifecycle_state) VALUES($1,$2,'active') ON CONFLICT DO NOTHING",[id(1),`synthetic-texas-${prefix}`]);
      await c.query('INSERT INTO roof_ops.legal_entity(tenant_id,id,code,name) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[id(1),id(2),'SYNTHETIC',`Synthetic Texas ${prefix}`]);
      await seedInspectionChecklist(c,id(1),id(2));
      for(const n of [3,4])await c.query('INSERT INTO roof_ops.branch(tenant_id,entity_id,id,code,name) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[id(1),id(2),id(n),`TEST-${n}`,`Synthetic Branch ${n}`]);
      await c.query("INSERT INTO roof_ops.lead_stage(tenant_id,entity_id,code,label,position) SELECT $1,$2,code,label,position FROM (VALUES('new','New',10),('contacted','Contacted',20),('qualified','Qualified',30),('won','Won',40),('lost','Lost',50)) AS s(code,label,position) ON CONFLICT DO NOTHING",[id(1),id(2)]);
    });
  }
  const otherEntity={subject:'development-seed',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000005',branchIds:['10000000-0000-4000-8000-000000000006'],grants:[],requestId:'seed-other-entity'};
  await withScope(owner,otherEntity,async c=>{
    await c.query('INSERT INTO roof_ops.legal_entity(tenant_id,id,code,name) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[otherEntity.tenantId,otherEntity.entityId,'SYNTHETIC-SECOND','Synthetic Second Entity']);
    await c.query('INSERT INTO roof_ops.branch(tenant_id,entity_id,id,code,name) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[otherEntity.tenantId,otherEntity.entityId,otherEntity.branchIds[0],'SECOND-ENTITY','Synthetic Second Entity Branch']);
    await seedInspectionChecklist(c,otherEntity.tenantId,otherEntity.entityId);
    await c.query("INSERT INTO roof_ops.lead_stage(tenant_id,entity_id,code,label,position) SELECT $1,$2,code,label,position FROM (VALUES('new','New',10),('contacted','Contacted',20),('qualified','Qualified',30),('won','Won',40),('lost','Lost',50)) AS s(code,label,position) ON CONFLICT DO NOTHING",[otherEntity.tenantId,otherEntity.entityId]);
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const cfg=databaseEnvironment();if(!cfg.testDatabase)throw Error('Synthetic development marker required');
  const owner=new Pool({connectionString:cfg.migrationUrl});
  try{await migrate(owner);await seedDevelopment(owner);console.log('Synthetic organization fixtures ready.');}finally{await owner.end();}
}

