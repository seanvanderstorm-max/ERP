import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVI Weekly record movement \u00b7 Time from authorization to sending", async () => {
  await checkRecordMovement("delivery-authorized-to-sent", "authorized", "sent");
});
