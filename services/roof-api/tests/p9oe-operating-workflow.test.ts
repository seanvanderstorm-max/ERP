import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OE Weekly comparison \u00b7 Time to submit a supplier discrepancy", async () => {
  await checkOperatingWeeks("case-draft-to-in-review", "draft", "in_review");
});
