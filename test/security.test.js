import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import express from 'express';
import createHttpError from 'http-errors';
import { Types } from 'mongoose';

// Import app modules with synthetic placeholders; never connect to MongoDB or Cloudinary.
process.env.NODE_ENV = 'production';
process.env.CLOUDINARY_CLOUD_NAME = 'local-security-test';
process.env.CLOUDINARY_API_KEY = 'test-key-not-real';
process.env.CLOUDINARY_SECRET = 'test-secret-not-real';
const { createApp } = await import('../src/server.js');
const { default: errorHandler } = await import('../src/middlewares/errorHandler.js');
const { default: getMeByIdCntrl } = await import('../src/controllers/users/getMeByIdCntrl.js');
const { UsersCollection } = await import('../src/db/models/users.js');
const { SessionsCollection } = await import('../src/db/models/session.js');
const { upload, uploadAvatar, removeTemporaryUpload } = await import('../src/middlewares/upload.js');
const { validateStory } = await import('../src/middlewares/validateStory.js');
const { default: validateAvatar } = await import('../src/middlewares/validateAvatar.js');
const { createStorySchema } = await import('../src/validation/story.js');
const { UpdateUserAvatarSchema } = await import('../src/validation/UpdateUserAvatarShema.js');
const { default: setupSession } = await import('../src/services/auth/setupSession.js');
const { default: parsePaginationParams } = await import('../src/utils/parsePaginationParams.js');

let server, uploadServer, base, uploadBase;
const tempPath = new URL('../src/tmp/', import.meta.url);
let originalFiles;

before(async () => {
  originalFiles = (await fs.readdir(tempPath)).sort();
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
  const app = express();
  app.post('/story', upload.single('img'), validateStory(createStorySchema), async (req, res) => {
    await removeTemporaryUpload(req.file);
    res.json({ category: req.body.category });
  });
  app.post('/avatar', uploadAvatar.single('avatar'), validateAvatar(UpdateUserAvatarSchema), async (req, res) => {
    await removeTemporaryUpload(req.file);
    res.status(200).json({ ok: true });
  });
  app.get('/unexpected', () => { throw new Error('test-private-database-secret'); });
  app.get('/domain-error', () => { throw createHttpError(403, 'Access forbidden'); });
  app.use(errorHandler);
  uploadServer = app.listen(0, '127.0.0.1');
  await once(uploadServer, 'listening');
  uploadBase = `http://127.0.0.1:${uploadServer.address().port}`;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (uploadServer) await new Promise(resolve => uploadServer.close(resolve));
  assert.deepEqual((await fs.readdir(tempPath)).sort(), originalFiles, 'tests must leave no uploaded files');
});

test('unauthenticated requests are denied before database or upload access', async () => {
  assert.equal((await fetch(`${base}/api/users/current`)).status, 401);
  assert.equal((await fetch(`${base}/api/stories`, { method: 'POST' })).status, 401);
  assert.equal((await fetch(`${base}/`)).status, 200);
});

test('cross-user private profile access fails before any database read', async () => {
  const original = UsersCollection.findById;
  let databaseCalls = 0;
  UsersCollection.findById = () => { databaseCalls++; throw new Error('unexpected database read'); };
  try {
    let error;
    await getMeByIdCntrl({ params: { userId: new Types.ObjectId().toString() }, user: { _id: new Types.ObjectId() } }, { json: () => assert.fail('must not respond with private data') }, (err) => { error = err; });
    assert.equal(error.status, 403);
    assert.equal(databaseCalls, 0);
  } finally { UsersCollection.findById = original; }
});

test('JSON cookie query operators are rejected before any session query', async () => {
  const original = SessionsCollection.findOne;
  let databaseCalls = 0;
  SessionsCollection.findOne = () => { databaseCalls++; throw new Error('unexpected database query'); };
  try {
    const cookie = 'accessToken=' + encodeURIComponent('j:{"$ne":null}');
    const response = await fetch(`${base}/api/users/current`, { headers: { cookie } });
    assert.equal(response.status, 401);
    assert.equal(databaseCalls, 0);
  } finally { SessionsCollection.findOne = original; }
});

test('malformed refresh credentials are rejected before atomic database mutation', async () => {
  const original = SessionsCollection.findOneAndDelete;
  let databaseCalls = 0;
  SessionsCollection.findOneAndDelete = () => { databaseCalls++; throw new Error('unexpected database query'); };
  try {
    const response = await fetch(`${base}/api/auth/refresh`, { method: 'POST', headers: { cookie: 'sessionId=bad; refreshToken=' + encodeURIComponent('j:{"$ne":null}') } });
    assert.equal(response.status, 401);
    assert.equal(databaseCalls, 0);
  } finally { SessionsCollection.findOneAndDelete = original; }
});

test('validation does not echo credential values from Joi error context', async () => {
  const sensitive = 'test-secret-password';
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'not-an-email', password: { value: sensitive } }),
  });
  assert.equal(response.status, 400);
  const body = await response.text();
  assert.ok(!body.includes(sensitive));
  assert.ok(!body.includes('not-an-email'));
  const data = JSON.parse(body);
  assert.ok(data.data.errors.every(err => !Object.hasOwn(err, 'context')));
});

test('unexpected exceptions return genuine 500 without leaking error text', async () => {
  const response = await fetch(`${uploadBase}/unexpected`);
  assert.equal(response.status, 500);
  assert.ok(!(await response.text()).includes('test-private-database-secret'));
  assert.equal((await fetch(`${uploadBase}/domain-error`)).status, 403);
});

function storyForm(bytes, type = 'image/jpeg') {
  const form = new FormData();
  form.append('img', new Blob([bytes], { type }), 'untrusted-name.jpg');
  form.append('title', 'test title');
  form.append('article', 'test article');
  form.append('category', '507f1f77bcf86cd799439011');
  return form;
}

test('upload rejects unsupported MIME types before writing', async () => {
  const response = await fetch(`${uploadBase}/story`, { method: 'POST', body: storyForm('not an image', 'text/plain') });
  assert.equal(response.status, 415);
});

test('upload rejects forged image MIME signatures and cleans temporary files', async () => {
  const response = await fetch(`${uploadBase}/story`, { method: 'POST', body: storyForm('<script>test</script>') });
  assert.equal(response.status, 415);
});

test('story upload enforces the existing two MiB limit before validation', async () => {
  const response = await fetch(`${uploadBase}/story`, { method: 'POST', body: storyForm(Buffer.alloc(2 * 1024 * 1024 + 64)) });
  assert.equal(response.status, 413);
});

test('valid signature and category retain the existing request shape', async () => {
  const response = await fetch(`${uploadBase}/story`, { method: 'POST', body: storyForm(Buffer.from([0xff, 0xd8, 0xff, 0xe0])) });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).category, '507f1f77bcf86cd799439011');
});

test('avatar upload enforces its existing 500 KiB limit', async () => {
  const form = new FormData();
  form.append('avatar', new Blob([Buffer.alloc(500 * 1024 + 64)], { type: 'image/png' }), 'avatar.png');
  assert.equal((await fetch(`${uploadBase}/avatar`, { method: 'POST', body: form })).status, 413);
});

test('avatar accepts expected image metadata and signature', async () => {
  const form = new FormData();
  form.append('avatar', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' }), 'avatar.png');
  assert.equal((await fetch(`${uploadBase}/avatar`, { method: 'POST', body: form })).status, 200);
});

test('production session cookies use Secure, HttpOnly and SameSite', () => {
  const cookies = [];
  setupSession({ cookie: (name, value, options) => cookies.push({ name, options }) }, { _id: 'test', accessToken: 'test', refreshToken: 'test' });
  assert.equal(cookies.length, 3);
  for (const { options } of cookies) {
    assert.equal(options.secure, true);
    assert.equal(options.httpOnly, true);
    assert.equal(options.sameSite, 'lax');
  }
});

test('pagination rejects non-positive values and enforces a server-side maximum', () => {
  assert.deepEqual(parsePaginationParams({ page: '-2', perPage: '0' }), { page: 1, perPage: 10 });
  assert.deepEqual(parsePaginationParams({ page: '1', perPage: '500000' }), { page: 1, perPage: 100 });
});


test('story image update requires ownership before calling external upload', async () => {
  const { patchStoriesController } = await import('../src/controllers/stories/updateStoryCntrl.js');
  const { StoriesCollection } = await import('../src/db/models/stories.js');
  const { default: cloudinary } = await import('cloudinary');
  const originalExists = StoriesCollection.exists;
  const originalUpdate = StoriesCollection.findOneAndUpdate;
  const originalUpload = cloudinary.v2.uploader.upload;
  const ownerId = new Types.ObjectId(), storyId = new Types.ObjectId().toString();
  const file = new URL('synthetic-story-update.jpg', tempPath);
  const calls = [];
  let authorized = false;
  try {
    StoriesCollection.exists = async (filter) => {
      calls.push('ownership');
      assert.deepEqual(filter, { _id: storyId, ownerId });
      return authorized ? { _id: storyId } : null;
    };
    cloudinary.v2.uploader.upload = async () => {
      calls.push('external upload');
      return { secure_url: 'https://example.invalid/new-image.jpg' };
    };
    StoriesCollection.findOneAndUpdate = async (filter, payload) => {
      calls.push('update');
      assert.deepEqual(filter, { _id: storyId, ownerId });
      assert.deepEqual(payload, { title: 'Updated', img: 'https://example.invalid/new-image.jpg' });
      return { value: payload };
    };
    const req = { params: { storyId }, user: { _id: ownerId }, body: { title: 'Updated' }, file: { path: file } };
    let error;
    await fs.writeFile(file, Buffer.from([0xff, 0xd8, 0xff]));
    await patchStoriesController(req, { json: () => assert.fail('denied request must not succeed') }, (err) => { error = err; });
    assert.equal(error.status, 404);
    assert.deepEqual(calls, ['ownership']);
    await assert.rejects(fs.access(file), { code: 'ENOENT' });

    authorized = true;
    calls.length = 0;
    await fs.writeFile(file, Buffer.from([0xff, 0xd8, 0xff]));
    let response;
    await patchStoriesController(req, { json: (body) => { response = body; } }, (err) => assert.fail(err));
    assert.equal(response.status, 200);
    assert.deepEqual(calls, ['ownership', 'external upload', 'update']);
    await assert.rejects(fs.access(file), { code: 'ENOENT' });
  } finally {
    StoriesCollection.exists = originalExists;
    StoriesCollection.findOneAndUpdate = originalUpdate;
    cloudinary.v2.uploader.upload = originalUpload;
    await fs.rm(file, { force: true });
  }
});
