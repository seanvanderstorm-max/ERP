import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADA Weekly observations \u00b7 Time to queue an authorized supplier order", async () => {
  await checkWeekStays("issue-authorized-to-queued", "authorized", "queued");
});
