import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADV Weekly observations \u00b7 Daily reports returned to the field", async () => {
  await checkWeekStays("field-in-review-to-draft", "in_review", "draft");
});
