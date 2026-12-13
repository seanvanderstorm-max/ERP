import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGD Weekly outcomes \u00b7 Time to first recorded proposal view", async () => {
  await checkWeekOutcomes("delivery-sent-to-viewed", "sent", "viewed");
});
