import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACO Weekly observations \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkWeekStays("contract-accepted-to-converted", "accepted", "converted");
});
