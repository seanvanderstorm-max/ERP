import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALJ Weekly record summary \u00b7 Time to submit daily field records", async () => {
  await checkWeeklyRecordSummary("field-draft-to-in-review", "draft", "in_review");
});
