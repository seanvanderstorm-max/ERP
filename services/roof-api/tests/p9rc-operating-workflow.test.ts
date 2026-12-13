import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RC Time target review \u00b7 Time to accept a recorded contract", async () => {
  await checkTimeTarget("contract-recorded-to-accepted", "recorded", "accepted");
});
