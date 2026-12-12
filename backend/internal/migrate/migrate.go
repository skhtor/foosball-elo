// Package migrate applies pending SQL migrations from an fs.FS.
//
// Locking: Run takes a session-level advisory lock on one dedicated
// connection for the whole run. A session lock is chosen over per-file
// transaction locks because the files are applied as a sequence: a second
// process must see the complete result of the first (including the
// schema_migrations table creation) before deciding what is pending.
//
// Atomicity: each file runs in its own transaction together with the insert
// into schema_migrations. Several files wrap themselves in BEGIN/COMMIT; those
// two bare lines are stripped, because a COMMIT inside our transaction would
// end it early and leave the file applied but unrecorded.
package migrate

import (
	"context"
	"fmt"
	"io/fs"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// LockKey is the advisory lock key for migrations. It differs from the
// ratings lock key (0x464f4f53) used by the repository.
const LockKey int64 = 0x4d494752 // "MIGR"

// Run applies every *.sql file in fsys (root directory) that is not yet
// recorded in schema_migrations, in name order. logf may be nil.
// It returns the versions applied by this call.
func Run(ctx context.Context, pool *pgxpool.Pool, fsys fs.FS, logf func(format string, args ...any)) ([]string, error) {
	if logf == nil {
		logf = func(string, ...any) {}
	}

	files, err := fs.Glob(fsys, "*.sql")
	if err != nil {
		return nil, fmt.Errorf("list migrations: %w", err)
	}
	sort.Strings(files)

	conn, err := pool.Acquire(ctx)
	if err != nil {
		return nil, fmt.Errorf("acquire connection: %w", err)
	}
	defer conn.Release()

	if _, err := conn.Exec(ctx, "SELECT pg_advisory_lock($1)", LockKey); err != nil {
		return nil, fmt.Errorf("take migration lock: %w", err)
	}
	defer func() {
		// Use a fresh context so the lock is released even if ctx was cancelled.
		// If unlock fails, drop the connection: closing it releases the lock.
		if _, err := conn.Exec(context.Background(), "SELECT pg_advisory_unlock($1)", LockKey); err != nil {
			_ = conn.Conn().Close(context.Background())
		}
	}()

	if _, err := conn.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
		version TEXT PRIMARY KEY,
		applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`); err != nil {
		return nil, fmt.Errorf("create schema_migrations: %w", err)
	}

	rows, err := conn.Query(ctx, "SELECT version FROM schema_migrations")
	if err != nil {
		return nil, fmt.Errorf("read schema_migrations: %w", err)
	}
	done := map[string]bool{}
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err != nil {
			rows.Close()
			return nil, fmt.Errorf("read schema_migrations: %w", err)
		}
		done[v] = true
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read schema_migrations: %w", err)
	}

	var applied []string
	for _, name := range files {
		version := strings.TrimSuffix(name, ".sql")
		if done[version] {
			continue
		}
		body, err := fs.ReadFile(fsys, name)
		if err != nil {
			return applied, fmt.Errorf("read %s: %w", name, err)
		}
		if err := apply(ctx, conn, version, stripTx(string(body))); err != nil {
			return applied, fmt.Errorf("migration %s failed: %w", name, err)
		}
		logf("applied migration %s", name)
		applied = append(applied, version)
	}

	if len(applied) == 0 {
		logf("schema up to date, 0 applied")
	} else {
		short := make([]string, len(applied))
		for i, v := range applied {
			short[i] = strings.SplitN(v, "_", 2)[0]
		}
		logf("applied %d migrations: %s", len(applied), strings.Join(short, ", "))
	}
	return applied, nil
}

func apply(ctx context.Context, conn *pgxpool.Conn, version, sql string) error {
	tx, err := conn.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background()) //nolint:errcheck // no-op after commit

	// No arguments, so pgx uses the simple protocol and allows many statements.
	if _, err := tx.Exec(ctx, sql); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "INSERT INTO schema_migrations (version) VALUES ($1)", version); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// stripTx removes lines that are only BEGIN; or COMMIT; so the file runs
// inside the runner's transaction.
func stripTx(sql string) string {
	lines := strings.Split(sql, "\n")
	out := lines[:0]
	for _, l := range lines {
		switch strings.ToUpper(strings.TrimSpace(l)) {
		case "BEGIN;", "COMMIT;":
			continue
		}
		out = append(out, l)
	}
	return strings.Join(out, "\n")
}
