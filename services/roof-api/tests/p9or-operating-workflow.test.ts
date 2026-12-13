import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OR Weekly comparison \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkOperatingWeeks("field-in-review-open", "in_review", null);
});
