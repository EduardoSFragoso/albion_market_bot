package privatefs

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

var exemptFileCreationDirs = []string{
	"internal/privatefs",
	"internal/marketarchive",
	"internal/preferences",
}

func isExemptFileCreationPath(path string) bool {
	path = filepath.ToSlash(path)
	for _, dir := range exemptFileCreationDirs {
		if path == dir || strings.HasPrefix(path, dir+"/") {
			return true
		}
	}
	return false
}

func literalFileMode(expr ast.Expr) (os.FileMode, bool) {
	literal, ok := expr.(*ast.BasicLit)
	if !ok || literal.Kind != token.INT {
		return 0, false
	}
	value, err := strconv.ParseInt(literal.Value, 0, 32)
	if err != nil {
		return 0, false
	}
	return os.FileMode(value), true
}

func fileCreationCallError(call *ast.CallExpr, fset *token.FileSet, path string) error {
	selector, ok := call.Fun.(*ast.SelectorExpr)
	if !ok {
		return nil
	}
	pkg, ok := selector.X.(*ast.Ident)
	if !ok || pkg.Name != "os" {
		return nil
	}

	name := selector.Sel.Name
	modeIndex := -1
	directory := false
	switch name {
	case "Create":
		// os.Create always uses 0666 before umask and has no mode argument.
	case "OpenFile", "WriteFile":
		modeIndex = 2
	case "MkdirAll", "Mkdir":
		modeIndex = 1
		directory = true
	default:
		return nil
	}
	if isExemptFileCreationPath(path) {
		return nil
	}

	position := fset.Position(call.Pos())
	if name == "Create" {
		return fmt.Errorf("%s:%d: direct os.Create is not allowed outside privatefs", position.Filename, position.Line)
	}
	if len(call.Args) <= modeIndex {
		return fmt.Errorf("%s:%d: direct os.%s is missing its mode argument", position.Filename, position.Line, name)
	}
	mode, ok := literalFileMode(call.Args[modeIndex])
	if !ok {
		return fmt.Errorf("%s:%d: direct os.%s must use an explicit private literal; use privatefs", position.Filename, position.Line, name)
	}
	if directory && mode != 0o700 {
		return fmt.Errorf("%s:%d: direct os.%s mode is %#o, want 0700", position.Filename, position.Line, name, mode)
	}
	if !directory && mode != 0o600 && mode != 0o700 {
		return fmt.Errorf("%s:%d: direct os.%s mode is %#o, want 0600 or 0700", position.Filename, position.Line, name, mode)
	}
	return nil
}

func TestProductionFileCreationUsesPrivateModes(t *testing.T) {
	root, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatalf("resolve desktop-client root: %v", err)
	}
	err = filepath.WalkDir(root, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			switch entry.Name() {
			case ".git", "node_modules", "dist", "frontend":
				return filepath.SkipDir
			}
			return nil
		}
		if entry.Name() == "" || !strings.HasSuffix(entry.Name(), ".go") || strings.HasSuffix(entry.Name(), "_test.go") {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		fset := token.NewFileSet()
		file, err := parser.ParseFile(fset, path, nil, 0)
		if err != nil {
			return err
		}
		ast.Inspect(file, func(node ast.Node) bool {
			if call, ok := node.(*ast.CallExpr); ok {
				if err := fileCreationCallError(call, fset, filepath.ToSlash(rel)); err != nil {
					t.Error(err)
				}
			}
			return true
		})
		return nil
	})
	if err != nil {
		t.Fatalf("walk desktop-client Go sources: %v", err)
	}
}

func parseFileCreationCall(t *testing.T, statement string) (*ast.CallExpr, *token.FileSet) {
	t.Helper()
	fset := token.NewFileSet()
	source := "package fixture\nimport \"os\"\nfunc f() { " + statement + " }"
	file, err := parser.ParseFile(fset, "fixture.go", source, 0)
	if err != nil {
		t.Fatalf("parse fixture: %v", err)
	}
	var call *ast.CallExpr
	ast.Inspect(file, func(node ast.Node) bool {
		if candidate, ok := node.(*ast.CallExpr); ok {
			call = candidate
		}
		return true
	})
	if call == nil {
		t.Fatal("fixture contains no call")
	}
	return call, fset
}

func TestFileCreationCallRejectsNonPrivateModes(t *testing.T) {
	tests := []struct {
		name      string
		statement string
		wantError bool
	}{
		{name: "file 0644", statement: `os.OpenFile("x", os.O_CREATE, 0644)`, wantError: true},
		{name: "file 0600", statement: `os.OpenFile("x", os.O_CREATE, 0600)`},
		{name: "directory 0755", statement: `os.MkdirAll("x", 0755)`, wantError: true},
		{name: "directory 0700", statement: `os.MkdirAll("x", 0700)`},
		{name: "create", statement: `os.Create("x")`, wantError: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			call, fset := parseFileCreationCall(t, tt.statement)
			err := fileCreationCallError(call, fset, "client/config.go")
			if (err != nil) != tt.wantError {
				t.Fatalf("error = %v, wantError = %v", err, tt.wantError)
			}
			if tt.wantError && !strings.Contains(err.Error(), "fixture.go:") {
				t.Fatalf("error does not identify fixture file and line: %v", err)
			}
		})
	}
}
