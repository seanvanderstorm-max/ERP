import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JD Inspection appointments cancelled before field work", async () => {
  await checkBaseline("inspection-scheduled-to-cancelled", {"from": "scheduled", "to": "cancelled", "title": "Inspection appointments cancelled before field work"});
});
