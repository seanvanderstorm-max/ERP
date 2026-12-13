import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWN Weekly record movement \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkRecordMovement("case-accepted-to-resolved", "accepted", "resolved");
});
