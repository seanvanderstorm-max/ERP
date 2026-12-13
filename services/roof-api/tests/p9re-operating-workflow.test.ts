import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RE Time target review \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkTimeTarget("contract-recorded-open", "recorded", null);
});
