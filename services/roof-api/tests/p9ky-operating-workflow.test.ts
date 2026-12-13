import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KY Time to verify installed progress", async () => {
  await checkBaseline("progress-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to verify installed progress"});
});
