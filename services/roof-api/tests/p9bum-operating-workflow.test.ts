import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BUM Matching contributor subtotal \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkWeeklyWorksheet("source-draft-open", "draft", null, true, true, true, true);
});
