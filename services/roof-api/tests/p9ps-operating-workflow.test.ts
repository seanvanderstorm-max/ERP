import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PS Weekly comparison \u00b7 Time to submit a variance explanation", async () => {
  await checkOperatingWeeks("variance-draft-to-in-review", "draft", "in_review");
});
