import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARD Record week comparison \u00b7 Time to clear a proposal for delivery", async () => {
  await checkRecordWeeks("proposal-in-review-to-prepared", "in_review", "prepared");
});
