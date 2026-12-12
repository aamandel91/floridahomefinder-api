import { Client } from '@elastic/elasticsearch'
import config from '../config.js'

let client: Client | null = null

export function getElasticsearchClient(): Client {
  if (!client) {
    const url = config.elasticsearch.url
    const apiKey = config.elasticsearch.apiKey

    const options: ConstructorParameters<typeof Client>[0] = { node: url }
    if (apiKey) {
      options.auth = { apiKey }
    }

    client = new Client(options)
  }
  return client
}
