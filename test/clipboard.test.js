const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { copyPicture } = require('../clipboard');

const windowsOnly = { skip: process.platform !== 'win32' && 'copying uses Windows PowerShell' };
const redPicture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAUSURBVBhXY/jPwPAfF2ZAF6CDJADA20W7QhOuPQAAAABJRU5ErkJggg==', 'base64');

let folder;
before(() => { folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-open-')); });
after(() => fs.rmSync(folder, { recursive: true, force: true }));

test('puts the picture on the clipboard, whatever its name', windowsOnly, () => {
  const picture = path.join(folder, "it's $(1+1) & são.png");
  const output = path.join(folder, 'result.txt');
  fs.writeFileSync(picture, redPicture);

  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'isolated-clipboard.ps1')], {
    env: {
      ...process.env,
      QO_TEST_CLIPBOARD_JS: require.resolve('../clipboard'),
      QO_TEST_PICTURE: picture,
      QO_TEST_OUTPUT: output,
    },
    windowsHide: true,
  });

  assert.equal(fs.readFileSync(output, 'utf8'), '7x5 ffff0000');
});

test('stops at a file that is not really a picture', windowsOnly, async () => {
  const picture = path.join(folder, 'broken.png');
  fs.writeFileSync(picture, 'not a picture');

  await assert.rejects(copyPicture(picture), ({ message }) => {
    assert.match(message, /FromFile/);
    assert.doesNotMatch(message, /SetImage/);
    return true;
  });
});
