import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QW Time target review \u00b7 Time from authorization to sending", async () => {
  await checkTimeTarget("delivery-authorized-to-sent", "authorized", "sent");
});
