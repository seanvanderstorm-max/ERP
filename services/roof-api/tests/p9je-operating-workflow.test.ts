import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JE Inspections with unfinished findings", async () => {
  await checkBaseline("inspection-in-progress-open", {"from": "in_progress", "to": null, "title": "Inspections with unfinished findings"});
});
