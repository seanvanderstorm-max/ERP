import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASX Record week comparison \u00b7 Crew plans returned for revision", async () => {
  await checkRecordWeeks("plan-in-review-to-draft", "in_review", "draft");
});
