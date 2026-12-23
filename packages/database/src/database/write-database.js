import fs from 'fs';

import { writeSafe } from '@home-gallery/common';
import { initDatabase } from './read-database.js'
import { writeSqliteDatabase } from './sqlite.js'

export const writeDatabase = (filename, entries, cb) => {
  const database = initDatabase(entries);

  try {
    writeSqliteDatabase(filename, database)
    cb(null, database)
  } catch (err) {
    cb(err)
  }
}

export const writeDatabasePlain = (filename, entries, cb) => {
  const database = initDatabase(entries);
  const data = JSON.stringify(database);

  const tmp = `${filename}.tmp`;
  writeSafe(tmp, data, err => {
    if (err) {
      return cb(err);
    }
    fs.rename(tmp, filename, err => cb(err, err ? null : database));
  });
}
