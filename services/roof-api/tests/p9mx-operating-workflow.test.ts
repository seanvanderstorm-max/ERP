import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MX Weekly comparison \u00b7 Completed inspections reopened", async () => {
  await checkOperatingWeeks("inspection-completed-to-in-progress", "completed", "in_progress");
});
