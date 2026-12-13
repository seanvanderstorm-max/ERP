import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASY Record week comparison \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkRecordWeeks("plan-in-review-open", "in_review", null);
});
