import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JB Time from first field findings to completion", async () => {
  await checkBaseline("inspection-in-progress-to-completed", {"from": "in_progress", "to": "completed", "title": "Time from first field findings to completion"});
});
