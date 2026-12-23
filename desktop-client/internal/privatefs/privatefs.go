// Package privatefs creates files and directories with private permissions.
package privatefs

import (
	"os"
	"path/filepath"
)

const (
	// DirMode is used when privatefs creates a parent directory.
	DirMode os.FileMode = 0o700
	// FileMode is used when privatefs creates a file.
	FileMode os.FileMode = 0o600
)

// renameFile is a test seam for proving that a failed rename preserves the
// destination instead of leaving a partially written file.
var renameFile = os.Rename

// MkdirAll creates path and its parents with DirMode. Existing directories
// keep their current permissions.
func MkdirAll(path string) error {
	return os.MkdirAll(path, DirMode)
}

// OpenFile creates the parent directory when needed and opens path with
// FileMode. The mode argument is used only when the file is created; opening
// an existing file does not change its permissions.
func OpenFile(path string, flag int) (*os.File, error) {
	if err := MkdirAll(filepath.Dir(path)); err != nil {
		return nil, err
	}
	return os.OpenFile(path, flag, FileMode)
}

// Create creates or truncates path with private permissions.
func Create(path string) (*os.File, error) {
	return OpenFile(path, os.O_RDWR|os.O_CREATE|os.O_TRUNC)
}

// WriteFile atomically replaces path with data. The temporary file is created
// in the destination directory so the rename stays on the same filesystem.
func WriteFile(path string, data []byte) error {
	dir := filepath.Dir(path)
	if err := MkdirAll(dir); err != nil {
		return err
	}

	temp, err := os.CreateTemp(dir, "."+filepath.Base(path)+"-*")
	if err != nil {
		return err
	}
	tempPath := temp.Name()
	defer os.Remove(tempPath)
	defer temp.Close()

	if err := temp.Chmod(FileMode); err != nil {
		return err
	}
	if _, err := temp.Write(data); err != nil {
		return err
	}
	if err := temp.Sync(); err != nil {
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	return renameFile(tempPath, path)
}
