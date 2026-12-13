import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PC Weekly comparison \u00b7 Closeout packets returned for missing support", async () => {
  await checkOperatingWeeks("closeout-in-review-to-draft", "in_review", "draft");
});
