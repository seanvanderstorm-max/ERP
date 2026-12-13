import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADN Weekly observations \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkWeekStays("case-accepted-open", "accepted", null);
});
