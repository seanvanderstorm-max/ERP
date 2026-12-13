import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LK Time to submit a job-cost source", async () => {
  await checkBaseline("source-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit a job-cost source"});
});
