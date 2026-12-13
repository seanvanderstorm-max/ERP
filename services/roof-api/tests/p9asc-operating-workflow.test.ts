import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASC Record week comparison \u00b7 Time to submit a purchase order", async () => {
  await checkRecordWeeks("order-draft-to-in-review", "draft", "in_review");
});
