import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACQ Weekly observations \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkWeekStays("contract-accepted-open", "accepted", null);
});
