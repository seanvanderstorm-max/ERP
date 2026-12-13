import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIK Weekly outcomes \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkWeekOutcomes("source-draft-open", "draft", null);
});
