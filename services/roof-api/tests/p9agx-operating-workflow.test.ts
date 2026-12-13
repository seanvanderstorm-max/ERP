import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGX Weekly outcomes \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkWeekOutcomes("issue-processing-to-acknowledged", "processing", "acknowledged");
});
