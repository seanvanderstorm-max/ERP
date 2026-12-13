import assert from 'node:assert/strict';

export function checkContext(context,detail,entityId){
  const source=detail.workbook.close;
  assert.deepEqual(context.sourceSeal,source.seal);
  assert.equal(context.entityId,entityId);
  assert.equal(context.sourceBookId,source.seal.id);
  assert.equal(context.sourceBookTitle,source.sourceTitle);
  assert.equal(context.sourceBookKind,'sealed_company_reporting_workbook');
  assert.equal(context.basis,'accrual');
  assert.equal(context.periodStart,'2026-02-01');
  assert.equal(context.cutoff,'2026-02-28');
  assert.equal(context.currency,'USD');
  assert.equal(context.definitionVersion,'roofus.management-statements.v1');
  assert.ok(Number.isFinite(Date.parse(context.sourceSealedAt)));
  assert.equal(context.policy.kind,'workbook_attribution_rules');
  assert.match(context.policy.sha256,/^[a-f0-9]{64}$/);
}
