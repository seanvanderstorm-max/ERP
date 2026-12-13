import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LB Time to submit punch item evidence", async () => {
  await checkBaseline("punch-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit punch item evidence"});
});
