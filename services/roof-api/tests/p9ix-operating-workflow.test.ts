import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9IX Proposals returned for rewriting", async () => {
  await checkBaseline("proposal-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Proposals returned for rewriting"});
});
