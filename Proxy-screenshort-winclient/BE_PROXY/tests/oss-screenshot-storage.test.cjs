const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const OSS = require('ali-oss');
const { uploadScreenshot, screenshotFiles, deleteScreenshot } = require('../src/utils/screenshotStorage');
const { S3Client, DeleteObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');

const settings = {
  SCREENSHOT_BUCKET_PROVIDER: 'oss',
  R2_PUBLIC: 'https://legacy.example/media/',
  OSS_BUCKET: 'pkone-test-screens',
  OSS_REGION: 'oss-ap-southeast-1',
  OSS_ACCESS_KEY_ID: 'fake-id',
  OSS_ACCESS_KEY_SECRET: 'fake-secret',
  R2_BUCKET: 'legacy-test-screens',
  R2_ACCOUNT_ID: 'test-account',
  R2_ACCESS_KEY: 'fake-r2-key',
  R2_SECRET_KEY: 'fake-r2-secret',
};
const previous = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
afterEach(() => {
  mock.restoreAll();
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test('upload stores an unsigned OSS reference and only the read path signs it', async () => {
  Object.assign(process.env, settings);
  const bytes = Buffer.from('fixture');
  const put = mock.method(OSS.prototype, 'put', async (key, body, options) => {
    assert.match(key, /^screens\/A%2FB\/[a-f0-9-]+\.png$/);
    assert.equal(body, bytes);
    assert.equal(options.mime, 'image/png');
  });
  const { file, key } = await uploadScreenshot({ mimetype: 'image/png', toBuffer: async () => bytes }, 'A/B');
  assert.equal(put.mock.callCount(), 1);
  assert.equal(file, key);
  assert.match(file, /^oss:screens\//);
  const files = await screenshotFiles([
    { file, thumbnail: file },
    { file: 'https://legacy.example/a.png' },
  ], value => value);
  const signed = new URL(files[0].file);
  assert.equal(signed.hostname, 'pkone-test-screens.oss-ap-southeast-1.aliyuncs.com');
  assert.equal(signed.searchParams.get('x-oss-expires'), '900');
  assert.ok(signed.searchParams.has('x-oss-signature'));
  assert.equal(files[0].thumbnail, files[0].file);
  assert.equal(files[1].file, 'https://legacy.example/a.png');
});

test('cleanup sends old and new captures to the correct provider', async () => {
  Object.assign(process.env, settings);
  const remove = mock.method(OSS.prototype, 'delete', async key => assert.equal(key, 'screens/A/new.png'));
  const legacy = mock.method(S3Client.prototype, 'send', async command => {
    assert.ok(command instanceof DeleteObjectCommand);
    assert.deepEqual(command.input, { Bucket: 'legacy-test-screens', Key: 'screens/A/old.png' });
  });
  await deleteScreenshot('oss:screens/A/new.png');
  await deleteScreenshot('screens/A/old.png');
  assert.equal(remove.mock.callCount(), 1);
  assert.equal(legacy.mock.callCount(), 1);
});

test('provider switch writes new captures to R2 while OSS links still resolve', async () => {
  Object.assign(process.env, settings, { SCREENSHOT_BUCKET_PROVIDER: 'r2' });
  const bytes = Buffer.from('fixture');
  const put = mock.method(S3Client.prototype, 'send', async command => {
    assert.ok(command instanceof PutObjectCommand);
    assert.equal(command.input.Bucket, settings.R2_BUCKET);
    assert.equal(command.input.Body, bytes);
    assert.match(command.input.Key, /^screens\/A%2FB\/[a-f0-9-]+\.png$/);
  });
  const record = await uploadScreenshot({ mimetype: 'image/png', toBuffer: async () => bytes }, 'A/B');
  assert.equal(put.mock.callCount(), 1);
  assert.match(record.file, /^https:\/\/legacy\.example\/media\/screens\/A%252FB\//);
  const files = await screenshotFiles([record, { file: 'oss:screens/A/old.png' }], url => url);
  assert.equal(files[0].file, record.file);
  assert.equal(new URL(files[1].file).searchParams.get('x-oss-expires'), '900');
});

test('unknown providers are rejected before reading the image', async () => {
  process.env.SCREENSHOT_BUCKET_PROVIDER = 'invalid';
  await assert.rejects(uploadScreenshot({
    mimetype: 'image/png',
    toBuffer: async () => assert.fail('image was read'),
  }, 'A'), /SCREENSHOT_BUCKET_PROVIDER must be oss or r2/);
});
