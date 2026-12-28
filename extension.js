const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const { copyPicture } = require('./clipboard');
const { isOurLink, readLink } = require('./links');
const { buildTree, listRows } = require('./list');
const { findFolders } = require('./reviews');

const COPIED_MESSAGE_MS = 3000;

function activate(context) {
  context.subscriptions.push(vscode.commands.registerCommand('quickOpenInDefaultApp.open', pickAndOpen));
  try {
    context.subscriptions.push(registerLinkOpener());
  } catch (error) {
    // VS Code refuses this experimental API unless --enable-proposed-api or argv.json allows it. The list works without it.
    console.error(`Quick Open in Default App: links in the chat are off. ${error.message}`);
  }
}

function registerLinkOpener() {
  return vscode.window.registerExternalUriOpener('quickOpenInDefaultApp.links', {
    canOpenExternalUri: (uri) =>
      isOurLink(uri) ? vscode.ExternalUriOpenerPriority.Preferred : vscode.ExternalUriOpenerPriority.None,
    openExternalUri: (resolvedUri, { sourceUri }) => followLink(sourceUri),
  }, { schemes: ['http'], label: 'Open in the default app' });
}

function readRootFolder() {
  const folder = vscode.workspace.getConfiguration('quickOpenInDefaultApp').get('folder');
  return folder && path.resolve(folder);
}

async function followLink(uri) {
  const rootFolder = readRootFolder();
  if (!rootFolder) {
    await askForFolder();
    return;
  }

  const link = readLink(uri, rootFolder);
  if (!link) {
    showError(`Cannot follow this link, it must point to a picture in ${rootFolder}: ${uri.path}`);
    return;
  }

  // The folder is opened by its path alone, so without this a link could name a program as the "folder" and run it.
  if (!isFile(link.picture)) {
    showError(`Not found: ${link.picture}`);
    return;
  }

  switch (link.action) {
    case 'open':
      openInDefaultApp(link.picture);
      break;
    case 'folder':
      openInDefaultApp(path.dirname(link.picture));
      break;
    case 'copy':
      await copyToClipboard(link.picture);
      break;
  }
}

function isFile(filePath) {
  return fs.statSync(filePath, { throwIfNoEntry: false })?.isFile() ?? false;
}

function showError(message) {
  vscode.window.showErrorMessage(withoutLinks(message));
}

function showInformation(message) {
  vscode.window.showInformationMessage(withoutLinks(message));
}

// As progress, because VS Code keeps an ordinary notification on the screen while its window is not the active one.
function showBriefly(message) {
  vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: withoutLinks(message) },
    () => new Promise((resolve) => setTimeout(resolve, COPIED_MESSAGE_MS)),
  );
}

// VS Code turns "[text](command:...)" in a message into a link that runs the command, and a path can hold that text.
function withoutLinks(message) {
  return message.replaceAll('](', '] (');
}

async function copyToClipboard(picture) {
  if (path.extname(picture).toLowerCase() === '.webp') {
    showError(`Cannot copy a .webp picture, only open it: ${picture}`);
    return;
  }
  try {
    await copyPicture(picture);
    showBriefly(`Copied ${path.basename(picture)}`);
  } catch (error) {
    showError(`Could not copy ${picture}: ${error.message}`);
  }
}

async function pickAndOpen() {
  const rootFolder = readRootFolder();
  if (!rootFolder) {
    await askForFolder();
    return;
  }

  // Shown before the search ends, so that what the user types meanwhile goes here and not into the open file.
  const list = showEmptyList();
  try {
    const folders = await findFolders(rootFolder);
    if (folders.length === 0) {
      list.hide();
      showInformation(`No pictures found in ${rootFolder}`);
      return;
    }
    const tree = buildTree(rootFolder, folders);
    showRows(list, tree);
    list.onDidChangeValue(() => showRows(list, tree));
    list.onDidAccept(() => pickRow(list, tree));
    list.busy = false;
  } catch (error) {
    list.hide();
    showError(`Could not read ${rootFolder}: ${error.message}`);
  }
}

function showEmptyList() {
  const list = vscode.window.createQuickPick();
  list.placeholder = 'Pick a picture or a folder to open';
  list.busy = true;
  keepRowOrder(list);
  list.onDidHide(() => list.dispose());
  list.show();
  return list;
}

function keepRowOrder(list) {
  try {
    // Without it VS Code moves the rows that match to the top, away from their folder. It is experimental.
    list.sortByLabel = false;
  } catch (error) {
    console.error(`Quick Open in Default App: the list can lose its order while typing. ${error.message}`);
  }
}

function showRows(list, tree) {
  // The rows already match the text, so VS Code must not filter them again.
  list.items = listRows(tree, list.value).map((row) => ({ ...row, alwaysShow: true }));
  list.activeItems = list.items.filter((row) => row.isMatch).slice(0, 1);
}

function pickRow(list, tree) {
  const [picked] = list.selectedItems;
  if (picked?.goTo) {
    list.value = picked.goTo;
  } else if (picked) {
    list.hide();
    openInDefaultApp(picked.target);
  }
}

async function askForFolder() {
  const openSetting = 'Open Setting';
  const answer = await vscode.window.showInformationMessage('Choose the folder to look for pictures in.', openSetting);
  if (answer === openSetting) {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'quickOpenInDefaultApp.folder');
  }
}

function openInDefaultApp(targetPath) {
  // explorer.exe opens the Documents folder, with no error, when the path does not exist.
  if (!fs.existsSync(targetPath)) {
    showError(`Not found: ${targetPath}`);
    return;
  }

  const { program, args, options } = openerFor(process.platform, targetPath);
  const child = spawn(program, args, { ...options, detached: true, stdio: 'ignore' });
  child.on('error', (error) => {
    showError(`Could not start ${program}: ${error.message}`);
  });
  child.on('exit', (code) => {
    // explorer.exe ends with 1 even when it opened the path.
    if (code && program !== 'explorer.exe') {
      showError(`${program} could not open ${targetPath}`);
    }
  });
}

function openerFor(platform, targetPath) {
  switch (platform) {
    case 'win32':
      // Node only quotes a path that has spaces, and explorer.exe separates its options with commas.
      return { program: 'explorer.exe', args: [`"${targetPath}"`], options: { windowsVerbatimArguments: true } };
    case 'darwin':
      return { program: 'open', args: [targetPath] };
    default:
      return { program: 'xdg-open', args: [targetPath] };
  }
}

module.exports = { activate };
