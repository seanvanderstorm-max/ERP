import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXV Weekly record movement \u00b7 Time to submit a cost change", async () => {
  await checkRecordMovement("change-draft-to-in-review", "draft", "in_review");
});
