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
    await migrate(owner);
    // Control-operator event rows are append-only; reset their synthetic registry
    // together so later fixture membership cleanup cannot touch referenced keys.
    await owner.query('TRUNCATE roof_ops.control_operator_key_rotation_event,roof_ops.control_operator_key_event,roof_ops.control_operator_key CASCADE');
    await seedDevelopment(owner);
    // Lifecycle tests use these as pre-existing workspaces. Reset their state and history
    // inside each tenant scope so forced RLS is exercised in the fixture too.
    for(const ctx of [tenantAWriter,tenantBWriter])await withScope(owner,ctx,async c=>{
      await c.query("UPDATE roof_ops.tenant SET lifecycle_state='active' WHERE id=$1",[ctx.tenantId]);
      await c.query('DELETE FROM roof_ops.tenant_lifecycle_event WHERE tenant_id=$1',[ctx.tenantId]);
    });
    const contexts=[tenantAWriter,tenantBWriter,tenantAOtherEntity];
    // The isolated database can contain additional legal entities provisioned by multi-company tests.
    const scopes=await owner.query<{tenant_id:string;entity_id:string}>('SELECT DISTINCT tenant_id,entity_id FROM roof_ops.identity_member');
    for(const row of scopes.rows){
      if(!contexts.some(ctx=>ctx.tenantId===row.tenant_id&&ctx.entityId===row.entity_id))
        contexts.push({...tenantAWriter,tenantId:row.tenant_id,entityId:row.entity_id});
    }
    for(const ctx of contexts)await withScope(owner,ctx,async c=>{
      if((await c.query("SELECT to_regclass('roof_ops.company_start_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.company_start_event');
      if((await c.query("SELECT to_regclass('roof_ops.personal_business_list') AS name")).rows[0].name){
        const members=await c.query('SELECT id FROM roof_ops.identity_member WHERE tenant_id=$1 AND entity_id=$2',[ctx.tenantId,ctx.entityId]);
        const targets=(await c.query("SELECT to_regclass('roof_ops.personal_time_target') AS name")).rows[0].name;
        for(const member of members.rows){
          if(targets){
            await c.query("SELECT set_config('app.time_target_member',$1,true)",[member.id]);
            await c.query('DELETE FROM roof_ops.personal_time_target');
          }
          await c.query("SELECT set_config('app.personal_list_member',$1,true)",[member.id]);
          await c.query('DELETE FROM roof_ops.personal_business_list');
        }
      }
      if((await c.query("SELECT to_regclass('roof_ops.management_statement_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.management_statement_event');
      if((await c.query("SELECT to_regclass('roof_ops.comparative_statement_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.comparative_statement_event');
      if((await c.query("SELECT to_regclass('roof_ops.operating_budget_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.operating_budget_event');
      if((await c.query("SELECT to_regclass('roof_ops.group_reporting_event') AS name")).rows[0].name){await c.query('DELETE FROM roof_ops.group_reporting_exchange');await c.query('DELETE FROM roof_ops.group_reporting_event');}
      if((await c.query("SELECT to_regclass('roof_ops.cash_forecast_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.cash_forecast_event');
      if((await c.query("SELECT to_regclass('roof_ops.inventory_operation_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.inventory_operation_event');
      if((await c.query("SELECT to_regclass('roof_ops.stock_count_variance') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.stock_count_variance');
      if((await c.query("SELECT to_regclass('roof_ops.stock_count_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.stock_count_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_controller_handoff_receipt') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_controller_handoff_receipt');
      if((await c.query("SELECT to_regclass('roof_ops.wip_cutoff_close_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_cutoff_close_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_period_rollforward_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_period_rollforward_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_reconciling_item_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_reconciling_item_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_external_control_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_external_control_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_contract_position_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_contract_position_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_subcontract_retainage_source_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_subcontract_retainage_source_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_customer_retainage_treatment_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_customer_retainage_treatment_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_billing_reconciliation_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_billing_reconciliation_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_billing_source_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_billing_source_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_measurement_review_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_measurement_review_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_ceiling_review_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_ceiling_review_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_customer_acceptance_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_customer_acceptance_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_loss_review_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_loss_review_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_forecast_detail_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_forecast_detail_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_commitment_source_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_commitment_source_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_cost_adjustment_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_cost_adjustment_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_material_cost_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_material_cost_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_cost_class_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_cost_class_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_cost_selection_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_cost_selection_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_cost_source_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_cost_source_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_pending_change_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_pending_change_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_price_bridge_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_price_bridge_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_signed_change_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_signed_change_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_policy_assignment_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_policy_assignment_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_policy_review_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_policy_review_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_policy_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_policy_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_obligation_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_obligation_event');
      if((await c.query("SELECT to_regclass('roof_ops.wip_contract_fact_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.wip_contract_fact_event');
      if((await c.query("SELECT to_regclass('roof_ops.collection_handoff_export_audit') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.collection_handoff_export_audit');
      if((await c.query("SELECT to_regclass('roof_ops.tenant_data_export_audit_hold_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.tenant_data_export_audit_hold_event');
      if((await c.query("SELECT to_regclass('roof_ops.tenant_data_export_retention_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.tenant_data_export_retention_event');
      if((await c.query("SELECT to_regclass('roof_ops.held_check_return_event') AS name")).rows[0].name)
        await c.query('DELETE FROM roof_ops.held_check_return_event');
      if((await c.query("SELECT to_regclass('roof_ops.collection_application_reservation') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.collection_application_reservation');
      if((await c.query("SELECT to_regclass('roof_ops.collection_promise_event') AS name")).rows[0].name)await c.query('DELETE FROM roof_ops.collection_promise_event');
      if((await c.query("SELECT to_regclass('roof_ops.collection_dispute_event') AS name")).rows[0].name){
        await c.query('DELETE FROM roof_ops.collection_dispute_event');
        await c.query('DELETE FROM roof_ops.collection_invoice_payer_event');
      }
      if((await c.query("SELECT to_regclass('roof_ops.collection_application_observation_event') AS name")).rows[0].name){
        await c.query('DELETE FROM roof_ops.collection_application_observation_event');
      }
      if((await c.query("SELECT to_regclass('roof_ops.claim_depreciation_event') AS name")).rows[0].name)
        await c.query('DELETE FROM roof_ops.claim_depreciation_event');
      if((await c.query("SELECT to_regclass('roof_ops.mortgage_case_event') AS name")).rows[0].name)
        await c.query('DELETE FROM roof_ops.mortgage_case_event');
      if((await c.query("SELECT to_regclass('roof_ops.customer_authority_queue_export_audit') AS name")).rows[0].name)
        await c.query('DELETE FROM roof_ops.customer_authority_queue_export_audit');
      if((await c.query("SELECT to_regclass('roof_ops.customer_amendment_instrument') AS name")).rows[0].name)
        await c.query('DELETE FROM roof_ops.customer_amendment_instrument');
      if((await c.query("SELECT to_regclass('roof_ops.customer_amendment_decision') AS name")).rows[0].name)
        await c.query('DELETE FROM roof_ops.customer_amendment_decision');
      if((await c.query("SELECT to_regclass('roof_ops.customer_amendment_presentation') AS name")).rows[0].name)
        await c.query('DELETE FROM roof_ops.customer_amendment_presentation');
      if((await c.query("SELECT to_regclass('roof_ops.customer_amendment_edition') AS name")).rows[0].name)
        await c.query('DELETE FROM roof_ops.customer_amendment_edition');
      if((await c.query("SELECT to_regclass('roof_ops.customer_amendment_event') AS name")).rows[0].name){
        await c.query('DELETE FROM roof_ops.customer_amendment_event');
        await c.query('DELETE FROM roof_ops.job_amendment_base_event');
      }
      if((await c.query("SELECT to_regclass('roof_ops.claim_worksheet_question_event') AS name")).rows[0].name)
        await c.query('DELETE FROM roof_ops.claim_worksheet_question_event');
      if((await c.query("SELECT to_regclass('roof_ops.claim_scope_match_event') AS name")).rows[0].name)
        await c.query('DELETE FROM roof_ops.claim_scope_match_event');
      if((await c.query("SELECT to_regclass('roof_ops.service_commercial_event') AS name")).rows[0].name)
        await c.query('DELETE FROM roof_ops.service_commercial_event');
      if((await c.query("SELECT to_regclass('roof_ops.roof_section_event') AS name")).rows[0].name){
        await c.query('DELETE FROM roof_ops.roof_section_event');
        await c.query('DELETE FROM roof_ops.roof_section');
      }
      if((await c.query("SELECT to_regclass('roof_ops.service_ticket_event') AS name")).rows[0].name){
        await c.query('DELETE FROM roof_ops.service_ticket_event');
        await c.query('DELETE FROM roof_ops.service_ticket');
      }
      // Dedicated fixture reset only: remove export captures before their retained claims.
      if ((await c.query("SELECT to_regclass('roof_ops.supplement_submission_lifecycle') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.supplement_submission_lifecycle');
      if ((await c.query("SELECT to_regclass('roof_ops.supplement_determination_allocation') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.supplement_determination_allocation');
      if ((await c.query("SELECT to_regclass('roof_ops.supplement_submission_determination') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.supplement_submission_determination');
      if ((await c.query("SELECT to_regclass('roof_ops.supplement_submission_correspondence') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.supplement_submission_correspondence');
      if ((await c.query("SELECT to_regclass('roof_ops.supplement_package_submission') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.supplement_package_submission');
      if ((await c.query("SELECT to_regclass('roof_ops.supplement_package_review') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.supplement_package_review');
      if ((await c.query("SELECT to_regclass('roof_ops.supplement_package_edition') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.supplement_package_edition');
      if ((await c.query("SELECT to_regclass('roof_ops.claim_handoff_export_audit') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.claim_handoff_export_audit');
      if ((await c.query("SELECT to_regclass('roof_ops.claim_held_check_event') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.claim_held_check_event');
      if ((await c.query("SELECT to_regclass('roof_ops.claim_carrier_statement') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.claim_carrier_statement');
      if ((await c.query("SELECT to_regclass('roof_ops.supplement_worksheet_line') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.supplement_worksheet_line');
      if ((await c.query("SELECT to_regclass('roof_ops.supplement_worksheet_reversal') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.supplement_worksheet_reversal');
      if ((await c.query("SELECT to_regclass('roof_ops.supplement_worksheet_link') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.supplement_worksheet_link');
      if ((await c.query("SELECT to_regclass('roof_ops.claim_variance_worksheet') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.claim_variance_worksheet');
      if ((await c.query("SELECT to_regclass('roof_ops.claim_contractor_scope') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.claim_contractor_scope');
      if ((await c.query("SELECT to_regclass('roof_ops.claim_carrier_estimate') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.claim_carrier_estimate');
      if ((await c.query("SELECT to_regclass('roof_ops.wip_review_event') AS name")).rows[0].name) await c.query('DELETE FROM roof_ops.wip_review_event');
      await c.query('DELETE FROM roof_ops.claim_collection_export_audit');
      await c.query('DELETE FROM roof_ops.supplement_contract_reconciliation');
      if((await c.query("SELECT to_regclass('roof_ops.commercial_certificate_event') AS table_name")).rows[0].table_name){
        await c.query('DELETE FROM roof_ops.commercial_certificate_billing');
        await c.query('DELETE FROM roof_ops.commercial_certificate_event');
      }
      await c.query('DELETE FROM roof_ops.commercial_reconciliation_event');
      await c.query('DELETE FROM roof_ops.commercial_progress_event');
      await c.query('DELETE FROM roof_ops.commercial_schedule_event');
      for(const t of ['claim_collection_observation_command','claim_collection_observation_version','claim_collection_observation','supplement_evidence_command','supplement_evidence_version','supplement_evidence','insurance_supplement_command','insurance_supplement_version','insurance_supplement','insurance_claim_command','insurance_claim_version','insurance_claim','job_identity_request_command','job_identity_request_version','job_identity_request'])await c.query(`DELETE FROM roof_ops.${t}`);
      await c.query('UPDATE roof_ops.estimate SET parent_estimate_id=NULL,parent_revision=NULL WHERE parent_estimate_id IS NOT NULL');
      for(const t of ['bank_adjustment_shadow_journal','bank_adjustment_shadow_command','bank_adjustment_shadow_version','bank_adjustment_shadow_record','bank_adjustment_command','bank_adjustment_version','bank_adjustment_record','bank_review_command','bank_review_version','bank_review_record','bank_preparation_command','bank_preparation_version','bank_preparation_record','vendor_statement_command','vendor_statement_version','vendor_statement_record','disbursement_shadow_journal','disbursement_shadow_command','disbursement_shadow_version','disbursement_shadow_record','disbursement_command','disbursement_version','disbursement_record','opening_command','opening_version','opening_record','statement_command','statement_version','statement_record','cash_shadow_journal','cash_shadow_command','cash_shadow_version','cash_shadow_record','cash_command','cash_version','cash_record','ar_shadow_journal','ar_shadow_command','ar_shadow_version','ar_shadow_record','billing_command','billing_version','billing_record','shadow_journal','shadow_command','shadow_version','shadow_record','return_credit_link','payable_command','payable_version','payable_record','finance_command','finance_version','finance_record','handoff_command','handoff_version','handoff_record','cost_command','cost_version','cost_record','completion_command','completion_version','completion_record','field_command','field_version','field_record','crew_visit_outcome','production_command','production_version','production_record','delivery_case_command','delivery_case_version','delivery_case','material_receipt_command','material_receipt_version','material_receipt','synthetic_purchase_effect','purchase_issue_receipt','purchase_issue_event','purchase_delivery_promise','purchase_issue','purchase_authority','purchase_receipt','purchase_version','purchase_order_number','purchase_record','synthetic_extraction_effect','extraction_receipt','extraction_event','extraction_task','takeoff_task_receipt','takeoff_task_event','takeoff_task','takeoff_receipt','takeoff_version','takeoff','contract_conversion','contract_receipt','contract_version','contract','synthetic_delivery_effect','delivery_link','delivery_outbox','delivery_receipt','delivery_version','delivery','proposal_receipt','proposal_version','proposal','estimate_receipt','estimate_version','estimate','inspection_receipt','inspection_history','document_rescan','document_audit','document_receipt','document_version','document_content','document','inspection','inspection_checklist','lead_receipt','lead_activity','lead','lead_stage','command_receipt','audit_event','job','property','customer'])await c.query(`DELETE FROM roof_ops.${t}`);
    });
    // The marked synthetic fixture alone may reset immutable identity history.
    // TRUNCATE bypasses any future row-level policies so stale audit references
    // cannot block the following identity-member fixture reset.
    await owner.query('TRUNCATE roof_ops.identity_audit');
    for(const table of ['identity_session','identity_login','identity_member'])await owner.query(`DELETE FROM roof_ops.${table}`);
    await seedDevelopment(owner);
    return {owner,pool,close:async()=>{await pool.end();await owner.end();}};
  }catch(e){await pool.end();await owner.end();throw e;}
}
export async function countScopedRows(pool: Pool,table:'customer'|'property'|'job'|'audit_event'|'command_receipt',ctx:RequestContext){
  if(!['customer','property','job','audit_event','command_receipt'].includes(table))throw Error('Unknown table');
  return withScope(pool,ctx,async c=>(await c.query(`SELECT count(*)::int AS n FROM roof_ops.${table}`)).rows[0].n as number);
}



