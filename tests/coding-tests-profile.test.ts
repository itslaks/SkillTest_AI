import test from 'node:test'
import assert from 'node:assert/strict'

import {
  exactIlikePattern,
  mapTmsRoleToStRole,
  placeholderEmail,
  planStProfileReconcile,
  splitFullName,
} from '../lib/coding-test-profile.ts'

test('mapTmsRoleToStRole maps training staff to reviewer and everyone else to candidate', () => {
  assert.equal(mapTmsRoleToStRole('admin'), 'admin')
  assert.equal(mapTmsRoleToStRole('trainer'), 'reviewer')
  assert.equal(mapTmsRoleToStRole('manager'), 'reviewer')
  assert.equal(mapTmsRoleToStRole('training_coordinator'), 'reviewer')
  assert.equal(mapTmsRoleToStRole('employee'), 'candidate')
  assert.equal(mapTmsRoleToStRole(null), 'candidate')
})

test('planStProfileReconcile reuses a matching auth id', () => {
  assert.deepEqual(planStProfileReconcile({ id: 'auth-1' }, null, 'auth-1'), { action: 'reuse' })
  assert.deepEqual(planStProfileReconcile(null, { id: 'auth-1' }, 'auth-1'), { action: 'reuse' })
})

test('planStProfileReconcile inserts when no skilltest profile exists', () => {
  assert.deepEqual(planStProfileReconcile(null, null, 'auth-1'), { action: 'insert' })
})

test('planStProfileReconcile repoints an email stored under a different id', () => {
  assert.deepEqual(
    planStProfileReconcile(null, { id: 'random-uuid' }, 'auth-1'),
    { action: 'repoint', oldId: 'random-uuid' },
  )
})

test('splitFullName and placeholderEmail keep profile rows insertable', () => {
  assert.deepEqual(splitFullName('Harish Kumar', 'harish@example.com'), {
    firstName: 'Harish',
    lastName: 'Kumar',
  })
  assert.deepEqual(splitFullName('', 'harish@example.com'), {
    firstName: 'harish',
    lastName: '',
  })
  assert.equal(placeholderEmail('old-id'), 'migrated+old-id@st.local')
  assert.equal(exactIlikePattern('ada_lovelace@example.com'), 'ada\\_lovelace@example.com')
})
