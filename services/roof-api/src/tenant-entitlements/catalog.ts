import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {tenantFeatureRouteMap} from './route-map.js';

export const tenantFeatureCatalog=[
  {code:'core.roofing',name:'Roofing operations',description:'CRM, estimates, contracts, purchasing and production workflows.'},
  {code:'core.accounting',name:'Accounting workspace',description:'Accounting preparation, financial reports and reconciliation tools.'},
  {code:'claims.supplements',name:'Claims and supplements',description:'Insurance scope review, supplements and collection workflows.'},
  {code:'commercial.progress_billing',name:'Commercial progress billing',description:'Schedules of values, progress applications and retainage.'},
  {code:'operations.inventory',name:'Inventory operations',description:'Stock counts, material movement and inventory controls.'},
  {code:'service.lifecycle',name:'Service and roof lifecycle',description:'Service tickets, dispatch, roof sections, warranties, maintenance and agreements.'},
  {code:'ai.takeoff',name:'Takeoff processing',description:'Roof measurement intake, review and takeoff processing.'},
  {code:'integrations.api',name:'External integrations',description:'Approved connector access and controlled bulk data imports.'},
  {code:'tenant.export',name:'Tenant data export',description:'Controlled export and customer exit tools.'},
  {code:'tenant.audit',name:'Tenant audit history',description:'Tenant-scoped operational and administrative audit history.'},
] as const;

export type TenantFeatureCode=typeof tenantFeatureCatalog[number]['code'];
type StoredEntitlement={feature_code:TenantFeatureCode;state:'enabled'|'disabled';revision:number;effective_at:Date;expires_at:Date|null};

const unavailable=()=>new ApiError('FEATURE_NOT_ENTITLED',403,'This workspace feature is not enabled');
function known(code:string):code is TenantFeatureCode{return tenantFeatureCatalog.some(feature=>feature.code===code);}

export async function tenantEntitlementSnapshot(client:PoolClient,context:RequestContext){
  const rows=(await client.query<StoredEntitlement>(`SELECT feature_code,state,revision,effective_at,expires_at
    FROM roof_ops.tenant_feature_entitlement WHERE tenant_id=$1 ORDER BY feature_code`,[context.tenantId])).rows;
  const byCode=new Map(rows.map(row=>[row.feature_code,row]));
  const now=Date.now();
  const features=tenantFeatureCatalog.map(feature=>{
    const row=byCode.get(feature.code);
    let state:'not_configured'|'enabled'|'disabled'|'scheduled'|'expired'='not_configured';
    if(row){
      const start=new Date(row.effective_at).getTime(),end=row.expires_at===null?null:new Date(row.expires_at).getTime();
      state=row.state==='disabled'?'disabled':start>now?'scheduled':end!==null&&end<=now?'expired':'enabled';
    }
    return {code:feature.code,name:feature.name,description:feature.description,state,revision:row?.revision??null,
      effectiveAt:row?.effective_at??null,expiresAt:row?.expires_at??null};
  });
  return {tenantId:context.tenantId,configuration:rows.length?'configured':'not_configured',
    enforcement:'configured_features_only',permissionModel:'user_permissions_and_scope_remain_authoritative',
    routeFeatures:tenantFeatureRouteMap.map(({code,workflows})=>({code,workflows})),features};
}

export async function requireTenantFeature(client:PoolClient,context:RequestContext,code:string):Promise<void>{
  if(!known(code))throw unavailable();
  const row=(await client.query<{allowed:boolean}>(`SELECT state='enabled' AND effective_at<=clock_timestamp()
      AND (expires_at IS NULL OR expires_at>clock_timestamp()) AS allowed
    FROM roof_ops.tenant_feature_entitlement WHERE tenant_id=$1 AND feature_code=$2`,[context.tenantId,code])).rows[0];
  if(row?.allowed!==true)throw unavailable();
}

export async function enforceTenantFeatureIfConfigured(client:PoolClient,context:RequestContext,code:TenantFeatureCode):Promise<void>{
  await enforceTenantFeaturesIfConfigured(client,context,[code]);
}

export async function enforceTenantFeaturesIfConfigured(client:PoolClient,context:RequestContext,codes:readonly TenantFeatureCode[]):Promise<void>{
  if(!codes.length)return;
  const rows=(await client.query<{feature_code:TenantFeatureCode;allowed:boolean}>(`SELECT feature_code,
      state='enabled' AND effective_at<=clock_timestamp() AND (expires_at IS NULL OR expires_at>clock_timestamp()) AS allowed
    FROM roof_ops.tenant_feature_entitlement WHERE tenant_id=$1 AND feature_code=ANY($2::text[])`,
    [context.tenantId,[...codes]])).rows;
  const configured=new Map(rows.map(row=>[row.feature_code,row.allowed]));
  if(codes.some(code=>configured.has(code)&&configured.get(code)!==true))throw unavailable();
}
