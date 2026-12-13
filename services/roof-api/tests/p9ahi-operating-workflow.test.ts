import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHI Weekly outcomes \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkWeekOutcomes("case-accepted-open", "accepted", null);
});
