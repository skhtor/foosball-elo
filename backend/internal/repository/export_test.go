package repository

import "time"

// SetNow swaps the API clock for tests and returns a function that restores it.
func SetNow(f func() time.Time) func() {
	old := now
	now = f
	return func() { now = old }
}
