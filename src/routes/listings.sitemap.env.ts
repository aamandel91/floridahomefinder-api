/** Loaded before the sitemap HTTP test so Keyv does not open a Mongo pool. */
process.env['MONGODB_URI'] = ''
