import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10O explainable review priority Inspection appointments cancelled before field work", async () => {
  await checkWeeklyWorksheet("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
