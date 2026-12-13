import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGZ Weekly outcomes \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkWeekOutcomes("issue-sent-open", "sent", null);
});
