/**
 * Test-only: placeholder values for the env vars config.ts asserts at import,
 * so MCP tests can import modules that read config. Import it first.
 * Real values are never needed: these tests make no Repliers or Mapbox calls.
 */
for (const key of ['MAPBOX_ACCESS_TOKEN', 'REPLIERS_API_KEY', 'JWT_PRIVATE_KEY', 'JWT_PUBLIC_KEY']) {
  if (!process.env[key]) process.env[key] = `test-${key.toLowerCase()}`
}
process.env['APP_TENANT'] ??= 'floridahomefinder'

export {}
