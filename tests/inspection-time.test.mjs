import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveInspectionTime,inspectionLocalTime} from '../src/lib/inspection-time.mjs';
test('inspection schedule converts Texas local time using the selected IANA zone',()=>{
 assert.equal(resolveInspectionTime('2026-10-20T10:00','America/Chicago'),'2026-10-20T15:00:00.000Z');
 assert.equal(resolveInspectionTime('2026-01-20T10:00','America/Chicago'),'2026-01-20T16:00:00.000Z');
 assert.equal(resolveInspectionTime('2026-10-20T10:00','America/Denver'),'2026-10-20T16:00:00.000Z');
 assert.equal(inspectionLocalTime('2026-10-20T15:00:00Z','America/Chicago'),'2026-10-20T10:00');
});
test('nonexistent and repeated local times require correction or explicit occurrence',()=>{
 assert.throws(()=>resolveInspectionTime('2026-03-08T02:30','America/Chicago'),/does not exist/);
 assert.throws(()=>resolveInspectionTime('2026-11-01T01:30','America/Chicago'),/occurs twice/);
 assert.equal(resolveInspectionTime('2026-11-01T01:30','America/Chicago','earlier'),'2026-11-01T06:30:00.000Z');
 assert.equal(resolveInspectionTime('2026-11-01T01:30','America/Chicago','later'),'2026-11-01T07:30:00.000Z');
 for(const input of ['2026-02-30T10:00','2026-13-01T10:00','2026-10-20T25:00','bad'])assert.throws(()=>resolveInspectionTime(input,'America/Chicago'));
 assert.throws(()=>resolveInspectionTime('2026-10-20T10:00','invalid/zone'));
});
