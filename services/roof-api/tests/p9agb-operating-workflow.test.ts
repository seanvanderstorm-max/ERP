import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGB Weekly outcomes \u00b7 Time to authorize a prepared delivery", async () => {
  await checkWeekOutcomes("delivery-prepared-to-authorized", "prepared", "authorized");
});
