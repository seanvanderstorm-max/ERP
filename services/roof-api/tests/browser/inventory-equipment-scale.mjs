import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function seedEquipmentScale(f,count=2002){
  if(!Number.isInteger(count)||count<2001||count>2400)throw Error('Select a bounded equipment scale fixture.');
  const load=name=>import(pathToFileURL(resolve('dist',name)).href);
  const {withScope}=await load('src/db/scope.js'),{proposalHash}=await load('src/proposals/presentation.js');
  const {productionFixture}=await load('tests/helpers/production-fixture.js');
  const {branchAId}=await load('tests/helpers/principals.js');
  const equipmentPath='/v1/branches/'+branchAId+'/equipment',operationsPath='/v1/branches/'+branchAId+'/inventory-operations';
  const safe=(await f.db.owner.query("SELECT current_database() AS name,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0];
  if(safe.name!=='roof_phase2a_test'||safe.marker!=='roof_phase2a_synthetic')throw Error('Synthetic equipment scale fixture database required.');
  const planSource=await productionFixture(f.db),created=await planSource.createPlan();await planSource.approvePlan(created.result.record.id);
  const plans=(await f.get(equipmentPath+'/plans')).json(),plan=plans.items.find(p=>p.id===created.result.record.id);
  if(!plan)throw Error('Synthetic bookable production plan missing.');
  const tag='SCALE-YARD-TARGET',serial='SCALE-%_TARGET-7',targetData={tag,serial,name:'Crane on West Yard',ownership:'owned',ownerReference:'Purchased on file',custodianId:f.reviewer.subject,location:'Scale Fort Worth south',at:'2026-01-02T08:00:00-06:00'};
  const target=await f.save('register_equipment',targetData);
  const idAt=n=>'00000000-0000-4000-8001-'+n.toString(16).padStart(12,'0');
  if(target.recordId<=idAt(count))throw Error('Expected normal registration after the reserved filler key range.');
  const makeRow=n=>{
    const id=idAt(n),suffix=String(n).padStart(4,'0'),tag='SCALE-YARD-'+suffix,serial='SCALE-SERIAL-'+suffix;
    const command={action:'register_equipment',data:{...targetData,tag,serial,name:'Scale crane '+suffix}},data={...target.data,tag,serial,name:command.data.name};
    const result={...target.result,identity:proposalHash(serial),asset:{...target.result.asset,tag,tagKey:tag,serial,name:data.name},summary:tag+' · '+serial+' · '+targetData.location};
    const {sha256,...base}=target,event={...base,id,recordId:id,data,result};
    return {id,event,command,eventHash:proposalHash(event),requestHash:proposalHash({branchId:branchAId,...command})};
  };
  await withScope(f.db.owner,f.admin,async c=>{
    for(let first=1;first<=count;first+=200){
      const rows=Array.from({length:Math.min(200,count-first+1)},(_,i)=>makeRow(first+i));
      await c.query(`INSERT INTO roof_ops.inventory_operation_event(tenant_id,entity_id,branch_id,record_id,id,revision,actor,operation,status,event,event_sha256,request_key,command,request_sha256)
        SELECT $1,$2,$3,(r->>'id')::uuid,(r->>'id')::uuid,1,$4,'register_equipment','registered',r->'event',r->>'eventHash',r->>'id',r->'command',r->>'requestHash' FROM jsonb_array_elements($5::jsonb) r`,
        [f.admin.tenantId,f.admin.entityId,branchAId,f.admin.subject,JSON.stringify(rows)]);
    }
  });
  return {target,tag,serial,targetData,branchId:branchAId,equipmentPath,operationsPath,idAt,count,plan,planPin:{id:plan.id,revision:plan.revision,sha256:plan.sha256}};
}
