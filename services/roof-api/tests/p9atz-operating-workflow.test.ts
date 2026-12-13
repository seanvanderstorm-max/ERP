import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATZ Record week comparison \u00b7 Cost allocations awaiting approval", async () => {
  await checkRecordWeeks("allocation-in-review-open", "in_review", null);
});
