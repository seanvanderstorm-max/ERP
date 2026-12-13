import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LG Time to accept a job closeout packet", async () => {
  await checkBaseline("closeout-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to accept a job closeout packet"});
});
