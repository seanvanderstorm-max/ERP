import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEL Weekly observations \u00b7 Time to submit a job-cost source", async () => {
  await checkWeekStays("source-draft-to-in-review", "draft", "in_review");
});
