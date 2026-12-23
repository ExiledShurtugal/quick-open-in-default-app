const fs = require('fs/promises');
const path = require('path');

const pictureExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];

async function findReviews(rootFolder) {
  const pictures = await findPictures(rootFolder);
  return groupByReview(rootFolder, pictures).sort((a, b) => b.savedAt - a.savedAt);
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

function groupByReview(rootFolder, pictures) {
  const reviews = new Map();
  for (const picture of pictures) {
    const folder = reviewFolderOf(rootFolder, picture.path);
    if (!reviews.has(folder)) {
      reviews.set(folder, { ...nameReview(rootFolder, folder), folder, pictures: [], savedAt: 0 });
    }
    const review = reviews.get(folder);
    review.pictures.push(path.relative(folder, picture.path));
    review.savedAt = Math.max(review.savedAt, picture.savedAt);
  }
  return [...reviews.values()];
}

// A review is a folder whose name starts with a date, with everything inside it.
// Without one, it is the folder the picture is in.
function reviewFolderOf(rootFolder, picturePath) {
  const pictureFolder = path.dirname(picturePath);
  const folderNames = path.relative(rootFolder, pictureFolder).split(path.sep);
  const dated = folderNames.findIndex((name) => /^\d{4}-\d{2}-\d{2}/.test(name));
  return dated === -1 ? pictureFolder : path.join(rootFolder, ...folderNames.slice(0, dated + 1));
}

function nameReview(rootFolder, folder) {
  const [name, ...rest] = path.relative(rootFolder, folder).split(path.sep);
  return { name: name || path.basename(folder), detail: rest.at(-1) ?? '' };
}

module.exports = { findReviews, isPicture };
