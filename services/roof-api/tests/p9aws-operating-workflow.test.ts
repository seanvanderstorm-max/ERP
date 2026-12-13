import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWS Weekly record movement \u00b7 Crew plans returned for revision", async () => {
  await checkRecordMovement("plan-in-review-to-draft", "in_review", "draft");
});
