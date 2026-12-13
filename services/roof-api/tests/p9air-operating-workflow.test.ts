import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIR Weekly outcomes \u00b7 Cost changes returned for clarification", async () => {
  await checkWeekOutcomes("change-in-review-to-draft", "in_review", "draft");
});
