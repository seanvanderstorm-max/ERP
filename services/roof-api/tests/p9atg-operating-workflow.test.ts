import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATG Record week comparison \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkRecordWeeks("progress-in-review-to-draft", "in_review", "draft");
});
