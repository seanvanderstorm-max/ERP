import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGL Weekly outcomes \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkWeekOutcomes("contract-accepted-open", "accepted", null);
});
