import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADU Weekly observations \u00b7 Time to accept crew production records", async () => {
  await checkWeekStays("field-in-review-to-accepted", "in_review", "accepted");
});
