import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';

// Only the explicitly disposable loopback test database is allowed. No real
// application connection string is read or accepted by this test.
const TEST_URI = 'mongodb://127.0.0.1:27017/dot_security_test';
const enabled = process.env.TEST_MONGO_URI === TEST_URI;
if (process.env.TEST_MONGO_URI && !enabled) throw new Error('Refusing non-local integration database');

function cookies(response) {
  return response.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
}

test('Mongo integration: login, ownership and refresh replay protection', { skip: !enabled }, async () => {
  process.env.NODE_ENV = 'production';
  process.env.CLOUDINARY_CLOUD_NAME = 'local-security-test';
  process.env.CLOUDINARY_API_KEY = 'test-key-not-real';
  process.env.CLOUDINARY_SECRET = 'test-secret-not-real';
  await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 5000 });
  let server;
  try {
    const { createApp } = await import('../src/server.js');
    const { UsersCollection } = await import('../src/db/models/users.js');
    const { StoriesCollection } = await import('../src/db/models/stories.js');
    const { SessionsCollection } = await import('../src/db/models/session.js');
    await UsersCollection.init();
    server = createApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const request = (path, method, data, cookie) => fetch(`${base}${path}`, {
      method,
      headers: { ...(data === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}) },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
    const secret = 'SyntheticPassword!123';
    const registerA = await request('/auth/register', 'POST', { name: 'Test A', email: `a-${randomUUID()}@example.com`, password: secret });
    const registerB = await request('/auth/register', 'POST', { name: 'Test B', email: `b-${randomUUID()}@example.com`, password: secret });
    assert.equal(registerA.status, 201);
    assert.equal(registerB.status, 201);
    const authA = cookies(registerA), authB = cookies(registerB);
    const a = (await registerA.json()).data, b = (await registerB.json()).data;
    assert.ok(!('password' in a) && !('password' in b));
    const currentA = await request('/users/current', 'GET', undefined, authA);
    assert.equal(currentA.status, 200);
    assert.equal((await currentA.json()).data._id, a._id);
    assert.equal((await request(`/users/me/${b._id}`, 'GET', undefined, authA)).status, 403);
    assert.equal((await request(`/users/me/${a._id}?storiesType=saved`, 'GET', undefined, authA)).status, 200);
    const badLogin = await request('/auth/login', 'POST', { email: a.email, password: 'wrong-password' });
    const unknownLogin = await request('/auth/login', 'POST', { email: 'unknown@example.com', password: 'wrong-password' });
    assert.equal(badLogin.status, 401);
    assert.equal(unknownLogin.status, 401);
    const category = new mongoose.Types.ObjectId();
    const story = await StoriesCollection.create({ title: 'Original', article: 'Synthetic story', img: 'https://example.invalid/a.jpg', category, ownerId: b._id, date: new Date() });
    assert.equal((await request(`/stories/${story._id}`, 'PATCH', { title: 'Unauthorized', category: String(category) }, authA)).status, 404);
    assert.equal((await StoriesCollection.findById(story._id)).title, 'Original');
    assert.equal((await request(`/stories/${story._id}`, 'PATCH', { title: 'Updated', category: String(category) }, authB)).status, 200);
    assert.equal((await StoriesCollection.findById(story._id)).title, 'Updated');
    const refresh = await Promise.all([
      request('/auth/refresh', 'POST', undefined, authA),
      request('/auth/refresh', 'POST', undefined, authA),
    ]);
    assert.deepEqual(refresh.map(r => r.status).sort(), [200, 401]);
    assert.equal(await SessionsCollection.countDocuments({ userId: a._id }), 1);
    assert.equal((await request('/users/current', 'GET', undefined, authA)).status, 401);
    const refreshedCookie = cookies(refresh.find(r => r.status === 200));
    assert.equal((await request('/users/current', 'GET', undefined, refreshedCookie)).status, 200);
    const victimSession = await SessionsCollection.findOne({ userId: b._id });
    const attackerSession = await SessionsCollection.findOne({ userId: a._id });
    const forgedLogout = `sessionId=${victimSession._id}; refreshToken=${encodeURIComponent(attackerSession.refreshToken)}`;
    assert.equal((await request('/auth/logout', 'POST', undefined, forgedLogout)).status, 204);
    assert.equal(await SessionsCollection.countDocuments({ userId: b._id }), 1);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    // The connection is always the guarded, disposable loopback CI database.
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
