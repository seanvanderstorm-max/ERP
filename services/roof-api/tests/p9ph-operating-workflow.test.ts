import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PH Weekly comparison \u00b7 Job-cost sources returned for correction", async () => {
  await checkOperatingWeeks("source-in-review-to-draft", "in_review", "draft");
});
