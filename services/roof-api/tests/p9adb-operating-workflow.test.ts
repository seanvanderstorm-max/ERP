import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADB Weekly observations \u00b7 Time to record successful supplier dispatch", async () => {
  await checkWeekStays("issue-processing-to-sent", "processing", "sent");
});
