import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGI Weekly outcomes \u00b7 Time to accept a recorded contract", async () => {
  await checkWeekOutcomes("contract-recorded-to-accepted", "recorded", "accepted");
});
