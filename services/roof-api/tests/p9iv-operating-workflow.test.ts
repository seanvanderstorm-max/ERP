import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9IV Time to prepare a proposal for review", async () => {
  await checkBaseline("proposal-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to prepare a proposal for review"});
});
