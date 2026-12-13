import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WZ Target history \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkTargetHistory("source-draft-open", "draft", null);
});
