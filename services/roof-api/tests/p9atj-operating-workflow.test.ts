import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATJ Record week comparison \u00b7 Time to accept punch item evidence", async () => {
  await checkRecordWeeks("punch-in-review-to-accepted", "in_review", "accepted");
});
