import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BQL Worksheet contributor search \u00b7 Unsubmitted closeout packets", async () => {
  await checkWeeklyWorksheet("closeout-draft-open", "draft", null, true, true, true);
});
