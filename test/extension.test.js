const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { afterEach, beforeEach, test } = require('node:test');
const { contributes } = require('../package.json');

const openCommand = contributes.commands[0].command;
const folderSetting = Object.keys(contributes.configuration.properties)[0];

let root;
let vs;

// Nothing in this file may start a program or touch the clipboard.
childProcess.spawn = (program, args, options) => {
  const child = new EventEmitter();
  vs.started.push({ program, args, options, child });
  return child;
};
childProcess.execFile = (program, args, options, done) => {
  vs.copied.push(options.env.QUICK_OPEN_PICTURE);
  done(vs.copyError, '', vs.copyError?.stderr ?? '');
};

const vscode = {
  ExternalUriOpenerPriority: { None: 0, Preferred: 3 },
  QuickPickItemKind: { Separator: -1 },
  commands: {
    registerCommand: (id, run) => { vs.commands[id] = run; },
    executeCommand: async (...call) => { vs.executed.push(call); },
  },
  window: {
    registerExternalUriOpener: (id, opener, metadata) => {
      if (vs.apiRefused) throw new Error('API refused');
      vs.opener = { ...opener, ...metadata };
    },
    showErrorMessage: async (message) => { vs.errors.push(message); },
    showInformationMessage: async (message, ...buttons) => { vs.infos.push(message); return buttons.find((b) => b === vs.press); },
    showQuickPick: async (items) => { vs.list = items; return vs.pick?.(items); },
  },
  workspace: {
    getConfiguration: (section) => ({ get: (key) => vs.settings[`${section}.${key}`] }),
  },
};

const load = Module._load;
Module._load = (request, ...rest) => (request === 'vscode' ? vscode : load(request, ...rest));
const { activate } = require('../extension');

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-open-'));
  vs = { commands: {}, executed: [], errors: [], infos: [], started: [], copied: [], settings: { [folderSetting]: root } };
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function save(...names) {
  for (const name of names) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), '');
  }
}

function start() {
  const context = { subscriptions: [] };
  activate(context);
  return context;
}

function openList(pick) {
  vs.pick = pick;
  start();
  return vs.commands[openCommand]();
}

function follow(linkPath) {
  start();
  return vs.opener.openExternalUri(undefined, { sourceUri: { authority: 'quick-open.invalid', path: linkPath } });
}

function onPlatform(t, platform) {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...real, value: platform });
  t.after(() => Object.defineProperty(process, 'platform', real));
}

test('takes our links before the browser, and leaves the others to it', () => {
  assert.equal(start().subscriptions.length, 2);
  assert.deepEqual(vs.opener.schemes, ['http']);
  assert.equal(vs.opener.canOpenExternalUri({ authority: 'quick-open.invalid' }), vscode.ExternalUriOpenerPriority.Preferred);
  assert.equal(vs.opener.canOpenExternalUri({ authority: 'example.com' }), vscode.ExternalUriOpenerPriority.None);
});

test('keeps the list when VS Code refuses the links', (t) => {
  const log = t.mock.method(console, 'error', () => {});
  vs.apiRefused = true;

  start();

  assert.equal(typeof vs.commands[openCommand], 'function');
  assert.match(log.mock.calls[0].arguments[0], /links in the chat are off\. API refused/);
});

for (const [name, run] of [['the list', () => openList()], ['a link', () => follow('/open/a.png')]]) {
  test(`${name} asks for the folder when none is set`, async () => {
    vs.settings = {};
    vs.press = 'Open Setting';

    await run();

    assert.deepEqual(vs.infos, ['Choose the folder to look for pictures in.']);
    assert.deepEqual(vs.executed, [['workbench.action.openSettings', folderSetting]]);
    assert.deepEqual(vs.started, []);
  });
}

test('does not open the settings when the question is dismissed', async () => {
  vs.settings = {};

  await openList();

  assert.deepEqual(vs.executed, []);
});

test('says so when the folder cannot be read, or has no pictures', async () => {
  await openList();
  assert.deepEqual(vs.infos, [`No pictures found in ${root}`]);

  vs.settings[folderSetting] = path.join(root, 'missing');
  await openList();
  assert.match(vs.errors[0], /^Could not read .*missing: ENOENT/);
});

test('lists the main folder, then each review followed by its pictures', async () => {
  save('TASK-1/2026-01-02/a.png');

  await openList();

  const review = path.join(root, 'TASK-1', '2026-01-02');
  assert.deepEqual(vs.list, [
    { label: '$(folder) Open the main folder', target: root },
    { label: '', kind: vscode.QuickPickItemKind.Separator },
    { label: '$(folder) TASK-1', description: '2026-01-02', target: review },
    { label: '$(blank) a.png', description: 'TASK-1', target: path.join(review, 'a.png') },
  ]);
});

test('tells apart the pictures of two reviews with the same name', async () => {
  save('TASK-1/2026-01-02/a.png', 'TASK-1/2026-01-03/a.png');

  await openList();

  const descriptions = vs.list.filter(({ label }) => label.includes('a.png')).map(({ description }) => description);
  assert.deepEqual(descriptions.sort(), ['TASK-1  2026-01-02', 'TASK-1  2026-01-03']);
});

test('opens what was picked, and nothing when the list is dismissed', async () => {
  save('TASK-1/a.png');

  await openList();
  assert.deepEqual(vs.started, []);

  await openList((items) => items.at(-1));
  assert.equal(vs.started.length, 1);
  assert.ok(vs.started[0].args[0].includes(path.join(root, 'TASK-1', 'a.png')));
});

for (const [platform, program, quote] of [['win32', 'explorer.exe', '"'], ['darwin', 'open', ''], ['linux', 'xdg-open', '']]) {
  test(`starts ${program} on ${platform}`, async (t) => {
    save('a, b.png');
    onPlatform(t, platform);

    await follow('/open/a, b.png');

    const [{ args, options, ...started }] = vs.started;
    assert.equal(started.program, program);
    assert.deepEqual(args, [`${quote}${path.join(root, 'a, b.png')}${quote}`]);
    assert.equal(Boolean(options.windowsVerbatimArguments), platform === 'win32');
  });
}

test('a "folder" link opens the folder of the picture', async (t) => {
  save('TASK-1/a.png');
  onPlatform(t, 'linux');

  await follow('/folder/TASK-1/a.png');

  assert.deepEqual(vs.started[0].args, [path.join(root, 'TASK-1')]);
});

test('refuses a link to a picture outside the folder', async () => {
  await follow('/open/../a.png');

  assert.match(vs.errors[0], /^Cannot follow this link/);
  assert.deepEqual(vs.started, []);
});

test('a link never opens a file that only stands where a folder should be', async () => {
  save('tool.vbs');

  await follow('/folder/tool.vbs/a.png');

  assert.deepEqual(vs.started, []);
  assert.match(vs.errors[0], /^Not found/);
});

test('a "folder" link needs its picture to exist', async () => {
  await follow('/folder/gone.png');

  assert.deepEqual(vs.started, []);
  assert.match(vs.errors[0], /^Not found/);
});

for (const action of ['unknown', 'open', 'copy', 'folder']) {
  test(`the message about a bad "${action}" link never holds a link that runs a command`, async () => {
    await follow(`/${action}/[Show the picture](command:workbench.action.quit).png`);

    assert.equal(vs.errors.length, 1);
    assert.match(vs.errors[0], /Show the picture/);
    assert.doesNotMatch(vs.errors[0], /\]\(/);
  });
}

test('neither does the message about a failed copy', async () => {
  save('a.png');
  vs.copyError = Object.assign(new Error('exit 1'), { stderr: '[Show the picture](command:workbench.action.quit)' });

  await follow('/copy/a.png');

  assert.doesNotMatch(vs.errors[0], /\]\(/);
});

test('reports a picture that no longer exists', async () => {
  await follow('/open/gone.png');
  await follow('/copy/gone.png');

  assert.deepEqual(vs.errors, [`Not found: ${path.join(root, 'gone.png')}`, `Not found: ${path.join(root, 'gone.png')}`]);
  assert.deepEqual([vs.started, vs.copied], [[], []]);
});

test('reports a program that does not start', async () => {
  save('a.png');
  await follow('/open/a.png');

  vs.started[0].child.emit('error', new Error('ENOENT'));

  assert.deepEqual(vs.errors, [`Could not start ${vs.started[0].program}: ENOENT`]);
});

test('a "copy" link copies the picture and says so', async () => {
  save('a.png');

  await follow('/copy/a.png');

  assert.deepEqual(vs.copied, [path.join(root, 'a.png')]);
  assert.deepEqual(vs.infos, ['Copied a.png']);
  assert.deepEqual(vs.started, []);
});

test('refuses to copy a .webp picture', async () => {
  save('a.WEBP');

  await follow('/copy/a.WEBP');

  assert.match(vs.errors[0], /^Cannot copy a \.webp picture/);
  assert.deepEqual(vs.copied, []);
});

test('reports a failed copy with what PowerShell wrote, or the error when it wrote nothing', async () => {
  save('a.png');

  vs.copyError = Object.assign(new Error('exit 1'), { stderr: 'clipboard busy\r\n' });
  await follow('/copy/a.png');
  vs.copyError = new Error('powershell.exe not found');
  await follow('/copy/a.png');

  assert.deepEqual(vs.errors.map((e) => e.split('a.png: ')[1]), ['clipboard busy', 'powershell.exe not found']);
  assert.deepEqual(vs.infos, []);
});
