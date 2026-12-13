import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NZ Weekly comparison \u00b7 Time to submit a material receipt", async () => {
  await checkOperatingWeeks("receipt-draft-to-in-review", "draft", "in_review");
});
