import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AUX Weekly record movement \u00b7 Time to prepare a proposal for review", async () => {
  await checkRecordMovement("proposal-draft-to-in-review", "draft", "in_review");
});
