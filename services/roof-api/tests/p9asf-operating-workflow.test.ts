import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASF Record week comparison \u00b7 Purchase orders waiting for review", async () => {
  await checkRecordWeeks("order-in-review-open", "in_review", null);
});
