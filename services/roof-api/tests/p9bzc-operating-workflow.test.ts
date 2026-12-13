import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BZC Records outside contributor search \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkWeeklyWorksheet("package-draft-open", "draft", null, true, true, true, true, true);
});
