import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATB Record week comparison \u00b7 Daily reports returned to the field", async () => {
  await checkRecordWeeks("field-in-review-to-draft", "in_review", "draft");
});
