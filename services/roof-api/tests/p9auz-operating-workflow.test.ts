import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AUZ Weekly record movement \u00b7 Proposals returned for rewriting", async () => {
  await checkRecordMovement("proposal-in-review-to-draft", "in_review", "draft");
});
