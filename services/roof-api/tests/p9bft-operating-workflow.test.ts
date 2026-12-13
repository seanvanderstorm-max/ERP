import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BFT Reconciliation worksheet \u00b7 Variance explanations still in preparation", async () => {
  await checkWeeklyWorksheet("variance-draft-open", "draft", null);
});
