import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JA Time from scheduling to first inspection work", async () => {
  await checkBaseline("inspection-scheduled-to-in-progress", {"from": "scheduled", "to": "in_progress", "title": "Time from scheduling to first inspection work"});
});
