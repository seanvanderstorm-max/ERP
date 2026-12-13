import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LY Time to clear a variance explanation", async () => {
  await checkBaseline("variance-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to clear a variance explanation"});
});
