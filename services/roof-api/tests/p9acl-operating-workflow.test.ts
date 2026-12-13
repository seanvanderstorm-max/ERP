import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACL Weekly observations \u00b7 Sent proposals awaiting a first response", async () => {
  await checkWeekStays("delivery-sent-open", "sent", null);
});
