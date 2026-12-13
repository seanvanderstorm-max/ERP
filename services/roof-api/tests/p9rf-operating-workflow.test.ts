import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RF Time target review \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkTimeTarget("contract-accepted-open", "accepted", null);
});
