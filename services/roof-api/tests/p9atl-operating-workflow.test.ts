import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATL Record week comparison \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkRecordWeeks("punch-in-review-open", "in_review", null);
});
