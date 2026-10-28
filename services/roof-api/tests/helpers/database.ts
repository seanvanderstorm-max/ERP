import { Pool } from 'pg';
import { databaseEnvironment } from '../../src/config.js';
import { migrate } from '../../src/db/migrate.js';
import { withScope } from '../../src/db/scope.js';
import { seedDevelopment } from '../../scripts/seed-development.js';
import { tenantAWriter,tenantBWriter,tenantAOtherEntity } from './principals.js';
import type { RequestContext } from '../../src/auth/context.js';
export async function setupDatabase() {
  const cfg=databaseEnvironment();
  if(!cfg.testDatabase||cfg.testName!=='roof_phase2a_test')throw new Error('Explicit isolated roof_phase2a_test configuration required; preview fixture resets are forbidden');
  const owner=new Pool({connectionString:cfg.migrationUrl});
  const pool=new Pool({connectionString:cfg.databaseUrl,max:1});
  try {
    const marker=await owner.query("SELECT current_database() AS name, shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()");
    if(marker.rows[0]?.name!==cfg.testName||marker.rows[0]?.marker!==cfg.testMarker)throw new Error('Database synthetic marker missing; refusing fixture reset');
    await migrate(owner); await seedDevelopment(owner);
    for(const ctx of [tenantAWriter,tenantBWriter,tenantAOtherEntity])await withScope(owner,ctx,async c=>{
      // Dedicated fixture reset only: remove alternative links before deleting their retained parents.
      await c.query('UPDATE roof_ops.estimate SET parent_estimate_id=NULL,parent_revision=NULL WHERE parent_estimate_id IS NOT NULL');
      for(const t of ['disbursement_shadow_journal','disbursement_shadow_command','disbursement_shadow_version','disbursement_shadow_record','disbursement_command','disbursement_version','disbursement_record','opening_command','opening_version','opening_record','statement_command','statement_version','statement_record','cash_shadow_journal','cash_shadow_command','cash_shadow_version','cash_shadow_record','cash_command','cash_version','cash_record','ar_shadow_journal','ar_shadow_command','ar_shadow_version','ar_shadow_record','billing_command','billing_version','billing_record','shadow_journal','shadow_command','shadow_version','shadow_record','payable_command','payable_version','payable_record','finance_command','finance_version','finance_record','handoff_command','handoff_version','handoff_record','cost_command','cost_version','cost_record','completion_command','completion_version','completion_record','field_command','field_version','field_record','production_command','production_version','production_record','delivery_case_command','delivery_case_version','delivery_case','material_receipt_command','material_receipt_version','material_receipt','synthetic_purchase_effect','purchase_issue_receipt','purchase_issue_event','purchase_issue','purchase_authority','purchase_receipt','purchase_version','purchase_record','synthetic_extraction_effect','extraction_receipt','extraction_event','extraction_task','takeoff_task_receipt','takeoff_task_event','takeoff_task','takeoff_receipt','takeoff_version','takeoff','contract_conversion','contract_receipt','contract_version','contract','synthetic_delivery_effect','delivery_link','delivery_outbox','delivery_receipt','delivery_version','delivery','proposal_receipt','proposal_version','proposal','estimate_receipt','estimate_version','estimate','inspection_receipt','inspection_history','document_audit','document_receipt','document_version','document_content','document','inspection','inspection_checklist','lead_receipt','lead_activity','lead','lead_stage','command_receipt','audit_event','job','property','customer'])await c.query(`DELETE FROM roof_ops.${t}`);
    });
    for(const table of ['identity_audit','identity_session','identity_login','identity_member'])await owner.query(`DELETE FROM roof_ops.${table}`);
    await seedDevelopment(owner);
    return {owner,pool,close:async()=>{await pool.end();await owner.end();}};
  }catch(e){await pool.end();await owner.end();throw e;}
}
export async function countScopedRows(pool: Pool,table:'customer'|'property'|'job'|'audit_event'|'command_receipt',ctx:RequestContext){
  if(!['customer','property','job','audit_event','command_receipt'].includes(table))throw Error('Unknown table');
  return withScope(pool,ctx,async c=>(await c.query(`SELECT count(*)::int AS n FROM roof_ops.${table}`)).rows[0].n as number);
}


