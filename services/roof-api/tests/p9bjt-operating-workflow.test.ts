import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BJT Saved worksheet comparison \u00b7 Time to assemble an accounting handoff", async () => {
  await checkWeeklyWorksheet("package-draft-to-in-review", "draft", "in_review", true);
});
