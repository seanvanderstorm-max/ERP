import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AID Weekly outcomes \u00b7 Closeout packets returned for missing support", async () => {
  await checkWeekOutcomes("closeout-in-review-to-draft", "in_review", "draft");
});
