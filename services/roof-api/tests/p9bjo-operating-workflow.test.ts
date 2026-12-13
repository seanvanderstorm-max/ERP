import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BJO Saved worksheet comparison \u00b7 Variance explanations still in preparation", async () => {
  await checkWeeklyWorksheet("variance-draft-open", "draft", null, true);
});
