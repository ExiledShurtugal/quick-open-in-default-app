const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { isOurLink, readLink } = require('../links');

const root = path.resolve('pictures');
const read = (linkPath, rootFolder = root) => readLink({ path: linkPath }, rootFolder);

test('only links to quick-open.invalid are ours', () => {
  assert.equal(isOurLink({ authority: 'quick-open.invalid' }), true);
  assert.equal(isOurLink({ authority: 'example.com' }), false);
  assert.equal(isOurLink({ authority: 'quick-open.invalid.example.com' }), false);
});

for (const action of ['open', 'copy', 'folder']) {
  test(`accepts "${action}" on a picture inside the folder`, () => {
    assert.deepEqual(read(`/${action}/review/a b.png`), { action, picture: path.join(root, 'review', 'a b.png') });
  });
}

test('refuses an unknown action, or a link with no picture', () => {
  assert.equal(read('/delete/a.png'), undefined);
  assert.equal(read('/open/'), undefined);
  assert.equal(read('/'), undefined);
});

test('refuses a file that is not a picture', () => {
  assert.equal(read('/open/a.exe'), undefined);
  assert.equal(read('/open/a.png.exe'), undefined);
});

test('refuses a picture outside the folder', () => {
  assert.equal(read('/open/../a.png'), undefined);
  assert.equal(read('/open/review/../../a.png'), undefined);
  assert.equal(read(`/open/${path.resolve('elsewhere', 'a.png')}`), undefined);
});

test('refuses a picture in a neighbour folder whose name starts the same', () => {
  assert.equal(read('/open/../pictures-old/a.png'), undefined);
});

test('accepts a picture when the folder is a whole drive', () => {
  const drive = path.parse(root).root;
  assert.deepEqual(read('/open/a.png', drive), { action: 'open', picture: path.join(drive, 'a.png') });
});
