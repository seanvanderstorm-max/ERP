import type {TenantFeatureCode} from './catalog.js';

export const tenantFeatureRouteMap=[
  {code:'core.roofing',workflows:['Customers, properties and jobs','Leads and inspections','Documents, estimates and proposals','Contracts and field operations'],prefixes:[
    '/v1/operating-records/customers','/v1/operating-records/properties','/v1/operating-records/jobs',
    '/v1/crm','/v1/inspections','/v1/documents','/v1/estimates','/v1/proposals','/v1/contracts',
    '/v1/production','/v1/field','/v1/completion','/v1/jobs'
  ]},
  {code:'ai.takeoff',workflows:['Takeoffs, extraction and measurement processing'],prefixes:[
    '/v1/takeoffs','/v1/takeoff-processing','/v1/extractions'
  ]},
  {code:'claims.supplements',workflows:['Insurance claims, supplements and claim evidence'],prefixes:[
    '/v1/claims','/v1/supplements','/v1/supplement-evidence','/v1/claim-collections'
  ]},
  {code:'operations.inventory',workflows:['Purchasing, material receipts, delivery resolution, branch stock counts, inventory operations and inventory job-cost intake'],prefixes:[
    '/v1/purchasing','/v1/material-receipts','/v1/delivery-resolution',
    '/v1/branches/:branchId/stock-counts','/v1/branches/:branchId/inventory-operations',
    '/v1/jobs/:jobId/inventory-cost-intake'
  ]},
  {code:'core.accounting',workflows:['Vendor bills and payments, customer billing and receivables, cash, bank preparation, accounting handoffs and financial statements'],prefixes:[
    '/v1/payables','/v1/supplier-payments','/v1/supplier-payment-shadow','/v1/supplier-statements',
    '/v1/customer-billing','/v1/ar-shadow','/v1/accounting-handoff','/v1/finance-foundation',
    '/v1/cash-preparation','/v1/cash-shadow','/v1/cash-forecasts',
    '/v1/bank-preparation','/v1/bank-adjustments','/v1/bank-reviews',
    '/v1/statements','/v1/comparative-statements','/v1/management-statements','/v1/group-reporting',
    '/v1/operating-baselines','/v1/operating-budgets'
  ]},
  {code:'commercial.progress_billing',workflows:['Schedules of values, progress applications, retainage and WIP controller closeout'],prefixes:[
    '/v1/contracts/:id/commercial-schedule','/v1/contracts/:id/commercial-progress',
    '/v1/contracts/:id/commercial-reconciliation','/v1/contracts/:id/progress-certificates',
    '/v1/contracts/:id/retainage-aging','/v1/contracts/:id/retainage-reconciliation',
    '/v1/contracts/:id/month-end-readiness','/v1/contracts/:id/commercial-wip',
    '/v1/jobs/:jobId/wip-workpaper','/v1/branches/:branchId/wip-controller-exceptions',
    '/v1/branches/:branchId/wip-controller-handoff','/v1/branches/:branchId/wip-loss-reviews',
    '/v1/branches/:branchId/wip-policies','/v1/jobs/:jobId/signed-base'
  ]},
  {code:'service.lifecycle',workflows:['Service tickets, dispatch and service billing','Roof sections, warranties and maintenance','Roof agreements and lifecycle follow-up'],prefixes:[
    '/v1/jobs/:jobId/service-tickets','/v1/jobs/:jobId/roof-sections',
    '/v1/service-dispatch','/v1/service-commercial-queue',
    '/v1/roof-programs/warranty/work','/v1/roof-programs/agreements/work','/v1/roof-maintenance-obligations'
  ]},
  {code:'integrations.api',workflows:['Controlled bulk relationship and receipt review','Controlled customer, property and job imports'],prefixes:[
    '/v1/bulk/review-relationships','/v1/bulk/review-receipt-overlaps','/v1/bulk/import','/v1/bulk/import-mapped',
    '/v1/bulk/import-reviewed-properties','/v1/bulk/import-reviewed-jobs',
    '/v1/bulk/import-planned-properties','/v1/bulk/import-planned-jobs'
  ]},
  {code:'tenant.export',workflows:['Customer, property and job data exports for authorized workspace members'],prefixes:[
    '/v1/bulk/export'
  ]},
 {code:'tenant.audit',workflows:['Read-only tenant export activity history','Two-person export-audit legal holds','Versioned export-audit retention schedules with independent review','Paginated retention-impact detail with legal-hold exceptions','Stable time-bound retention-impact snapshots across pages'],prefixes:[
    '/v1/tenant/export-audit'
  ]}
] as const satisfies readonly {code:TenantFeatureCode;workflows:readonly string[];prefixes:readonly string[]}[];

function routeMatches(route:string,prefix:string){return route===prefix||route.startsWith(prefix+'/');}

export function tenantFeaturesForRoute(route:string):TenantFeatureCode[]{
  return tenantFeatureRouteMap.filter(feature=>feature.prefixes.some(prefix=>routeMatches(route,prefix))).map(feature=>feature.code);
}

export function tenantFeatureForRoute(route:string):TenantFeatureCode|undefined{
  return tenantFeatureRouteMap.flatMap(feature=>feature.prefixes.filter(prefix=>routeMatches(route,prefix)).map(prefix=>({code:feature.code,prefix})))
    .sort((a,b)=>b.prefix.length-a.prefix.length)[0]?.code;
}
