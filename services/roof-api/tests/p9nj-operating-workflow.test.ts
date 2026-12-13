import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NJ Weekly comparison \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkOperatingWeeks("contract-recorded-open", "recorded", null);
});
