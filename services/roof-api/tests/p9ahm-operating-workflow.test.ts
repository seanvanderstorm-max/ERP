import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHM Weekly outcomes \u00b7 Crew plans returned for revision", async () => {
  await checkWeekOutcomes("plan-in-review-to-draft", "in_review", "draft");
});
