import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGC Weekly outcomes \u00b7 Time from authorization to sending", async () => {
  await checkWeekOutcomes("delivery-authorized-to-sent", "authorized", "sent");
});
