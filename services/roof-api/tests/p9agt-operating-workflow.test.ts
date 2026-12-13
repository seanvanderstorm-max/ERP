import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGT Weekly outcomes \u00b7 Purchase orders returned for correction", async () => {
  await checkWeekOutcomes("order-in-review-to-draft", "in_review", "draft");
});
