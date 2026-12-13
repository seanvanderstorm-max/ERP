import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NH Weekly comparison \u00b7 Time to accept a recorded contract", async () => {
  await checkOperatingWeeks("contract-recorded-to-accepted", "recorded", "accepted");
});
