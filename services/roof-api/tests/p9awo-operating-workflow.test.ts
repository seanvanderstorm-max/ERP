import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWO Weekly record movement \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkRecordMovement("case-accepted-open", "accepted", null);
});
