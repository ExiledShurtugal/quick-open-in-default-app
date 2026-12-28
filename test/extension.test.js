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
  vs.copied.push(options.env?.QUICK_OPEN_PICTURE ?? args.at(-1));
  done(vs.copyError, '', vs.copyError?.stderr ?? '');
};

const vscode = {
  ExternalUriOpenerPriority: { None: 0, Preferred: 3 },
  ProgressLocation: { Notification: 15 },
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
    withProgress: ({ location, title }, task) => {
      const notification = { location, title, closed: false };
      vs.progress.push(notification);
      return task().then(() => { notification.closed = true; });
    },
    createQuickPick: () => {
      const on = {};
      vs.list = {
        text: '',
        get value() { return this.text; },
        set value(text) { this.text = text; on.change?.(); },
        items: [],
        activeItems: [],
        selectedItems: [],
        shown: false,
        disposed: false,
        onDidAccept: (run) => { on.accept = run; },
        onDidChangeValue: (run) => { on.change = run; },
        onDidHide: (run) => { on.hide = run; },
        show() { this.shown = true; },
        hide() { this.shown = false; on.hide(); },
        dispose() { this.disposed = true; },
        accept(item) { this.selectedItems = item ? [item] : []; on.accept?.(); },
      };
      if (vs.sortRefused) Object.defineProperty(vs.list, 'sortByLabel', { set() { throw new Error('sort refused'); } });
      return vs.list;
    },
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
  vs = { commands: {}, executed: [], errors: [], infos: [], progress: [], started: [], copied: [], settings: { [folderSetting]: root } };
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

function openList() {
  start();
  return vs.commands[openCommand]();
}

function labels() {
  return vs.list.items.map((row) => row.label);
}

function rowNamed(name) {
  return vs.list.items.find((row) => row.label.endsWith(` ${name}`));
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
  assert.equal(vs.list.disposed, true);

  vs.settings[folderSetting] = path.join(root, 'missing');
  await openList();
  assert.match(vs.errors[0], /^Could not read .*missing: ENOENT/);
  assert.equal(vs.list.disposed, true);
});

test('shows what matches while typing, in its own order, with the first match picked', async () => {
  save('TASK-2/a.png', 'TASK-1/2026-01-02/before/a.png');
  await openList();
  assert.deepEqual(labels(), ['$(folder-opened) Open the main folder', '$(blank) $(folder) TASK-1', '$(blank) $(folder) TASK-2']);
  assert.equal(vs.list.activeItems[0], vs.list.items[1]);

  vs.list.value = 'before';

  assert.deepEqual(labels(), [
    '$(folder) TASK-1', '$(blank) $(folder) 2026-01-02', '$(blank) $(blank) $(folder) before', '$(blank) $(blank) $(blank) $(file-media) a.png',
  ]);
  assert.deepEqual(vs.list.activeItems, [vs.list.items[2]]);
  assert.ok(vs.list.items.every((row) => row.alwaysShow));
  assert.equal(vs.list.sortByLabel, false);
});

test('picking a folder goes into it, and picking the open folder opens it', async (t) => {
  save('TASK-1/a.png', 'TASK-2/b.png');
  onPlatform(t, 'linux');
  await openList();

  vs.list.accept(rowNamed('TASK-1'));

  assert.equal(vs.list.value, `TASK-1${path.sep}`);
  assert.deepEqual(labels(), ['$(folder-opened) TASK-1', '$(blank) $(file-media) a.png']);
  assert.equal(vs.list.shown, true);
  assert.deepEqual(vs.started, []);

  vs.list.accept(vs.list.items[0]);

  assert.equal(vs.list.shown, false);
  assert.deepEqual(vs.started[0].args, [path.join(root, 'TASK-1')]);
});

test('still lists when VS Code refuses to keep the order', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  save('TASK-1/a.png');
  vs.sortRefused = true;

  await openList();

  assert.equal(vs.list.items.length, 2);
  assert.match(log.mock.calls[0].arguments[0], /can lose its order while typing\. sort refused/);
});

test('takes what is typed from the start, before the pictures are found', async () => {
  save('TASK-1/a.png');

  const opening = openList();

  assert.equal(vs.list.shown, true);
  assert.equal(vs.list.busy, true);
  vs.list.value = 'task-1';
  await opening;
  assert.equal(vs.list.busy, false);
  assert.deepEqual(labels(), ['$(folder-opened) TASK-1', '$(blank) $(file-media) a.png']);
  vs.list.accept();
  assert.equal(vs.list.shown, true);
});

test('reports a picture deleted while the list was open', async () => {
  save('TASK-1/a.png');
  await openList();
  vs.list.value = 'a.png';
  fs.rmSync(path.join(root, 'TASK-1', 'a.png'));

  vs.list.accept(rowNamed('a.png'));

  assert.deepEqual(vs.errors, [`Not found: ${path.join(root, 'TASK-1', 'a.png')}`]);
  assert.deepEqual(vs.started, []);
});

test('opens the main folder with the separators of this system', async (t) => {
  save('a.png');
  onPlatform(t, 'linux');
  vs.settings[folderSetting] = root.replaceAll(path.sep, '/');

  await openList();
  vs.list.accept(vs.list.items[0]);

  assert.deepEqual(vs.started[0].args, [root]);
});

test('opens what was picked, and nothing when the list is dismissed', async () => {
  save('TASK-1/a.png');

  await openList();
  vs.list.hide();
  assert.deepEqual(vs.started, []);
  assert.equal(vs.list.disposed, true);

  await openList();
  vs.list.value = 'a.png';
  vs.list.accept(rowNamed('a.png'));
  assert.equal(vs.list.disposed, true);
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

test('neither does the message about a failed copy', async (t) => {
  onPlatform(t, 'win32');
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

for (const [platform, code, says] of [['linux', 3, true], ['linux', 0, false], ['darwin', 1, true], ['win32', 1, false]]) {
  test(`exit code ${code} on ${platform} is ${says ? 'reported' : 'not a failure'}`, async (t) => {
    save('a.png');
    onPlatform(t, platform);
    await follow('/open/a.png');

    vs.started[0].child.emit('exit', code);

    assert.deepEqual(vs.errors, says ? [`${vs.started[0].program} could not open ${path.join(root, 'a.png')}`] : []);
  });
}

for (const platform of ['win32', 'darwin']) {
  test(`a "copy" link on ${platform} copies the picture and says so in a notification that closes after 3 seconds`, async (t) => {
    onPlatform(t, platform);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    save('a.png');

    await follow('/copy/a.png');

    assert.deepEqual(vs.copied, [path.join(root, 'a.png')]);
    assert.deepEqual(vs.infos, []);
    assert.deepEqual(vs.started, []);

    t.mock.timers.tick(2999);
    await new Promise(setImmediate);
    assert.deepEqual(vs.progress, [{ location: 15, title: 'Copied a.png', closed: false }]);

    t.mock.timers.tick(1);
    await new Promise(setImmediate);
    assert.equal(vs.progress[0].closed, true);
  });
}

test('the message about a finished copy never holds a link', async (t) => {
  onPlatform(t, 'win32');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  save('[a](b).png');

  await follow('/copy/[a](b).png');

  assert.equal(vs.progress[0].title, 'Copied [a] (b).png');
});

test('the message about a folder with no pictures never holds a link', async () => {
  const folder = path.join(root, '[a](b)');
  fs.mkdirSync(folder);
  vs.settings[folderSetting] = folder;

  await openList();

  assert.deepEqual(vs.infos, [`No pictures found in ${path.join(root, '[a] (b)')}`]);
});

test('refuses to copy a .webp picture', async (t) => {
  onPlatform(t, 'win32');
  save('a.WEBP');

  await follow('/copy/a.WEBP');

  assert.match(vs.errors[0], /^Cannot copy a \.webp picture/);
  assert.deepEqual(vs.copied, []);
});

test('reports a failed copy with what PowerShell wrote, or the error when it wrote nothing', async (t) => {
  onPlatform(t, 'win32');
  save('a.png');

  vs.copyError = Object.assign(new Error('exit 1'), { stderr: 'clipboard busy\r\n' });
  await follow('/copy/a.png');
  vs.copyError = new Error('powershell.exe not found');
  await follow('/copy/a.png');

  assert.deepEqual(vs.errors.map((e) => e.split('a.png: ')[1]), ['clipboard busy', 'powershell.exe not found']);
  assert.deepEqual(vs.progress, []);
});
