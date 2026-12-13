import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LL Time to verify a job-cost source", async () => {
  await checkBaseline("source-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to verify a job-cost source"});
});
