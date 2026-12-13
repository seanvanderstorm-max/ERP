import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADP Weekly observations \u00b7 Time to submit a crew plan", async () => {
  await checkWeekStays("plan-draft-to-in-review", "draft", "in_review");
});
