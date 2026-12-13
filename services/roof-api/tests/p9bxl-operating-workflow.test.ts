import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXL Records outside contributor search \u00b7 Time to submit daily field records", async () => {
  await checkWeeklyWorksheet("field-draft-to-in-review", "draft", "in_review", true, true, true, true, true);
});
