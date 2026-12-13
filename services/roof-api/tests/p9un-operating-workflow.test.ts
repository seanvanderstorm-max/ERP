import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UN Target history \u00b7 Completed inspections reopened", async () => {
  await checkTargetHistory("inspection-completed-to-in-progress", "completed", "in_progress");
});
