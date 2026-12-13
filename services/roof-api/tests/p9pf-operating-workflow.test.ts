import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PF Weekly comparison \u00b7 Time to submit a job-cost source", async () => {
  await checkOperatingWeeks("source-draft-to-in-review", "draft", "in_review");
});
