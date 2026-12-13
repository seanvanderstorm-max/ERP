import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BQR Worksheet contributor search \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkWeeklyWorksheet("source-draft-open", "draft", null, true, true, true);
});
