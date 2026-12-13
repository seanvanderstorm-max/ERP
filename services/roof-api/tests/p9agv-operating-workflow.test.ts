import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGV Weekly outcomes \u00b7 Time to queue an authorized supplier order", async () => {
  await checkWeekOutcomes("issue-authorized-to-queued", "authorized", "queued");
});
