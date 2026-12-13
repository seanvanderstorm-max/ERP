import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFU Weekly outcomes \u00b7 Prepared proposals reopened for revision", async () => {
  await checkWeekOutcomes("proposal-prepared-to-draft", "prepared", "draft");
});
