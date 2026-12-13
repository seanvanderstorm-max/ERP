import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RD Time target review \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkTimeTarget("contract-accepted-to-converted", "accepted", "converted");
});
