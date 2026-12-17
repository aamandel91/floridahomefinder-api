import 'dotenv/config'
import http from 'node:http'
import app from './app.js'
import config from './config.js'
import { connectDB } from './providers/db.js'
import { startInProcessCrons } from './lib/inProcessCrons.js'
import { getSiteConfig } from './services/siteConfig.js'
import pino from 'pino'

const logger = pino({ level: config.app.loglevel || 'info' })

async function main() {
  await connectDB(config)
  // Business info, lead routing: read once so emails use the admin values from the start.
  await getSiteConfig().catch((err) => logger.error({ err }, 'site config not loaded; built-in values for now'))

  const server = http.createServer(app)
  server.listen(config.app.port, () => {
    logger.info(`Server running on port ${config.app.port}`)
    startInProcessCrons(config, logger)
  })

  process.on('SIGINT', () => {
    logger.info('Shutting down')
    server.close(() => process.exit(0))
  })
  process.on('SIGTERM', () => {
    logger.info('Shutting down')
    server.close(() => process.exit(0))
  })
}

main().catch((err) => {
  console.error('Fatal startup error:', err)
  process.exit(1)
})
