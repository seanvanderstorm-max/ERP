import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RP Time target review \u00b7 Time to queue an authorized supplier order", async () => {
  await checkTimeTarget("issue-authorized-to-queued", "authorized", "queued");
});
