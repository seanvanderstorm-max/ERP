import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJP Weekly record summary \u00b7 Prepared proposals reopened for revision", async () => {
  await checkWeeklyRecordSummary("proposal-prepared-to-draft", "prepared", "draft");
});
