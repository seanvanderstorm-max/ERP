import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SB Time target review \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkTimeTarget("case-accepted-to-resolved", "accepted", "resolved");
});
