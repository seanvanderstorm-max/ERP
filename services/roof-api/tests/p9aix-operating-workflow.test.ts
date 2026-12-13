import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIX Weekly outcomes \u00b7 Variance explanations still in preparation", async () => {
  await checkWeekOutcomes("variance-draft-open", "draft", null);
});
