import * as fs from 'fs';
import path from 'path';

import Logger from '@home-gallery/logger'
import { IWalkerFileHandler } from './types.js';

const log = Logger('index.walker');

function handleReaddirError(dir: string, err: NodeJS.ErrnoException, done: IWalkerDone, skippedDirs: string[]) {
  if (err.code === 'EACCES' || err.code === 'EPERM') {
    log.warn(`Read of directory ${dir} failed: ${err.code}`);
    skippedDirs.push(dir);
    return done(null, skippedDirs);
  }
  return done(err);
}

type IFilenameMapper = (files: string[]) => string[]
type IWalkerDone = (err?: Error | null, skippedDirs?: string[]) => void
type IFilenameStat = {
  filename: string
  stat: fs.Stats
}

function readFileStats(dir: string, files: string[], cb: (err: Error | null, fileStats?: IFilenameStat[]) => void) {
  const fileStats: IFilenameStat[] = [];
  let countDownLatch = files.length;
  let hasError = false;

  files.forEach(file => {
    if (hasError) {
      return;
    }

    const filename = path.join(dir, file);
    fs.stat(filename, (err, stat) => {
      if (hasError) {
        return;
      } else if (err) {
        hasError = true;
        log.warn(`Could not read file stat of ${filename}: ${err}`);
        return cb(err);
      }

      fileStats.push({filename, stat});

      countDownLatch--;
      if (!countDownLatch) {
        cb(null, fileStats);
      }
    })
  })
}

function walkFiles(dir: string, filesMapper: IFilenameMapper, fileStats: IFilenameStat[], cb: IWalkerFileHandler, done: IWalkerDone, skippedDirs: string[]) {
  while (fileStats.length) {
    const { filename, stat } = fileStats.pop()!;

    const readDirectory = cb(filename, stat);

    if (readDirectory && stat.isDirectory()) {
      return walkDir(filename, filesMapper, cb, (err) => {
        if (err) {
          return done(err);
        }
        return walkFiles(dir, filesMapper, fileStats, cb, done, skippedDirs);
      }, skippedDirs);
    }
  }
  return done();
}

function byDirDescNameAsc(a: IFilenameStat, b: IFilenameStat) {
  const aIsDir = a.stat.isDirectory();
  if (aIsDir === b.stat.isDirectory()) {
    const rev = aIsDir ? -1 : 1
    return a.filename < b.filename ? rev : -1 * rev;
  } else {
    return aIsDir ? 1 : -1;
  }
}

export function walkDir(dir: string, filesMapper: IFilenameMapper, cb: IWalkerFileHandler, done: IWalkerDone, skippedDirs: string[] = []) {
  fs.readdir(dir, (err, files) => {
    if (err) {
      return handleReaddirError(dir, err, done, skippedDirs);
    } else if (!files.length) {
      return done(null, skippedDirs);
    }

    const mappedFiles = filesMapper(files);
    if (!mappedFiles.length) {
      return done(null, skippedDirs);
    }

    readFileStats(dir, mappedFiles, (statErr, fileStats) => {
      if (statErr) {
        return done(statErr);
      }
      if (!fileStats?.length) {
        return done(null, skippedDirs)
      }

      fileStats.sort(byDirDescNameAsc);
      walkFiles(dir, filesMapper, fileStats, cb, (walkErr) => {
        if (walkErr) {
          return done(walkErr);
        }
        done(null, skippedDirs);
      }, skippedDirs);
    });
  })
}
