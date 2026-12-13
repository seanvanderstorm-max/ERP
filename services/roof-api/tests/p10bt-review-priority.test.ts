import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BT explainable review priority Unsubmitted closeout packets", async () => {
  await checkWeeklyWorksheet("closeout-draft-open", "draft", null);
});
