const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const mongoose = require('mongoose');
const { rolloutOptions, runStartupTasks } = require('../src/utils/safeRollout');
const readinessRoutes = require('../src/routes/readiness.route').default;
afterEach(() => mock.restoreAll());

test('safe candidate cannot build indexes, create collections, bootstrap accounts or run duplicate jobs', async () => {
  const options = rolloutOptions({ SAFE_ROLLOUT: 'true' });
  assert.equal(options.mongo.autoIndex, false);
  assert.equal(options.mongo.autoCreate, false);
  await runStartupTasks(options, () => assert.fail('bootstrap'), () => assert.fail('cron'));
});

test('normal startup retains existing startup behavior', async () => {
  const calls = [];
  await runStartupTasks(rolloutOptions({}), async () => { calls.push('admin'); }, () => { calls.push('cron'); });
  assert.deepEqual(calls, ['admin', 'cron']);
});

test('readiness is 503 while Mongo is disconnected and 200 only after successful ping', async () => {
  const app = Fastify();
  const saved = { readyState: mongoose.connection.readyState, db: mongoose.connection.db };
  await app.register(readinessRoutes);
  try {
    mongoose.connection.readyState = 0;
    assert.equal((await app.inject('/health/ready')).statusCode, 503);
    mongoose.connection.readyState = 1;
    mongoose.connection.db = { command: async () => { throw new Error('private connection string'); } };
    const failed = await app.inject('/health/ready');
    assert.equal(failed.statusCode, 503);
    assert.equal(failed.body.includes('private'), false);
    mongoose.connection.db = { command: async command => { assert.deepEqual(command, { ping: 1 }); return { ok: 1 }; } };
    assert.equal((await app.inject('/health/ready')).statusCode, 200);
  } finally {
    mongoose.connection.readyState = saved.readyState;
    mongoose.connection.db = saved.db;
    await app.close();
  }
});
