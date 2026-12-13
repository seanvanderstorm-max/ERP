import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFQ Weekly outcomes \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkWeekOutcomes("estimate-draft-open", "draft", null);
});
