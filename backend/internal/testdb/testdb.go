// Package testdb gives each test its own throwaway Postgres schema with the
// project migrations applied. Tests skip when TEST_DATABASE_URL is not set.
package testdb

import (
	"context"
	"fmt"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/sassoonkuyumcian/foosball-elo/internal/migrate"
	"github.com/sassoonkuyumcian/foosball-elo/migrations"
)

var counter atomic.Int64

// New returns a pool whose search_path points at a fresh schema with all
// migrations applied by the embedded runner. The schema is dropped when the
// test ends.
func New(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool := NewEmpty(t)
	if _, err := migrate.Run(context.Background(), pool, migrations.FS, nil); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return pool
}

// NewEmpty is like New but applies no migrations.
func NewEmpty(t *testing.T) *pgxpool.Pool {
	t.Helper()

	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping database test")
	}

	ctx := context.Background()
	schema := fmt.Sprintf("t_%d_%d", time.Now().UnixNano(), counter.Add(1))

	admin, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatalf("connect admin: %v", err)
	}
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		admin.Close()
		t.Fatalf("create schema: %v", err)
	}

	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		admin.Close()
		t.Fatalf("parse config: %v", err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	cfg.MaxConns = 10
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		admin.Close()
		t.Fatalf("connect pool: %v", err)
	}

	t.Cleanup(func() {
		pool.Close()
		_, _ = admin.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE")
		admin.Close()
	})

	return pool
}
