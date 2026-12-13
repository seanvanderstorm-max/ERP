import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGY Weekly outcomes \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkWeekOutcomes("issue-uncertain-open", "uncertain", null);
});
