const fs = require('fs/promises');
const path = require('path');

const pictureExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];

async function findFolders(rootFolder) {
  const folders = groupByFolder(rootFolder, await findPictures(rootFolder));
  return sortByReview(folders);
}

async function findPictures(folder) {
  const pictures = [];
  for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
    const entryPath = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      pictures.push(...(await findPictures(entryPath).catch(skipUnreadable)));
    } else if (entry.isFile() && isPicture(entry.name)) {
      pictures.push(...(await readPicture(entryPath).catch(skipUnreadable)));
    }
  }
  return pictures;
}

async function readPicture(picturePath) {
  const { mtimeMs } = await fs.stat(picturePath);
  return [{ path: picturePath, savedAt: mtimeMs }];
}

// One folder without permission, or one picture deleted during the search, must not lose the whole list.
function skipUnreadable(error) {
  if (['EACCES', 'EPERM', 'ENOENT'].includes(error.code)) {
    return [];
  }
  throw error;
}

function isPicture(fileName) {
  return pictureExtensions.includes(path.extname(fileName).toLowerCase());
}

function groupByFolder(rootFolder, pictures) {
  const folders = new Map();
  for (const picture of pictures) {
    const folderPath = path.dirname(picture.path);
    if (!folders.has(folderPath)) {
      const review = reviewFolderOf(rootFolder, folderPath);
      folders.set(folderPath, { path: folderPath, review, pictures: [], savedAt: 0 });
    }
    const folder = folders.get(folderPath);
    folder.pictures.push(path.basename(picture.path));
    folder.savedAt = Math.max(folder.savedAt, picture.savedAt);
  }
  return [...folders.values()];
}

// By date alone, the "before" and "after" of one review would be separated by whatever was saved between them.
function sortByReview(folders) {
  const newest = new Map();
  for (const { review, savedAt } of folders) {
    newest.set(review, Math.max(newest.get(review) ?? 0, savedAt));
  }
  return folders.sort((a, b) => newest.get(b.review) - newest.get(a.review));
}

// A review is a folder whose name starts with a date, with everything inside it.
// Without one, it is the folder the pictures are in.
function reviewFolderOf(rootFolder, pictureFolder) {
  const folderNames = path.relative(rootFolder, pictureFolder).split(path.sep);
  const dated = folderNames.findIndex((name) => /^\d{4}-\d{2}-\d{2}/.test(name));
  return dated === -1 ? pictureFolder : path.join(rootFolder, ...folderNames.slice(0, dated + 1));
}

module.exports = { findFolders, isPicture };
