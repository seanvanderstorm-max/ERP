import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BG explainable review priority Daily field reports awaiting submission", async () => {
  await checkWeeklyWorksheet("field-draft-open", "draft", null);
});
