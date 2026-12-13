import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BFG Reconciliation worksheet \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkWeeklyWorksheet("source-draft-open", "draft", null);
});
