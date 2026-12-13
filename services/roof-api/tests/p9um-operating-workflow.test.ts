import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UM Target history \u00b7 Time from first field findings to completion", async () => {
  await checkTargetHistory("inspection-in-progress-to-completed", "in_progress", "completed");
});
