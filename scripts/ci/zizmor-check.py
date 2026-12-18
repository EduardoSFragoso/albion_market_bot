#!/usr/bin/env python3
# Compara os achados do zizmor (JSON) com a baseline versionada.
# Falha (exit 1) apenas se aparecer achado que NÃO está na baseline —
# achados pré-existentes ficam registrados em scripts/ci/zizmor-baseline.json
# e continuam visíveis no log (nada é suprimido). Para regenerar a baseline:
#   zizmor --offline --format=json .github/workflows > /tmp/z.json
#   python3 scripts/ci/zizmor-check.py --write-baseline /tmp/z.json scripts/ci/zizmor-baseline.json
import json
import sys


def normalize_path(p: str) -> str:
    return p.replace("\\", "/")


def load_findings(path):
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    out = set()
    for finding in data:
        ident = finding["ident"]
        for loc in finding.get("locations", []):
            concrete = loc.get("concrete", {})
            start = concrete.get("location", {}).get("start_point", {})
            row = start.get("row", -1)
            symbolic = loc.get("symbolic", {}).get("key", {}).get("Local", {})
            vpath = symbolic.get("verbatim_path", "?")
            out.add(f"{ident}|{normalize_path(vpath)}|{row}")
    return out


def main():
    args = sys.argv[1:]
    if not args:
        print("uso: zizmor-check.py <zizmor.json> <baseline.json>", file=sys.stderr)
        return 2
    if args[0] == "--write-baseline":
        current = load_findings(args[1])
        with open(args[2], "w", encoding="utf-8", newline="\n") as f:
            json.dump(sorted(current), f, indent=1)
            f.write("\n")
        print(f"baseline gravada: {len(current)} achados")
        return 0
    current = load_findings(args[0])
    with open(args[1], encoding="utf-8") as f:
        baseline = set(json.load(f))
    new = sorted(current - baseline)
    stale = sorted(baseline - current)
    if stale:
        print(f"aviso: {len(stale)} achado(s) da baseline sumiram (regenere a baseline):")
        for s in stale:
            print(f"  - {s}")
    if new:
        print(f"FALHA: {len(new)} achado(s) NOVO(S) do zizmor (não estão na baseline):")
        for s in new:
            print(f"  + {s}")
        return 1
    print(f"zizmor: {len(current)} achado(s), todos pré-existentes (baseline) — ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
