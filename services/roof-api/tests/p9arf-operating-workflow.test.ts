import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARF Record week comparison \u00b7 Prepared proposals reopened for revision", async () => {
  await checkRecordWeeks("proposal-prepared-to-draft", "prepared", "draft");
});
