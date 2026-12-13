import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFT Weekly outcomes \u00b7 Proposals returned for rewriting", async () => {
  await checkWeekOutcomes("proposal-in-review-to-draft", "in_review", "draft");
});
