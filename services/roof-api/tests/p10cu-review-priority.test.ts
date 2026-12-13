import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CU explainable review priority Accounting handoffs awaiting submission", async () => {
  await checkWeeklyWorksheet("package-draft-open", "draft", null);
});
