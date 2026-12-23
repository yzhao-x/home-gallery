import fs from 'fs'
import logger from '@home-gallery/logger'

import { load } from './config/index.js'

export const loggerOptions = {
  'log-level': {
    alias: 'l',
    type: 'string',
    choices: ['trace', 'debug', 'info', 'warn', 'error', 'silent'],
    describe: 'Console log level'
  },
  'log-json-format': {
    alias: 'J',
    boolean: true,
    describe: 'Log output format in json'
  },
  'log-file': {
    alias: 'L',
    describe: 'Log file'
  },
  'log-file-level': {
    type: 'string',
    choices: ['trace', 'debug', 'info', 'warn', 'error'],
    default: 'info',
    describe: 'Log file level'
  }
}

const rotateLogFile = (file, maxBytes = 16 * 1024 * 1024, keep = 3) => {
  try {
    const stat = fs.statSync(file)
    if (stat.size < maxBytes) {
      return
    }
    const oldest = `${file}.${keep}`
    if (fs.existsSync(oldest)) {
      fs.unlinkSync(oldest)
    }
    for (let index = keep - 1; index >= 1; index--) {
      const src = `${file}.${index}`
      if (fs.existsSync(src)) {
        fs.renameSync(src, `${file}.${index + 1}`)
      }
    }
    fs.renameSync(file, `${file}.1`)
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error(`Could not rotate log file ${file}: ${err}`)
    }
  }
}

const addFileLogger = async (file, level = 'info') => {
  rotateLogFile(file)
  return new Promise(resolve => logger.addFile(file, level, resolve))
}

export const loggerMiddleware = async (argv) => {
  const logMessages = []
  const enabledLoggers = []

  if (argv.logJsonFormat) {
    logger.addJson(argv.logLevel || 'info')
    enabledLoggers.push('console', 'json')
    logMessages.push(`Add json console logger in level ${argv.logLevel || 'info'} through cli args`)
  } else if (argv.logLevel) {
    logger.addPretty(argv.logLevel)
    enabledLoggers.push('console')
    logMessages.push(`Add console logger in level ${argv.logLevel} through cli args`)
  }
  if (argv.logFile) {
    await addFileLogger(argv.logFile, argv.logFileLevel)
    enabledLoggers.push('file')
    logMessages.push(`Add file logger in level ${argv.logFileLevel || 'info'} and file ${argv.logFile} through cli args`)
  }

  if (!enabledLoggers.includes('json')) {
    const { config } = await load(argv.config).catch(()=> ({}))
    const loggers = config?.logger || []
    for (const configLogger of loggers) {
      if (enabledLoggers.includes(configLogger.type)) {
        continue
      }
      if (configLogger.type == 'console' && configLogger.format == 'json') {
        logger.addJson(configLogger.level)
        enabledLoggers.push('console', 'json')
        logMessages.push(`Add json console logger in level ${configLogger.level} through config`)
      } else if (configLogger.type == 'console') {
        logger.addPretty(configLogger.level)
        enabledLoggers.push('console')
        logMessages.push(`Add console logger in level ${configLogger.level} through config`)
      } else if (configLogger.type == 'file') {
        await addFileLogger(configLogger.file, configLogger.level)
        enabledLoggers.push('file')
        logMessages.push(`Add file logger in level ${configLogger.level} and file ${configLogger.file} through config`)
      }
    }
  }

  // No explicit loggers are defined by env, args or config
  if (!enabledLoggers.length) {
    logger.addPretty('info')
    logMessages.push(`Add default console logger in level info`)
  }

  const log = logger('cli.logger')
  logMessages.forEach(msg => log.trace(msg))
}
