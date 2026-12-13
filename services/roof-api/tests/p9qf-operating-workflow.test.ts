import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9QF Weekly comparison \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkOperatingWeeks("package-in-review-open", "in_review", null);
});
