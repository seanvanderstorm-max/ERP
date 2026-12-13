import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATK Record week comparison \u00b7 Punch evidence returned for correction", async () => {
  await checkRecordWeeks("punch-in-review-to-draft", "in_review", "draft");
});
