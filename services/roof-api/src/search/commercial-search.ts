import {proposalHash} from '../proposals/presentation.js';
import {ApiError} from '../domain/errors.js';
import {billingMember} from '../billing/service.js';
import {acceptedVersion} from '../cash/payer-split.js';
import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
type Definition={grants:string[];sql:string;verify?:(c:PoolClient,ctx:RequestContext,row:Record<string,any>)=>Promise<void>;authorize?:(c:PoolClient,ctx:RequestContext)=>Promise<unknown>};
export const commercialKinds:Record<string,Definition>={
 contracts:{grants:["contracts:read","jobs:read","deliveries:read","proposals:read","estimates:read","inspections:read","customers:read","properties:read"],verify:async(c,ctx,r)=>{const row=await c.query('SELECT snapshot,snapshot_sha256 FROM roof_ops.contract_version WHERE id=$1 AND contract_id=$2',[r.version_id,r.id]),v=row.rows[0];
 if(!v||proposalHash(v.snapshot)!==v.snapshot_sha256||proposalHash(v.snapshot.handoff)!==v.snapshot.handoffSha256)throw new ApiError('CONTRACT_INTEGRITY',503,'The accepted contract terms could not be verified.');},
 sql:`SELECT k.id,k.tenant_id,k.entity_id,k.branch_id,v.number AS revision,v.id AS version_id,
 v.snapshot#>>'{sourceSnapshot,delivery,providerReference}' AS name,k.title||coalesce(' · '||j.number,'') AS description,
 jsonb_build_object('Contract',k.title,'Job',coalesce(j.number,'Awaiting conversion'),'Signature status',case when (v.snapshot->>'legalAccepted')::boolean then 'Legal execution recorded' else 'Practice signature' end,
 'Accepted edition',v.number,'Included scope',v.snapshot#>>'{handoff,customerTerms,includedScope}','Payment terms',v.snapshot#>>'{handoff,customerTerms,paymentTerms}') AS facts
 FROM roof_ops.contract k JOIN LATERAL (SELECT v.* FROM roof_ops.contract_version v WHERE (v.tenant_id,v.entity_id,v.contract_id)=(k.tenant_id,k.entity_id,k.id)
 AND v.action='accept' ORDER BY v.number DESC LIMIT 1) v ON true LEFT JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id)=(k.tenant_id,k.entity_id,k.job_id,k.branch_id)
 WHERE k.state IN ('accepted','converted')`},
 estimates:{grants:["estimates:read","inspections:read","jobs:read"],verify:async(c,ctx,r)=>{const row=await c.query('SELECT snapshot,snapshot_sha256 FROM roof_ops.estimate_version WHERE id=$1 AND estimate_id=$2',[r.version_id,r.id]);
 const v=row.rows[0];if(!v||proposalHash(v.snapshot)!==v.snapshot_sha256||v.snapshot.state!=='approved')throw new ApiError('ESTIMATE_INTEGRITY',503,'The retained estimate edition could not be verified.');},
 sql:`SELECT e.id,e.tenant_id,e.entity_id,e.branch_id,e.revision,v.id AS version_id,e.title AS name,coalesce(j.numbers,'Pre-contract estimate')||
 case when e.parent_estimate_id is null then ' · Original' else ' · Alternative' end AS description,
 jsonb_build_object('Job',coalesce(j.numbers,'Pre-contract estimate'),'Estimate type',case when e.parent_estimate_id is null then 'Original' else 'Alternative' end,'Approved edition',v.number,'Approved total (USD)',to_char((v.snapshot#>>'{totals,totalCents}')::numeric/100,'FM999999999999999990.00')) AS facts
 FROM roof_ops.estimate e JOIN roof_ops.estimate_version v ON (v.tenant_id,v.entity_id,v.estimate_id,v.number)=(e.tenant_id,e.entity_id,e.id,e.revision)
 LEFT JOIN LATERAL (SELECT string_agg(DISTINCT j.number,', ' ORDER BY j.number) AS numbers FROM roof_ops.contract k JOIN roof_ops.job j ON
 (j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id)=(k.tenant_id,k.entity_id,k.job_id,k.branch_id,k.customer_id)
 WHERE (k.tenant_id,k.entity_id,k.estimate_id,k.branch_id)=(e.tenant_id,e.entity_id,e.id,e.branch_id)) j ON true
 WHERE e.state='approved' AND v.action='approve'`},
 invoices:{grants:["billing:read","finance:read","finance:entity","handoff:read","cost:read","completion:read","field:read","production:read","jobs:read","contracts:read","purchasing:read","material-receipts:read","delivery-resolution:read","documents:read","customers:read"],authorize:(c,ctx)=>billingMember(c,ctx,'billing:read',false),
 verify:async(c,ctx,r)=>{await acceptedVersion(c,ctx,'invoice',{id:r.id,versionId:r.version_id,sha256:r.digest});},
 sql:`SELECT r.id,r.tenant_id,r.entity_id,j.branch_id,v.number AS revision,v.id AS version_id,v.snapshot_sha256 AS digest,
 v.snapshot#>>'{data,reference}' AS name,j.number AS description,
 jsonb_build_object('Job',j.number,'Invoice date',v.snapshot#>>'{data,documentDate}','Due date',v.snapshot#>>'{data,dueDate}',
 'Invoice total (USD)',to_char((v.snapshot#>>'{packet,calculation,totalCents}')::numeric/100,'FM999999999999999990.00'),'Accepted edition',v.number) AS facts
 FROM roof_ops.billing_record r JOIN roof_ops.billing_version v ON (v.tenant_id,v.entity_id,v.record_id,v.number)=(r.tenant_id,r.entity_id,r.id,r.effective_revision)
 JOIN roof_ops.job j ON j.tenant_id=r.tenant_id AND j.entity_id=r.entity_id AND j.id::text=v.snapshot#>>'{packet,job,id}'
 AND j.customer_id::text=v.snapshot#>>'{packet,customer,id}' AND j.branch_id::text=v.snapshot#>>'{packet,job,branchId}'
 WHERE r.kind='invoice' AND r.state='accepted' AND v.action='accept'`},
 orders:{grants:["purchasing:read","jobs:read","estimates:read","inspections:read","properties:read","customers:read"],sql:`SELECT i.id,i.tenant_id,i.entity_id,i.branch_id,i.revision,i.purchase_version_id AS version_id,
  'PO-'||lpad(n.number::text,greatest(6,length(n.number::text)),'0') AS name,
  j.number||' · '||i.state AS description,jsonb_build_object('Job',j.number,'Issue status',i.state,'Order edition',i.purchase_revision,'Supplier reference',coalesce(i.receipt->>'reference','Unassigned')) AS facts
 FROM roof_ops.purchase_issue i JOIN roof_ops.purchase_order_number n ON (n.tenant_id,n.entity_id,n.purchase_id)=(i.tenant_id,i.entity_id,i.purchase_id)
 JOIN roof_ops.purchase_record p ON (p.tenant_id,p.entity_id,p.id)=(i.tenant_id,i.entity_id,i.purchase_id)
 JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id)=(i.tenant_id,i.entity_id,p.job_id,i.branch_id)
 WHERE i.state IN ('sent','acknowledged')`},
};
export async function commercialQuery(c:PoolClient,ctx:RequestContext,kind:string,branches:string[],search:string,after:string|null,limit:number,id?:string,branch?:string|null){
 const config=commercialKinds[kind]!;
 if(config.authorize){try{await config.authorize(c,{...ctx,branchIds:branches});}catch(e){if(!id&&(e as {code?:string}).code==='FINANCE_ENTITY_SCOPE')return [];throw e;}}
 const selection=id?'v.*':'v.id,v.revision,v.version_id,v.name,v.description,v.branch_id';
 const result=await c.query('SELECT '+selection+' FROM ('+config.sql+`) v JOIN roof_ops.branch b ON (b.tenant_id,b.entity_id,b.id)=(v.tenant_id,v.entity_id,v.branch_id)
  WHERE v.tenant_id=$1 AND v.entity_id=$2 AND v.branch_id=ANY($3::uuid[]) AND b.disabled_at IS NULL
    AND ($4::uuid IS NULL OR v.id>$4) AND ($7::uuid IS NULL OR v.id=$7) AND strpos(lower(v.name||' '||v.description),lower($5))>0
  ORDER BY v.id LIMIT $6`,[ctx.tenantId,ctx.entityId,branch?[branch]:branches,after,search,limit,id??null]);
 if(id&&result.rows[0]&&config.verify)await config.verify(c,ctx,result.rows[0]);return result.rows;
}