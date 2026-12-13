import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGJ Weekly outcomes \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkWeekOutcomes("contract-accepted-to-converted", "accepted", "converted");
});
