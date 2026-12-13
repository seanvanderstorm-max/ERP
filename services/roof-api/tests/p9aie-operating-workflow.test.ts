import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIE Weekly outcomes \u00b7 Unsubmitted closeout packets", async () => {
  await checkWeekOutcomes("closeout-draft-open", "draft", null);
});
