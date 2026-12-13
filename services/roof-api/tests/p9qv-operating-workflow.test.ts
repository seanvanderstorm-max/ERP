import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QV Time target review \u00b7 Time to authorize a prepared delivery", async () => {
  await checkTimeTarget("delivery-prepared-to-authorized", "prepared", "authorized");
});
