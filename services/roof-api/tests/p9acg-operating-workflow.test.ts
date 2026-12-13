import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACG Weekly observations \u00b7 Time to authorize a prepared delivery", async () => {
  await checkWeekStays("delivery-prepared-to-authorized", "prepared", "authorized");
});
