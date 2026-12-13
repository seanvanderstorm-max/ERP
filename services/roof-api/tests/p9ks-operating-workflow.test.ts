import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KS Time to submit daily field records", async () => {
  await checkBaseline("field-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit daily field records"});
});
