import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OU Weekly comparison \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkOperatingWeeks("progress-in-review-to-draft", "in_review", "draft");
});
