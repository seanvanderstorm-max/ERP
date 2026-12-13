import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXC Weekly record movement \u00b7 Installed progress awaiting verification", async () => {
  await checkRecordMovement("progress-in-review-open", "in_review", null);
});
