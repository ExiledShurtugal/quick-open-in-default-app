const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { copyPicture } = require('../clipboard');

const onGitHub = Boolean(process.env.GITHUB_ACTIONS);
const windowsOnly = { skip: process.platform !== 'win32' && 'uses Windows PowerShell' };
const macOnly = { skip: process.platform !== 'darwin' && 'uses osascript' };
// A Mac has a single clipboard, and it is the user's.
const macOnGitHub = { skip: macOnly.skip || (!onGitHub && 'replaces the clipboard of the user') };
const redPicture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAUSURBVBhXY/jPwPAfF2ZAF6CDJADA20W7QhOuPQAAAABJRU5ErkJggg==', 'base64');

let folder;
before(() => { folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-open-')); });
after(() => fs.rmSync(folder, { recursive: true, force: true }));

test('puts the picture on the clipboard of Windows, whatever its name', windowsOnly, () => {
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

test('stops at a file that Windows cannot read as a picture', windowsOnly, async () => {
  const picture = path.join(folder, 'broken.png');
  fs.writeFileSync(picture, 'not a picture');

  await assert.rejects(copyPicture(picture), ({ message }) => {
    assert.match(message, /FromFile/);
    assert.doesNotMatch(message, /SetImage/);
    return true;
  });
});

test('puts the picture on the clipboard of a Mac, whatever its name', macOnGitHub, async () => {
  const picture = path.join(folder, `it's "$(1+1)" & são.png`);
  fs.writeFileSync(picture, redPicture);

  await copyPicture(picture);

  const held = execFileSync('osascript', ['-l', 'JavaScript', '-e', `
    ObjC.import('AppKit');
    const held = $.NSBitmapImageRep.imageRepWithPasteboard($.NSPasteboard.generalPasteboard);
    const color = held.colorAtXY(1, 1);
    [held.pixelsWide, held.pixelsHigh, color.redComponent > 0.9, color.greenComponent < 0.3].join(' ');
  `], { encoding: 'utf8' });
  assert.equal(held.trim(), '7 5 true true');
});

test('stops at a file that a Mac cannot read as a picture', macOnly, async () => {
  const picture = path.join(folder, 'broken.png');
  fs.writeFileSync(picture, 'not a picture');

  await assert.rejects(copyPicture(picture), /macOS cannot read this picture/);
});

const linuxDesktops = [
  { name: 'X11', programs: ['Xvfb', 'xclip'], start: startX11, read: ['xclip', ['-selection', 'clipboard', '-t', 'image/png', '-o']] },
  { name: 'Wayland', programs: ['sway', 'wl-copy'], start: startWayland, read: ['wl-paste', ['--type', 'image/png']] },
];

for (const { name, programs, start, read } of linuxDesktops) {
  test(`puts the picture on the clipboard of ${name}, whatever its name`, { ...linuxWith(...programs), timeout: 20000 }, async (t) => {
    const picture = path.join(folder, `it's "$(1+1)" & são.PNG`);
    fs.writeFileSync(picture, redPicture);
    useEnvironment(t, await start(t));

    await copyPicture(picture);

    assert.deepEqual(execFileSync(...read), redPicture);
  });
}

test('reports a Linux desktop that cannot be reached', linuxWith('xclip'), async (t) => {
  useEnvironment(t, { WAYLAND_DISPLAY: undefined, DISPLAY: ':none' });

  await assert.rejects(copyPicture(savePng()), { message: 'xclip failed' });
});

for (const [name, WAYLAND_DISPLAY, packageName] of [['X11', undefined, 'xclip'], ['Wayland', 'wayland-0', 'wl-clipboard']]) {
  test(`names what to install when ${name} has no program that copies`, async (t) => {
    onLinux(t);
    useEnvironment(t, { WAYLAND_DISPLAY, PATH: folder });

    await assert.rejects(copyPicture(savePng()), { message: `install ${packageName} to copy pictures` });
  });
}

test('reports a program that Linux does not let it start', linuxWith(), async (t) => {
  const programs = fs.mkdtempSync(path.join(folder, 'programs-'));
  fs.writeFileSync(path.join(programs, 'xclip'), '', { mode: 0o600 });
  useEnvironment(t, { WAYLAND_DISPLAY: undefined, PATH: programs });

  await assert.rejects(copyPicture(savePng()), { code: 'EACCES' });
});

for (const [what, content] of [['a JPEG', Buffer.from('ffd8ffe000104a46', 'hex')], ['an empty file', '']]) {
  test(`refuses ${what} on Linux, also when it is named .png`, async (t) => {
    onLinux(t);
    const picture = path.join(folder, 'other.png');
    fs.writeFileSync(picture, content);

    await assert.rejects(copyPicture(picture), { message: 'it is not a PNG picture, and on Linux nothing else can be copied' });
  });
}

function savePng() {
  const picture = path.join(folder, 'a.png');
  fs.writeFileSync(picture, redPicture);
  return picture;
}

function linuxWith(...programs) {
  if (process.platform !== 'linux') return { skip: 'uses Linux' };
  const missing = programs.filter((program) => !isInstalled(program));
  return { skip: !onGitHub && missing.length > 0 && `needs ${missing.join(', ')}` };
}

function isInstalled(program) {
  return process.env.PATH.split(path.delimiter).some((place) => fs.existsSync(path.join(place, program)));
}

function onLinux(t) {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...real, value: 'linux' });
  t.after(() => Object.defineProperty(process, 'platform', real));
}

function useEnvironment(t, values) {
  // Read by name, because Windows finds a variable in any letter case and a copy of process.env does not.
  const before = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  t.after(() => setEnvironment(before));
  setEnvironment(values);
}

function setEnvironment(values) {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

async function startX11(t) {
  const server = spawn('Xvfb', ['-displayfd', '1'], { stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => server.kill());
  const [number] = await once(server.stdout, 'data');
  return { DISPLAY: `:${String(number).trim()}`, WAYLAND_DISPLAY: undefined };
}

async function startWayland(t) {
  const XDG_RUNTIME_DIR = fs.mkdtempSync(path.join(folder, 'run-'));
  const server = spawn('sway', ['--config', '/dev/null'], {
    stdio: 'ignore',
    env: { ...process.env, XDG_RUNTIME_DIR, WLR_BACKENDS: 'headless', WLR_LIBINPUT_NO_DEVICES: '1', WLR_RENDERER: 'pixman' },
  });
  t.after(() => server.kill());
  let WAYLAND_DISPLAY;
  while (!WAYLAND_DISPLAY) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    WAYLAND_DISPLAY = fs.readdirSync(XDG_RUNTIME_DIR).find((name) => /^wayland-\d+$/.test(name));
  }
  return { XDG_RUNTIME_DIR, WAYLAND_DISPLAY };
}
