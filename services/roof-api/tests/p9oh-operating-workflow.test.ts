import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OH Weekly comparison \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkOperatingWeeks("case-accepted-open", "accepted", null);
});
