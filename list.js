const path = require('path');

// A folder in the tree is { name, path, folders, pictures }, and a picture is { name, path }.
function buildTree(rootFolder, folders) {
  const main = newFolder(rootFolder, rootFolder);
  const withPictures = new Set(folders.map((folder) => folder.path));
  for (const { path: folderPath, review, pictures } of folders) {
    const folder = foldersDownTo(folderPath, rootFolder)
      // The others hold no pictures of their own, so their name goes in front of the folders inside them.
      .filter((step, index) => index === 0 || step === review || withPictures.has(step))
      .reduce(enter, main);
    folder.pictures.push(...pictures.map((name) => ({ name, path: path.join(folderPath, name) })));
  }
  return main;
}

function foldersDownTo(folderPath, rootFolder) {
  return folderPath === rootFolder ? [] : [...foldersDownTo(path.dirname(folderPath), rootFolder), folderPath];
}

function enter(parent, folderPath) {
  let folder = parent.folders.find((known) => known.path === folderPath);
  if (!folder) {
    folder = newFolder(parent.path, folderPath);
    parent.folders.push(folder);
  }
  return folder;
}

function newFolder(parentPath, folderPath) {
  return { name: path.relative(parentPath, folderPath), path: folderPath, folders: [], pictures: [] };
}

// The text is the path of a folder, then words to look for in it. Either part can be missing.
function listRows(main, text) {
  const { folder, rest } = followPath(main, text.replaceAll('/', path.sep));
  const words = comparable(rest).split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return openedFolder(main, folder, contentsOf(folder));
  }

  const matches = matchesIn(folder, rest.trim(), words);
  if (matches.length === 1 && isFolder(matches[0])) {
    return openedFolder(main, matches[0], contentsOf(matches[0]));
  }
  if (matches.length > 0) {
    return folder === main ? matches.map((item) => itemRow(main, item, 0)) : openedFolder(main, folder, matches);
  }

  const found = searchBelow(main, folder, words, folder === main ? 0 : 1);
  return folder === main || found.length === 0 ? found : [openedRow(main, folder), ...found];
}

// A full name wins over the longer names that hold it, such as "Trip 1" over "Trip 10".
function matchesIn(folder, name, words) {
  const contents = contentsOf(folder);
  const sameName = contents.filter((item) => comparable(item.name) === comparable(name));
  return sameName.length > 0 ? sameName : contents.filter((item) => hasWords(item.name, words));
}

function followPath(folder, text) {
  const next = folder.folders.find(({ name }) => text.startsWith(name + path.sep))
    ?? folder.folders.find(({ name }) => text.toLowerCase().startsWith((name + path.sep).toLowerCase()));
  return next ? followPath(next, text.slice(next.name.length + 1)) : { folder, rest: text };
}

function searchBelow(main, folder, words, level) {
  const search = (parent, depth) => contentsOf(parent).flatMap((item) => {
    const isMatch = hasWords(path.relative(folder.path, item.path), words);
    const below = isFolder(item) ? search(item, depth + 1) : [];
    return isMatch || below.length > 0 ? [{ ...itemRow(main, item, depth), isMatch }, ...below] : [];
  });
  return search(folder, level);
}

function hasWords(name, words) {
  return words.every((word) => comparable(name).includes(word));
}

// A Mac can store "é" as two characters, while the keyboard types one.
function comparable(text) {
  return text.normalize('NFC').toLowerCase();
}

function contentsOf({ folders, pictures }) {
  return [...folders, ...pictures];
}

function isFolder(item) {
  return item.folders !== undefined;
}

function openedFolder(main, folder, contents) {
  return [openedRow(main, folder), ...contents.map((item) => itemRow(main, item, 1))];
}

function openedRow(main, folder) {
  return folder === main
    ? { label: '$(folder-opened) Open the main folder', target: main.path, isMatch: false }
    : { label: `$(folder-opened) ${path.relative(main.path, folder.path)}`, description: 'open this folder', target: folder.path, isMatch: false };
}

function itemRow(main, item, level) {
  const indent = '$(blank) '.repeat(level);
  return isFolder(item)
    ? { label: `${indent}$(folder) ${item.name}`, goTo: path.relative(main.path, item.path) + path.sep, isMatch: true }
    : { label: `${indent}$(file-media) ${item.name}`, target: item.path, isMatch: true };
}

module.exports = { buildTree, listRows };
