import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PU Weekly comparison \u00b7 Variance explanations returned to the preparer", async () => {
  await checkOperatingWeeks("variance-in-review-to-draft", "in_review", "draft");
});
