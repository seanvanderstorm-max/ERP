import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWL Weekly record movement \u00b7 Time to submit a supplier discrepancy", async () => {
  await checkRecordMovement("case-draft-to-in-review", "draft", "in_review");
});
