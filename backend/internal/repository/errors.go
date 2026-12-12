package repository

import (
	"errors"
	"fmt"
)

// Kinds of expected failure. Handlers map these to 404, 400 and 409.
var (
	ErrNotFound = errors.New("not found")
	ErrInvalid  = errors.New("invalid input")
	ErrConflict = errors.New("conflict")
)

// Error is a failure the client should see. Message is safe to return as-is.
// Anything that is not an *Error is treated as an internal failure.
type Error struct {
	Kind    error
	Message string
	// Details is optional extra data for the client, sent as "details".
	Details any
}

func (e *Error) Error() string { return e.Message }
func (e *Error) Unwrap() error { return e.Kind }

func notFound(format string, args ...any) error {
	return &Error{Kind: ErrNotFound, Message: fmt.Sprintf(format, args...)}
}

func invalid(format string, args ...any) error {
	return &Error{Kind: ErrInvalid, Message: fmt.Sprintf(format, args...)}
}

func conflict(format string, args ...any) error {
	return &Error{Kind: ErrConflict, Message: fmt.Sprintf(format, args...)}
}

func conflictWith(details any, format string, args ...any) error {
	return &Error{Kind: ErrConflict, Message: fmt.Sprintf(format, args...), Details: details}
}
