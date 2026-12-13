import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWC Weekly record movement \u00b7 Time to record successful supplier dispatch", async () => {
  await checkRecordMovement("issue-processing-to-sent", "processing", "sent");
});
