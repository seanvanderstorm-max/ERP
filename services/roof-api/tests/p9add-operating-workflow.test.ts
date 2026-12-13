import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADD Weekly observations \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkWeekStays("issue-uncertain-open", "uncertain", null);
});
