import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGW Weekly outcomes \u00b7 Time to record successful supplier dispatch", async () => {
  await checkWeekOutcomes("issue-processing-to-sent", "processing", "sent");
});
