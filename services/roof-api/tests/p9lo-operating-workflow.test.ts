import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LO Job-cost evidence awaiting submission", async () => {
  await checkBaseline("source-draft-open", {"from": "draft", "to": null, "title": "Job-cost evidence awaiting submission"});
});
