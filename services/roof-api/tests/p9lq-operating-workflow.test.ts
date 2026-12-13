import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LQ Time to approve cost coding", async () => {
  await checkBaseline("allocation-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to approve cost coding"});
});
