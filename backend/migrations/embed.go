// Package migrations embeds the SQL migration files so the API binary can
// apply them itself. The files must live in this directory because go:embed
// cannot reach outside the package directory.
package migrations

import "embed"

// FS holds every *.sql file, at the root of the file system.
//
//go:embed *.sql
var FS embed.FS
