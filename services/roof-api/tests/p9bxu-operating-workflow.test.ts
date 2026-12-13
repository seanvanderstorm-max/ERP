import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXU Records outside contributor search \u00b7 Time to submit punch item evidence", async () => {
  await checkWeeklyWorksheet("punch-draft-to-in-review", "draft", "in_review", true, true, true, true, true);
});
