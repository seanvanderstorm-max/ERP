import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHX Weekly outcomes \u00b7 Time to submit punch item evidence", async () => {
  await checkWeekOutcomes("punch-draft-to-in-review", "draft", "in_review");
});
