import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGK Weekly outcomes \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkWeekOutcomes("contract-recorded-open", "recorded", null);
});
