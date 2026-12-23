const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { afterEach, beforeEach, test } = require('node:test');
const { findFolders, isPicture } = require('../reviews');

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

async function topFoldersInOrder() {
  return (await findFolders(root)).map((folder) => path.relative(root, folder.path).split(path.sep)[0]);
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

test('each folder that holds pictures is listed with its own pictures', async () => {
  await save('TASK-1/a.png');
  await save('TASK-1/before/b.png');
  await save('TASK-1/before/c.png');

  const folders = (await findFolders(root)).map(({ path: folder, pictures }) => [folder, pictures]);

  assert.deepEqual(new Map(folders), new Map([
    [path.join(root, 'TASK-1'), ['a.png']],
    [path.join(root, 'TASK-1', 'before'), ['b.png', 'c.png']],
  ]));
});

test('the folders of a dated folder stay together, whatever was saved between them', async () => {
  await save('TASK-1/2026-01-02/before/a.png', 1000);
  await save('TASK-2/2026-01-02/a.png', 2000);
  await save('TASK-1/2026-01-02/after/a.png', 3000);

  assert.deepEqual(await topFoldersInOrder(), ['TASK-1', 'TASK-1', 'TASK-2']);
});

test('a dated folder is the review of every folder inside it, and any other folder is its own', async () => {
  await save('TASK-1/screenshots/2026-01-02/login/before/a.png');
  await save('TASK-1/e2e/a.png');

  const reviews = (await findFolders(root)).map(({ review }) => path.relative(root, review)).sort();

  assert.deepEqual(reviews, [path.join('TASK-1', 'e2e'), path.join('TASK-1', 'screenshots', '2026-01-02')]);
});

test('the folder with the newest picture comes first', async () => {
  await save('a-oldest/a.png', 1500);
  await save('b-newest/a.png', 3000);
  await save('b-newest/b.png', 1000);
  await save('c-old/a.png', 2000);

  assert.deepEqual(await topFoldersInOrder(), ['b-newest', 'c-old', 'a-oldest']);
});

test('leaves out files that are not pictures', async () => {
  await save('TASK-1/notes.md');

  assert.deepEqual(await findFolders(root), []);
});

for (const code of ['EPERM', 'EACCES']) {
  test(`a folder without permission (${code}) does not lose the rest`, async (t) => {
    await save('locked/a.png');
    await save('fine/a.png');
    failFor(t, 'readdir', 'locked', code);

    assert.deepEqual(await topFoldersInOrder(), ['fine']);
  });
}

test('a picture deleted during the search does not lose the rest', async (t) => {
  await save('TASK-1/deleted.png');
  await save('TASK-1/fine.png');
  failFor(t, 'stat', 'deleted.png', 'ENOENT');

  assert.deepEqual((await findFolders(root))[0].pictures, ['fine.png']);
});

test('any other error is reported', async (t) => {
  await save('TASK-1/a.png');
  failFor(t, 'stat', 'a.png', 'EIO');

  await assert.rejects(findFolders(root), { code: 'EIO' });
});

test('a main folder that does not exist is reported', async () => {
  await assert.rejects(findFolders(path.join(root, 'missing')), { code: 'ENOENT' });
});
