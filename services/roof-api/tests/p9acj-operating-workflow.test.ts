import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACJ Weekly observations \u00b7 Time from proposal view to signature", async () => {
  await checkWeekStays("delivery-viewed-to-executed", "viewed", "executed");
});
