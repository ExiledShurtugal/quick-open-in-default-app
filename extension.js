const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const { copyPicture } = require('./clipboard');
const { isOurLink, readLink } = require('./links');
const { findReviews } = require('./reviews');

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
  return vscode.workspace.getConfiguration('quickOpenInDefaultApp').get('folder');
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
    showInformation(`Copied ${path.basename(picture)}`);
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

  let reviews;
  try {
    reviews = await findReviews(rootFolder);
  } catch (error) {
    showError(`Could not read ${rootFolder}: ${error.message}`);
    return;
  }
  if (reviews.length === 0) {
    showInformation(`No pictures found in ${rootFolder}`);
    return;
  }

  const picked = await vscode.window.showQuickPick(listItems(rootFolder, reviews), {
    placeHolder: 'Pick a picture or a folder to open',
    matchOnDescription: true,
  });
  if (picked) {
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

function listItems(rootFolder, reviews) {
  const items = reviews.flatMap((review) => [
    { label: `$(folder) ${review.name}`, description: review.detail, target: review.folder },
    ...review.pictures.map((picture) => ({
      label: `$(blank) ${picture}`,
      description: pictureDescription(review, reviews),
      target: path.join(review.folder, picture),
    })),
  ]);
  const separator = { label: '', kind: vscode.QuickPickItemKind.Separator };
  return [{ label: '$(folder) Open the main folder', target: rootFolder }, separator, ...items];
}

function pictureDescription(review, reviews) {
  const sameName = reviews.filter(({ name }) => name === review.name);
  return sameName.length > 1 ? `${review.name}  ${review.detail}` : review.name;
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
