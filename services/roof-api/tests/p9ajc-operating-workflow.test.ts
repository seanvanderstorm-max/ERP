import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AJC Weekly outcomes \u00b7 Time to assemble an accounting handoff", async () => {
  await checkWeekOutcomes("package-draft-to-in-review", "draft", "in_review");
});
