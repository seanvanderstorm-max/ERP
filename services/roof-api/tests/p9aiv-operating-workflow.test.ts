import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIV Weekly outcomes \u00b7 Variance explanations returned to the preparer", async () => {
  await checkWeekOutcomes("variance-in-review-to-draft", "in_review", "draft");
});
