import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AM explainable review priority Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkWeeklyWorksheet("issue-processing-to-acknowledged", "processing", "acknowledged");
});
