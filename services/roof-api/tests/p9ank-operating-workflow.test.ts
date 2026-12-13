import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANK Weekly record search \u00b7 Prepared proposals reopened for revision", async () => {
  await checkWeeklyRecordSearch("proposal-prepared-to-draft", "prepared", "draft");
});
