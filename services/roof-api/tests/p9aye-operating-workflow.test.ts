import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYE Weekly record movement \u00b7 Time to submit an invoice match", async () => {
  await checkRecordMovement("match-draft-to-in-review", "draft", "in_review");
});
