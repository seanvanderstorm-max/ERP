import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ABR Weekly observations \u00b7 Time to submit an estimate", async () => {
  await checkWeekStays("estimate-draft-to-in-review", "draft", "in_review");
});
