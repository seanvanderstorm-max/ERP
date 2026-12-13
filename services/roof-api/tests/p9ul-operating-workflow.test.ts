import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UL Target history \u00b7 Time from scheduling to first inspection work", async () => {
  await checkTargetHistory("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
