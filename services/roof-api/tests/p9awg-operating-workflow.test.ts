import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWG Weekly record movement \u00b7 Time to submit a material receipt", async () => {
  await checkRecordMovement("receipt-draft-to-in-review", "draft", "in_review");
});
