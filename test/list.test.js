const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { buildTree, listRows } = require('../list');

const root = path.resolve('pictures');
const at = (name) => path.join(root, ...name.split('/'));

// "TASK-1/run/before: a.png b.png" is one folder as the search for pictures returns it.
function treeOf(...folders) {
  return buildTree(root, folders.map((text) => {
    const [folder, pictures, review = folder] = text.split(/: | in /);
    return { path: at(folder), review: at(review), pictures: pictures.split(' ') };
  }));
}

function shown(tree, text) {
  return listRows(tree, text).map(({ label }) => label
    .replaceAll('$(blank) ', '  ').replace('$(folder-opened)', 'IN').replace('$(folder)', '>').replace('$(file-media) ', '')
    .replaceAll(path.sep, '/'));
}

const tickets = () => treeOf(
  'TASK-1200/shots/2026-01-02/login/after: a.png in TASK-1200/shots/2026-01-02',
  'TASK-1200/shots/2026-01-02/login/before: a.png b.png in TASK-1200/shots/2026-01-02',
  'TASK-1300/2026-01-01: before.png',
  'TASK-1200/e2e: c.png',
);

test('starts with the first folders, inside the main one', () => {
  assert.deepEqual(shown(tickets(), ''), ['IN Open the main folder', '  > TASK-1200', '  > TASK-1300']);
});

test('one matching folder shows alone, with only what is directly inside it', () => {
  assert.deepEqual(shown(tickets(), 'Task 1200'), ['IN TASK-1200', '  > shots/2026-01-02', '  > e2e']);
});

test('several matching folders show without their contents', () => {
  assert.deepEqual(shown(tickets(), 'task'), ['> TASK-1200', '> TASK-1300']);
});

test('the path of a folder shows what is directly inside it, with either slash and in any case', () => {
  const inside = ['IN TASK-1200/shots/2026-01-02/login/before', '  a.png', '  b.png'];

  assert.deepEqual(shown(tickets(), ['TASK-1200', 'shots', '2026-01-02', 'login', 'before', ''].join(path.sep)), inside);
  assert.deepEqual(shown(tickets(), 'task-1200/shots/2026-01-02/login/before/'), inside);
});

test('words after a path only look inside that folder', () => {
  assert.deepEqual(shown(tickets(), 'TASK-1200/shots/2026-01-02/login/before/B.png'), ['IN TASK-1200/shots/2026-01-02/login/before', '  b.png']);
  assert.deepEqual(shown(tickets(), 'TASK-1200/before'), [
    'IN TASK-1200', '  > shots/2026-01-02', '    > login/before', '      a.png', '      b.png',
  ]);
  assert.deepEqual(shown(tickets(), 'TASK-1300/a.png'), []);
});

test('words that match nothing at this level are looked for below, and shown under their folders', () => {
  assert.deepEqual(shown(tickets(), 'before'), [
    '> TASK-1200', '  > shots/2026-01-02', '    > login/before', '      a.png', '      b.png',
    '> TASK-1300', '  > 2026-01-01', '    before.png',
  ]);
  assert.deepEqual(shown(tickets(), '1200  before').slice(0, 3), ['> TASK-1200', '  > shots/2026-01-02', '    > login/before']);
  assert.deepEqual(shown(tickets(), '1300 before'), ['> TASK-1300', '  > 2026-01-01', '    before.png']);
  assert.deepEqual(shown(tickets(), 'nothing'), []);
});

test('the name of the main folder, or of a place above it, matches nothing', () => {
  assert.deepEqual(shown(tickets(), 'pictures'), []);
});

test('a folder whose name begins with the name of another is still reached', () => {
  assert.deepEqual(shown(treeOf('TASK-1: a.png', 'TASK-12: b.png'), 'TASK-12/'), ['IN TASK-12', '  b.png']);
});

test('tells the rows that match from the folders above them', () => {
  assert.deepEqual(listRows(tickets(), '1200 before').map((row) => row.isMatch), [false, false, true, true, true]);
  assert.deepEqual(listRows(tickets(), 'TASK-1200/').map((row) => row.isMatch), [false, true, true]);
  assert.deepEqual(listRows(tickets(), '').map((row) => row.isMatch), [false, true, true]);
});

test('a folder leads to its contents, and the open folder and the pictures to the disk', () => {
  const [main, ticket] = listRows(tickets(), '');
  assert.equal(main.target, root);
  assert.equal(ticket.goTo, `TASK-1200${path.sep}`);

  const [opened, picture] = listRows(tickets(), 'TASK-1200/e2e/');
  assert.equal(opened.target, at('TASK-1200/e2e'));
  assert.equal(opened.description, 'open this folder');
  assert.equal(picture.target, at('TASK-1200/e2e/c.png'));
});

test('every folder can be reached by going into the ones above it', () => {
  const tree = treeOf('A/x/y: 1.png', 'A/x: 2.png', 'A/x/y/z/w: 3.png', '2026-01-01/in: 4.png in 2026-01-01', '2026-01-01: 5.png');
  const reached = [];
  const goInto = (text) => {
    for (const row of listRows(tree, text)) {
      if (row.goTo) goInto(row.goTo);
      else if (row.target.endsWith('.png')) reached.push(row.target);
    }
  };

  goInto('');

  assert.deepEqual(reached.sort(), ['A/x/y/1.png', 'A/x/2.png', 'A/x/y/z/w/3.png', '2026-01-01/in/4.png', '2026-01-01/5.png'].map(at).sort());
  assert.deepEqual(shown(tree, 'A/x/'), ['IN A/x', '  > y', '  2.png']);
});

test('a full name shows only the folder that has it, not the longer names', () => {
  const tree = treeOf('Trip 10: b.png', 'Trip 1: a.png');

  assert.deepEqual(shown(tree, 'trip 1'), ['IN Trip 1', '  a.png']);
  assert.deepEqual(shown(tree, 'trip 1 '), ['IN Trip 1', '  a.png']);
  assert.deepEqual(shown(treeOf('Trip 1: a.png', 'Trip 10: b.png'), 'TRIP 10/'), ['IN Trip 10', '  b.png']);
  assert.deepEqual(shown(tree, 'trip'), ['> Trip 10', '> Trip 1']);
});

test('finds a name with accents however the disk stores them', () => {
  const tree = treeOf(`${'José'.normalize('NFD')}: a.png`, 'Other: b.png');

  assert.equal(shown(tree, 'josé'.normalize('NFC')).length, 2);
  assert.equal(shown(tree, 'josé'.normalize('NFD')).length, 2);
});

test('two folders that differ only in case can both be reached', () => {
  const tree = treeOf('Trip: a.png', 'trip: b.png');

  assert.deepEqual(shown(tree, 'Trip/'), ['IN Trip', '  a.png']);
  assert.deepEqual(shown(tree, 'trip/'), ['IN trip', '  b.png']);
});

test('pictures directly in the main folder show there', () => {
  const tree = buildTree(root, [{ path: root, review: root, pictures: ['a.png'] }]);

  assert.deepEqual(shown(tree, ''), ['IN Open the main folder', '  a.png']);
  assert.deepEqual(shown(tree, 'a.png'), ['a.png']);
});
