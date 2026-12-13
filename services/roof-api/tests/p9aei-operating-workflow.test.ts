import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEI Weekly observations \u00b7 Closeout packets returned for missing support", async () => {
  await checkWeekStays("closeout-in-review-to-draft", "in_review", "draft");
});
