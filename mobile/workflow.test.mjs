import test from 'node:test'
import assert from 'node:assert/strict'
import {day,pending,encode} from './workflow.mjs'
const note=(kind,date)=>({note_text:encode(kind,'',date,'a','agent')})
test('IST midnight',()=>assert.equal(day(0,Date.parse('2026-12-19T18:30:00Z')),'2026-12-20'))
test('completed tasks disappear',()=>assert.equal(pending([note('done',null),note('followup','2026-12-19')]).size,0))
test('new date wins',()=>assert.equal(pending([note('followup','2026-12-22'),note('followup','2026-12-19')]).get('a').dueOn,'2026-12-22'))
test('viewer cannot write',()=>assert.throws(()=>encode('done','',null,'a','viewer')))
