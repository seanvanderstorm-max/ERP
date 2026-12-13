import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AJF Weekly outcomes \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkWeekOutcomes("package-draft-open", "draft", null);
});
