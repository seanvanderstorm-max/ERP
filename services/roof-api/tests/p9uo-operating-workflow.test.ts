import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UO Target history \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkTargetHistory("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
