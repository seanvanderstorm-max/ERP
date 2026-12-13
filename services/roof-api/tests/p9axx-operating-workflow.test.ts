import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXX Weekly record movement \u00b7 Cost changes returned for clarification", async () => {
  await checkRecordMovement("change-in-review-to-draft", "in_review", "draft");
});
