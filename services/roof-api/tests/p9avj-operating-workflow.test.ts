import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVJ Weekly record movement \u00b7 Time to first recorded proposal view", async () => {
  await checkRecordMovement("delivery-sent-to-viewed", "sent", "viewed");
});
