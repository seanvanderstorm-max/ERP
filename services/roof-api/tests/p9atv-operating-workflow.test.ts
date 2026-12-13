import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATV Record week comparison \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkRecordWeeks("source-draft-open", "draft", null);
});
