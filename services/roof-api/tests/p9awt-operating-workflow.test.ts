import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWT Weekly record movement \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkRecordMovement("plan-in-review-open", "in_review", null);
});
