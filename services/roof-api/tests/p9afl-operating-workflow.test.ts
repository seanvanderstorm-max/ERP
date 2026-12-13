import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AFL Weekly observations \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkWeekStays("package-in-review-open", "in_review", null);
});
