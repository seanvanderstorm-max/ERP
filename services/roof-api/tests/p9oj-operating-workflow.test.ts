import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OJ Weekly comparison \u00b7 Time to submit a crew plan", async () => {
  await checkOperatingWeeks("plan-draft-to-in-review", "draft", "in_review");
});
