import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHH Weekly outcomes \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkWeekOutcomes("case-accepted-to-resolved", "accepted", "resolved");
});
