import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACP Weekly observations \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkWeekStays("contract-recorded-open", "recorded", null);
});
