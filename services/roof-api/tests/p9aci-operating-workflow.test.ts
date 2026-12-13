import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACI Weekly observations \u00b7 Time to first recorded proposal view", async () => {
  await checkWeekStays("delivery-sent-to-viewed", "sent", "viewed");
});
