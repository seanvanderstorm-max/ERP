import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KE Time to submit a material receipt", async () => {
  await checkBaseline("receipt-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit a material receipt"});
});
