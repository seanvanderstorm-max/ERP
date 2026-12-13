import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALM Weekly record summary \u00b7 Daily field reports awaiting submission", async () => {
  await checkWeeklyRecordSummary("field-draft-open", "draft", null);
});
