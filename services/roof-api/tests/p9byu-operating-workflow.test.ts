import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BYU Records outside contributor search \u00b7 Variance explanations still in preparation", async () => {
  await checkWeeklyWorksheet("variance-draft-open", "draft", null, true, true, true, true, true);
});
