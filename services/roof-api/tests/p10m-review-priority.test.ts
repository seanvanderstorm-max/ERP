import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10M explainable review priority Time from first field findings to completion", async () => {
  await checkWeeklyWorksheet("inspection-in-progress-to-completed", "in_progress", "completed");
});
