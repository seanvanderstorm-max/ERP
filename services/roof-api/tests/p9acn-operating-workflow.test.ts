import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACN Weekly observations \u00b7 Time to accept a recorded contract", async () => {
  await checkWeekStays("contract-recorded-to-accepted", "recorded", "accepted");
});
