import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PK Weekly comparison \u00b7 Time to submit a job-cost allocation", async () => {
  await checkOperatingWeeks("allocation-draft-to-in-review", "draft", "in_review");
});
