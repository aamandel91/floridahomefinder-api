// Narrow req.query value types to string | undefined to avoid widespread casting
// at every req.query.xxx call site during migration.
declare module 'qs' {
  interface ParsedQs {
    [key: string]: string | undefined
  }
}

export {}
