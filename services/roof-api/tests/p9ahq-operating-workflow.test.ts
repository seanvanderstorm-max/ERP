import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHQ Weekly outcomes \u00b7 Daily reports returned to the field", async () => {
  await checkWeekOutcomes("field-in-review-to-draft", "in_review", "draft");
});
