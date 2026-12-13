import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGG Weekly outcomes \u00b7 Sent proposals awaiting a first response", async () => {
  await checkWeekOutcomes("delivery-sent-open", "sent", null);
});
