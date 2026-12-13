import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BJW Saved worksheet comparison \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkWeeklyWorksheet("package-draft-open", "draft", null, true);
});
