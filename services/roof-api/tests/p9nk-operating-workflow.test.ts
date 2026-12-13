import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NK Weekly comparison \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkOperatingWeeks("contract-accepted-open", "accepted", null);
});
