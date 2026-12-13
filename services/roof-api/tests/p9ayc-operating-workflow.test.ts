import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYC Weekly record movement \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkRecordMovement("variance-in-review-open", "in_review", null);
});
