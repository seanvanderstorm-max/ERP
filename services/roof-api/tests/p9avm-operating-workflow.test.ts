import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVM Weekly record movement \u00b7 Sent proposals awaiting a first response", async () => {
  await checkRecordMovement("delivery-sent-open", "sent", null);
});
