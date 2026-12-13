import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PX Weekly comparison \u00b7 Time to submit an invoice match", async () => {
  await checkOperatingWeeks("match-draft-to-in-review", "draft", "in_review");
});
