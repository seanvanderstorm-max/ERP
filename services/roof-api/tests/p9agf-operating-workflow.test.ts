import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGF Weekly outcomes \u00b7 Viewed proposals declined", async () => {
  await checkWeekOutcomes("delivery-viewed-to-declined", "viewed", "declined");
});
