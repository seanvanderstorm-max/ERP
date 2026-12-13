import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AD explainable review priority Takeoff processing failures after intake", async () => {
  await checkWeeklyWorksheet("takeoff-intake-to-failed", "intake", "failed");
});
