import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SC Time target review \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkTimeTarget("case-accepted-open", "accepted", null);
});
