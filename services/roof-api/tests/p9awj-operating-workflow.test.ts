import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWJ Weekly record movement \u00b7 Unsubmitted material receipts", async () => {
  await checkRecordMovement("receipt-draft-open", "draft", null);
});
