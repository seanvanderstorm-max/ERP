import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWX Weekly record movement \u00b7 Daily field reports awaiting submission", async () => {
  await checkRecordMovement("field-draft-open", "draft", null);
});
