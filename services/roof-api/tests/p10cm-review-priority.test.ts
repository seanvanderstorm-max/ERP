import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CM explainable review priority Variance explanations still in preparation", async () => {
  await checkWeeklyWorksheet("variance-draft-open", "draft", null);
});
