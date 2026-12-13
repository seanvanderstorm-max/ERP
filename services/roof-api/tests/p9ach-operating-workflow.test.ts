import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACH Weekly observations \u00b7 Time from authorization to sending", async () => {
  await checkWeekStays("delivery-authorized-to-sent", "authorized", "sent");
});
