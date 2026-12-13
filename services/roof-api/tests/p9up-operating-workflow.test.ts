import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UP Target history \u00b7 Inspections with unfinished findings", async () => {
  await checkTargetHistory("inspection-in-progress-open", "in_progress", null);
});
