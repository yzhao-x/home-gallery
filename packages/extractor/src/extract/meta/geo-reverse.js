import request from 'request';

import Logger from '@home-gallery/logger'
import { through } from '@home-gallery/stream';

import { toPlugin } from '../pluginUtils.js';

const log = Logger('extractor.geoReverse');

const getAcceptLanguageValue = (languages) => {
  if (typeof languages == 'string') {
    languages = languages.split(',')
  }

  const anyLang = '*;q=0.5';
  const priorities = languages.map((lang, index, array) => {
    const isFirst = index === 0;
    if (isFirst) {
      return lang;
    } else {
      const percent = index * (1 / array.length);
      const q = (1 - 0.5 * percent).toFixed(1);
      return `${lang};q=${q}`;
    }
  }).concat(anyLang);
  return priorities.join(',');
}

const geoReverseSuffix = 'geo-reverse.json';

/**
 * @param {import('@home-gallery/types').TStorage} storage
 * @param {object} options
 * @returns {import('stream').Transform}
 */
async function geoReverse(storage, options) {

  let isLimitExceeded = false;

  function passThrough(entry) {
    if (isLimitExceeded) {
      return true;
    } else if (storage.hasFile(entry, geoReverseSuffix)) {
      return true
    } else if (entry.meta.exif?.GPSPosition) {
      return false;
    } else {
      return true;
    }
  }

  const cache = new Map();
  let nextRequestAt = 0;

  function locationOf(entry) {
    const geoPosition = entry.meta.exif?.GPSPosition;
    if (!geoPosition || !geoPosition.match(/^[-0-9+.eE]+ [-0-9+.eE]+$/)) {
      if (geoPosition) {
        log.warn(`Invalid geo position of ${entry}: ${geoPosition}. Expecting space separated lat lon values`);
      }
      return null;
    }
    const [latText, lonText] = geoPosition.split(' ');
    const lat = (+latText).toFixed(7);
    const lon = (+lonText).toFixed(7);
    if (lat === 'NaN' || lon === 'NaN' || Math.max(Math.abs(lat), Math.abs(lon)) < 0.001) {
      log.warn(`Invalid geo position values of ${entry}: ${geoPosition}`);
      return null;
    }
    return {
      lat,
      lon,
      geo: `${lat}/${lon}`,
      key: `${(+lat).toFixed(4)},${(+lon).toFixed(4)}`
    };
  }

  function store(entry, data, done) {
    storage.writeFile(entry, geoReverseSuffix, data)
      .catch(err => log.error(err, `Could write geo reverse of ${entry}: ${err}`))
      .finally(done);
  }

  function lookup(entry, loc, done) {
    const url = `${options.url}/reverse?format=jsonv2&lat=${loc.lat}&lon=${loc.lon}`;
    const req = {
      url,
      headers: {
        'User-Agent': 'home-gallery/1.0.0',
        'Accept-Language': `${options.acceptLanguage}`
      },
      timeout: 4000,
    };
    const t0 = Date.now();
    request(req, (err, res, body) => {
      if (err) {
        log.error(err, `Could not query geo reverse of ${entry} for ${loc.geo} by URL ${url}: ${err}`);
        return done();
      } else if (res.statusCode < 100 || res.statusCode >= 300) {
        if (res.statusCode === 429) {
          log.warn(`Bandwidth limit exceeded. Stop querying geo data`);
          isLimitExceeded = true;
        } else {
          log.warn({req, res}, `Could not query geo reverse of ${entry} for ${loc.geo} by URL ${url}: response code is ${res.statusCode}`);
        }
        return done();
      }
      let data;
      try {
        data = JSON.parse(body);
      } catch (parseErr) {
        log.warn(`Could not parse request body of ${entry} for ${loc.geo}: ${parseErr}`);
        return done();
      }
      cache.set(loc.key, data);
      const info = `${data.osm_type} at ${[data.address?.city, data.address?.country].filter(Boolean).join(', ')}`;
      log.debug(t0, `Successful geo reverse lookup for ${entry} for ${loc.geo}: ${info}`);
      store(entry, data, done);
    });
  }

  // One request per second, measured from the previous request start.
  // Nearby photos reuse that result. https://operations.osmfoundation.org/policies/nominatim/
  return through(function(entry, _, cb) {
    if (passThrough(entry)) {
      return cb(null, entry);
    }
    const loc = locationOf(entry);
    if (!loc) {
      return cb(null, entry);
    }
    const hit = cache.get(loc.key);
    if (hit) {
      return store(entry, hit, () => cb(null, entry));
    }
    const wait = Math.max(0, nextRequestAt - Date.now());
    nextRequestAt = Date.now() + wait + 1000;
    setTimeout(() => lookup(entry, loc, () => cb(null, entry)), wait);
  });
}

/**
 * @param {import('@home-gallery/types').TPluginManager} manager
 * @returns {import('@home-gallery/types').TExtractor}
 */
const geoReversePlugin = manager => ({
  name: 'geoReverse',
  phase: 'file',
  /**
   * @param {import('@home-gallery/types').TStorage} storage
   */
  async create(storage) {
    const config = manager.getConfig()
    const configOptions = config?.extractor?.geoReverse || {}

    const addressLanguage = configOptions.addressLanguage || ['en', 'de']
    const acceptLanguage = getAcceptLanguageValue(addressLanguage)

    const options = {
      url: 'https://nominatim.openstreetmap.org',
      acceptLanguage,
      ...configOptions
    }

    log.debug(`Use geo server ${options.url} with languages ${addressLanguage}`)

    return geoReverse(storage, options)
  },
})

const plugin = toPlugin(geoReversePlugin, 'geoAddressExtractor', ['metaExtractor'])

export default plugin
