import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXO Records outside contributor search \u00b7 Daily field reports awaiting submission", async () => {
  await checkWeeklyWorksheet("field-draft-open", "draft", null, true, true, true, true, true);
});
