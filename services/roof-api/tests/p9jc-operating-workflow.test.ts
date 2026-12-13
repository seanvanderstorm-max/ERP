import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JC Completed inspections reopened", async () => {
  await checkBaseline("inspection-completed-to-in-progress", {"from": "completed", "to": "in_progress", "title": "Completed inspections reopened"});
});
