import type { RequestContext } from '../../src/auth/context.js';
export const tenantAId='10000000-0000-4000-8000-000000000001';
export const tenantBId='20000000-0000-4000-8000-000000000001';
export const entityAId='10000000-0000-4000-8000-000000000002';
export const entityBId='20000000-0000-4000-8000-000000000002';
export const branchAId='10000000-0000-4000-8000-000000000003';
export const branchA2Id='10000000-0000-4000-8000-000000000004';
export const branchBId='20000000-0000-4000-8000-000000000003';
const grants=['scope:read','customers:read','customers:create','customers:update','properties:read','properties:create','properties:update','jobs:read','jobs:create','jobs:update'];
export const tenantAWriter: RequestContext={subject:'synthetic-a-writer',tenantId:tenantAId,entityId:entityAId,branchIds:[branchAId],grants,requestId:'test-a'};
export const tenantBWriter: RequestContext={subject:'synthetic-b-writer',tenantId:tenantBId,entityId:entityBId,branchIds:[branchBId],grants,requestId:'test-b'};
export const tenantAOtherEntity:RequestContext={...tenantAWriter,entityId:'10000000-0000-4000-8000-000000000005',branchIds:['10000000-0000-4000-8000-000000000006'],requestId:'test-other-entity'};
export const tenantAReader: RequestContext={...tenantAWriter,subject:'synthetic-a-reader',grants:['customers:read','properties:read','jobs:read']};
export async function authenticateTest(authorization: string | undefined): Promise<RequestContext> {
  const { ApiError }=await import('../../src/domain/errors.js');
  const ctx=({'Bearer a-writer':tenantAWriter,'Bearer b-writer':tenantBWriter,'Bearer a-reader':tenantAReader} as Record<string,RequestContext>)[authorization??''];
  if(!ctx)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');
  return ctx;
}
