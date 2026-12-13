import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AUW Weekly record movement \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkRecordMovement("estimate-draft-open", "draft", null);
});
