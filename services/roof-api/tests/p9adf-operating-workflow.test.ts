import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADF Weekly observations \u00b7 Time to submit a material receipt", async () => {
  await checkWeekStays("receipt-draft-to-in-review", "draft", "in_review");
});
