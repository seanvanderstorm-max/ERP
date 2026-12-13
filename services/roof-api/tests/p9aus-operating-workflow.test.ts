import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AUS Weekly record movement \u00b7 Time to submit an estimate", async () => {
  await checkRecordMovement("estimate-draft-to-in-review", "draft", "in_review");
});
