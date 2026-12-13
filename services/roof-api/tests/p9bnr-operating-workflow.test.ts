import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BNR Worksheet difference tracing \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkWeeklyWorksheet("package-draft-open", "draft", null, true, true);
});
