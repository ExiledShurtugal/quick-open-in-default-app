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

test('accepts a full path written in another letter case on Windows', { skip: process.platform !== 'win32' }, () => {
  assert.equal(read(`/open/${path.join(root, 'a.png').toLowerCase()}`, root.toUpperCase())?.action, 'open');
});

test('refuses a picture on another drive or on the network', { skip: process.platform !== 'win32' }, () => {
  assert.equal(readLink({ path: '/open/D:/a.png' }, 'C:\\pictures'), undefined);
  assert.equal(readLink({ path: '/open///server/share/a.png' }, 'C:\\pictures'), undefined);
});

test('refuses the folder itself, and accepts a name that starts with two dots', () => {
  assert.equal(read('/open/.', path.resolve('pictures.png')), undefined);
  assert.equal(read('/open/..a.png').picture, path.join(root, '..a.png'));
});

test('accepts a picture when the folder is a whole drive', () => {
  const drive = path.parse(root).root;
  assert.deepEqual(read('/open/a.png', drive), { action: 'open', picture: path.join(drive, 'a.png') });
});
