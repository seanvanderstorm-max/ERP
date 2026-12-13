import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AJE Weekly outcomes \u00b7 Accounting handoffs returned for correction", async () => {
  await checkWeekOutcomes("package-in-review-to-draft", "in_review", "draft");
});
