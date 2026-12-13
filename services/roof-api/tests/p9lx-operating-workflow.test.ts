import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LX Time to submit a variance explanation", async () => {
  await checkBaseline("variance-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit a variance explanation"});
});
