package privatefs

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func assertPrivateMode(t *testing.T, path string, directory bool) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Log("POSIX permission assertion skipped on Windows; the folder ACL is the effective protection")
		return
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat %s: %v", path, err)
	}
	if directory && !info.IsDir() {
		t.Fatalf("%s is not a directory", path)
	}
	if !directory && info.IsDir() {
		t.Fatalf("%s is a directory", path)
	}
	mode := info.Mode().Perm()
	if mode&0o077 != 0 {
		t.Fatalf("%s mode = %#o, group/other permissions must be empty", path, mode)
	}
	if directory && mode&0o700 != 0o700 {
		t.Fatalf("directory %s mode = %#o, want owner rwx", path, mode)
	}
	if !directory && mode&0o600 != 0o600 {
		t.Fatalf("file %s mode = %#o, want owner rw", path, mode)
	}
}

func TestPrivateModesAreNamedConstants(t *testing.T) {
	if FileMode != 0o600 {
		t.Fatalf("FileMode = %#o, want 0600", FileMode)
	}
	if DirMode != 0o700 {
		t.Fatalf("DirMode = %#o, want 0700", DirMode)
	}
}

func TestOpenFileCreatesPrivateFileAndParent(t *testing.T) {
	path := filepath.Join(t.TempDir(), "nested", "client.log")
	file, err := OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC)
	if err != nil {
		t.Fatalf("OpenFile: %v", err)
	}
	if _, err := file.Write([]byte("log line")); err != nil {
		t.Fatalf("write: %v", err)
	}
	if err := file.Close(); err != nil {
		t.Fatalf("close: %v", err)
	}
	assertPrivateMode(t, path, false)
	assertPrivateMode(t, filepath.Dir(path), true)
}

func TestOpenFileExistingKeepsMode(t *testing.T) {
	path := filepath.Join(t.TempDir(), "existing.log")
	if err := os.WriteFile(path, []byte("old"), 0o644); err != nil {
		t.Fatalf("create fixture: %v", err)
	}
	file, err := OpenFile(path, os.O_WRONLY|os.O_TRUNC)
	if err != nil {
		t.Fatalf("OpenFile existing: %v", err)
	}
	if err := file.Close(); err != nil {
		t.Fatalf("close: %v", err)
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(path)
		if err != nil {
			t.Fatalf("stat existing: %v", err)
		}
		if got := info.Mode().Perm(); got != 0o644 {
			t.Fatalf("existing mode changed to %#o; OpenFile must preserve it", got)
		}
	} else {
		t.Log("POSIX existing-mode assertion skipped on Windows")
	}
}

func TestOpenFileAppendAndTruncate(t *testing.T) {
	path := filepath.Join(t.TempDir(), "commands.gob")
	file, err := Create(path)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if _, err := file.Write([]byte("first")); err != nil {
		t.Fatalf("write first: %v", err)
	}
	if err := file.Close(); err != nil {
		t.Fatalf("close first: %v", err)
	}

	file, err = OpenFile(path, os.O_APPEND|os.O_WRONLY)
	if err != nil {
		t.Fatalf("open append: %v", err)
	}
	if _, err := file.Write([]byte(" second")); err != nil {
		t.Fatalf("append: %v", err)
	}
	if err := file.Close(); err != nil {
		t.Fatalf("close append: %v", err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read append: %v", err)
	}
	if string(data) != "first second" {
		t.Fatalf("append content = %q", data)
	}

	file, err = OpenFile(path, os.O_TRUNC|os.O_WRONLY)
	if err != nil {
		t.Fatalf("open truncate: %v", err)
	}
	if err := file.Close(); err != nil {
		t.Fatalf("close truncate: %v", err)
	}
	data, err = os.ReadFile(path)
	if err != nil {
		t.Fatalf("read truncate: %v", err)
	}
	if len(data) != 0 {
		t.Fatalf("truncate left %d bytes", len(data))
	}
}

func TestWriteFileReplacesAtomicallyAndCleansTemp(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "window.json")
	if err := WriteFile(path, []byte("old")); err != nil {
		t.Fatalf("first WriteFile: %v", err)
	}
	if err := WriteFile(path, []byte("new")); err != nil {
		t.Fatalf("second WriteFile: %v", err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	if string(data) != "new" {
		t.Fatalf("content = %q, want new", data)
	}
	assertPrivateMode(t, path, false)
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".window.json-") {
			t.Fatalf("temporary file left behind: %s", entry.Name())
		}
	}
}

func TestWriteFileInjectedRenameFailurePreservesDestination(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "window.json")
	if err := WriteFile(path, []byte("old")); err != nil {
		t.Fatalf("create original: %v", err)
	}
	originalRename := renameFile
	renameFile = func(_, _ string) error { return errors.New("injected rename failure") }
	t.Cleanup(func() { renameFile = originalRename })

	if err := WriteFile(path, []byte("new")); err == nil {
		t.Fatal("WriteFile succeeded despite injected rename failure")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read destination: %v", err)
	}
	if string(data) != "old" {
		t.Fatalf("destination changed after failed rename: %q", data)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".window.json-") {
			t.Fatalf("temporary file left behind: %s", entry.Name())
		}
	}
}

func TestWriteFileRenameFailureLeavesNoPartialFile(t *testing.T) {
	dir := t.TempDir()
	destination := filepath.Join(dir, "destination")
	if err := os.Mkdir(destination, 0o700); err != nil {
		t.Fatalf("make destination directory: %v", err)
	}
	if err := WriteFile(destination, []byte("must not become a partial file")); err == nil {
		t.Fatal("WriteFile succeeded with a directory as destination")
	}
	info, err := os.Stat(destination)
	if err != nil {
		t.Fatalf("stat destination: %v", err)
	}
	if !info.IsDir() {
		t.Fatal("destination was replaced by a file after rename failure")
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".destination-") {
			t.Fatalf("temporary file left behind: %s", entry.Name())
		}
	}
}
