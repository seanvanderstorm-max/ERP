import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEQ Weekly observations \u00b7 Time to submit a job-cost allocation", async () => {
  await checkWeekStays("allocation-draft-to-in-review", "draft", "in_review");
});
