import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KX Time to submit an installed progress review", async () => {
  await checkBaseline("progress-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit an installed progress review"});
});
