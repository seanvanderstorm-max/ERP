import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEG Weekly observations \u00b7 Time to assemble a job closeout", async () => {
  await checkWeekStays("closeout-draft-to-in-review", "draft", "in_review");
});
