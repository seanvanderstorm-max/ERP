import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9IQ Time to submit an estimate", async () => {
  await checkBaseline("estimate-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit an estimate"});
});
