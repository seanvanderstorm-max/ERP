import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARY Record week comparison \u00b7 Time to verify extracted quantities", async () => {
  await checkRecordWeeks("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
