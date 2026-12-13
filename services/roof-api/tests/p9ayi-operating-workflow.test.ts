import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYI Weekly record movement \u00b7 Time to assemble an accounting handoff", async () => {
  await checkRecordMovement("package-draft-to-in-review", "draft", "in_review");
});
