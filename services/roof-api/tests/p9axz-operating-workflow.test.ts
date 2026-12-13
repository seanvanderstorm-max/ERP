import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXZ Weekly record movement \u00b7 Time to submit a variance explanation", async () => {
  await checkRecordMovement("variance-draft-to-in-review", "draft", "in_review");
});
