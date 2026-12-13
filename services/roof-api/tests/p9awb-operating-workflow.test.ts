import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWB Weekly record movement \u00b7 Time to queue an authorized supplier order", async () => {
  await checkRecordMovement("issue-authorized-to-queued", "authorized", "queued");
});
