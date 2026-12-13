import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OP Weekly comparison \u00b7 Daily reports returned to the field", async () => {
  await checkOperatingWeeks("field-in-review-to-draft", "in_review", "draft");
});
