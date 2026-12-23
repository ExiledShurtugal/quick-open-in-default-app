const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { afterEach, beforeEach, test } = require('node:test');
const { findReviews, isPicture } = require('../reviews');

let root;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-open-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function save(file, savedAt = 1000) {
  const fullPath = path.join(root, file);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, '');
  await fs.utimes(fullPath, savedAt, savedAt);
}

function failFor(t, method, name, code) {
  const original = fs[method];
  t.mock.method(fs, method, (target, ...rest) =>
    path.basename(target) === name
      ? Promise.reject(Object.assign(new Error(code), { code }))
      : original(target, ...rest)
  );
}

test('knows a picture by its extension, in any case', () => {
  for (const name of ['a.png', 'a.jpg', 'a.jpeg', 'a.gif', 'a.webp', 'A.PNG']) {
    assert.equal(isPicture(name), true, name);
  }
  for (const name of ['a.txt', 'png', 'a.png.txt']) {
    assert.equal(isPicture(name), false, name);
  }
});

test('a dated folder is one review, with the pictures of every folder inside it', async () => {
  await save('TASK-1/2026-01-02_1000_abc/before/a.png');
  await save('TASK-1/2026-01-02_1000_abc/after/a.png');

  const [review, ...others] = await findReviews(root);

  assert.equal(others.length, 0);
  assert.equal(review.folder, path.join(root, 'TASK-1', '2026-01-02_1000_abc'));
  assert.deepEqual(review.pictures.sort(), [path.join('after', 'a.png'), path.join('before', 'a.png')]);
});

test('without a date, each folder that holds pictures is a review', async () => {
  await save('TASK-1/before/a.png');
  await save('TASK-1/after/a.png');

  const folders = (await findReviews(root)).map(({ folder }) => folder).sort();

  assert.deepEqual(folders, [path.join(root, 'TASK-1', 'after'), path.join(root, 'TASK-1', 'before')]);
});

test('a review is named after the first folder, with the last one as detail', async () => {
  await save('TASK-1/screenshots/2026-01-02/a.png');

  const [{ name, detail }] = await findReviews(root);

  assert.deepEqual({ name, detail }, { name: 'TASK-1', detail: '2026-01-02' });
});

test('pictures directly in the main folder are named after it', async () => {
  await save('a.png');

  const [{ name, detail }] = await findReviews(root);

  assert.deepEqual({ name, detail }, { name: path.basename(root), detail: '' });
});

test('the review with the newest picture comes first', async () => {
  await save('old/a.png', 2000);
  await save('newest/a.png', 3000);
  await save('newest/b.png', 1000);
  await save('oldest/a.png', 1500);

  assert.deepEqual((await findReviews(root)).map(({ name }) => name), ['newest', 'old', 'oldest']);
});

test('leaves out files that are not pictures', async () => {
  await save('TASK-1/notes.md');

  assert.deepEqual(await findReviews(root), []);
});

test('a folder without permission does not lose the rest', async (t) => {
  await save('locked/a.png');
  await save('fine/a.png');
  failFor(t, 'readdir', 'locked', 'EPERM');

  assert.deepEqual((await findReviews(root)).map(({ name }) => name), ['fine']);
});

test('a picture deleted during the search does not lose the rest', async (t) => {
  await save('TASK-1/deleted.png');
  await save('TASK-1/fine.png');
  failFor(t, 'stat', 'deleted.png', 'ENOENT');

  assert.deepEqual((await findReviews(root))[0].pictures, ['fine.png']);
});

test('any other error is reported', async (t) => {
  await save('TASK-1/a.png');
  failFor(t, 'stat', 'a.png', 'EIO');

  await assert.rejects(findReviews(root), { code: 'EIO' });
});

test('a main folder that does not exist is reported', async () => {
  await assert.rejects(findReviews(path.join(root, 'missing')), { code: 'ENOENT' });
});
