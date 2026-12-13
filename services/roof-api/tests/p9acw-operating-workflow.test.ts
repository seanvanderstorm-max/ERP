import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACW Weekly observations \u00b7 Time to submit a purchase order", async () => {
  await checkWeekStays("order-draft-to-in-review", "draft", "in_review");
});
