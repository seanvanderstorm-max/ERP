import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LF Time to assemble a job closeout", async () => {
  await checkBaseline("closeout-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to assemble a job closeout"});
});
