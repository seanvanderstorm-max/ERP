import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OY Weekly comparison \u00b7 Punch evidence returned for correction", async () => {
  await checkOperatingWeeks("punch-in-review-to-draft", "in_review", "draft");
});
