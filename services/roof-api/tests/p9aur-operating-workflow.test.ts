import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUR Record week comparison \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkRecordWeeks("package-in-review-open", "in_review", null);
});
