import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LP Time to submit a job-cost allocation", async () => {
  await checkBaseline("allocation-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit a job-cost allocation"});
});
