import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASM Record week comparison \u00b7 Time to verify received materials", async () => {
  await checkRecordWeeks("receipt-in-review-to-accepted", "in_review", "accepted");
});
