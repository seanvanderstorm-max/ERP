import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PA Weekly comparison \u00b7 Time to assemble a job closeout", async () => {
  await checkOperatingWeeks("closeout-draft-to-in-review", "draft", "in_review");
});
