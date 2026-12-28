const { execFile, spawn } = require('child_process');
const fs = require('fs');

const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');

// The path goes in an environment variable so that PowerShell never reads it as code.
const windowsScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$picture = [System.Drawing.Image]::FromFile($env:QUICK_OPEN_PICTURE)
[System.Windows.Forms.Clipboard]::SetImage($picture)
`;

const macScript = `
ObjC.import('AppKit');
function run([file]) {
  const picture = $.NSImage.alloc.initWithContentsOfFile(file);
  if (picture.isNil()) throw new Error('macOS cannot read this picture');
  const clipboard = $.NSPasteboard.generalPasteboard;
  clipboard.clearContents;
  if (!clipboard.writeObjects($([picture]))) throw new Error('the clipboard did not take the picture');
}
`;

async function copyPicture(picture) {
  switch (process.platform) {
    case 'win32':
      return runScript('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', windowsScript], {
        env: { ...process.env, QUICK_OPEN_PICTURE: picture },
        windowsHide: true,
      });
    case 'darwin':
      return runScript('osascript', ['-l', 'JavaScript', '-e', macScript, picture], {});
    default:
      return copyOnLinux(picture);
  }
}

function runScript(program, args, options) {
  return new Promise((resolve, reject) => {
    execFile(program, args, options, (error, stdout, stderr) =>
      (error ? reject(new Error(stderr.trim() || error.message)) : resolve()));
  });
}

async function copyOnLinux(picture) {
  const input = fs.openSync(picture);
  try {
    // Chromium, and so Chrome, Slack and VS Code, pastes no other type of picture on Linux.
    if (!isPng(input)) {
      throw new Error('it is not a PNG picture, and on Linux nothing else can be copied');
    }
    await handToClipboard(input);
  } finally {
    fs.closeSync(input);
  }
}

function isPng(file) {
  const start = Buffer.alloc(pngSignature.length);
  fs.readSync(file, start, 0, start.length, 0);
  return start.equals(pngSignature);
}

function handToClipboard(input) {
  const { program, args, packageName } = process.env.WAYLAND_DISPLAY
    ? { program: 'wl-copy', args: ['--type', 'image/png'], packageName: 'wl-clipboard' }
    : { program: 'xclip', args: ['-selection', 'clipboard', '-t', 'image/png'], packageName: 'xclip' };

  return new Promise((resolve, reject) => {
    // Both leave a process running that holds the picture. It would keep a pipe open, so their output is not read.
    const child = spawn(program, args, { stdio: [input, 'ignore', 'ignore'] });
    child.on('error', (error) =>
      reject(error.code === 'ENOENT' ? new Error(`install ${packageName} to copy pictures`) : error));
    child.on('exit', (code) =>
      (code === 0 ? resolve() : reject(new Error(`${program} failed`))));
  });
}

module.exports = { copyPicture };
