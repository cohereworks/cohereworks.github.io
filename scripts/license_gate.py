#!/usr/bin/env python3
"""Delivery gate: fail loudly while owner decisions about license or delivery are open.

Reads .cohere/release.json. Standard library only.

  python3 scripts/license_gate.py          # exit 1 if any decision is open
  python3 scripts/license_gate.py --warn   # report open decisions, exit 0 (ordinary CI)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / ".cohere" / "release.json"
DELIVERY = {"public", "private"}
PROPRIETARY = "LicenseRef-Proprietary"


def problems() -> list[str]:
    if not CONFIG.is_file():
        return [f"{CONFIG.relative_to(ROOT)} is missing"]
    data = json.loads(CONFIG.read_text(encoding="utf-8"))
    found: list[str] = []

    delivery = data.get("delivery")
    if delivery not in DELIVERY:
        found.append(
            f'delivery is "{delivery}": decide whether this candidate ships '
            'publicly ("public") or by private delivery ("private")'
        )

    lic = data.get("license") or {}
    if lic.get("status") != "decided":
        found.append(
            f'license.status is "{lic.get("status")}": choose an SPDX license '
            f'or a private license ("{PROPRIETARY}") and set status to "decided"'
        )
    else:
        spdx, file = lic.get("spdx"), lic.get("file")
        if not spdx:
            found.append("license.status is decided but license.spdx is empty")
        if not file or not (ROOT / file).is_file():
            found.append(f'license.file "{file}" does not exist in the repository')
        if (delivery == "public" and spdx == PROPRIETARY
                and lic.get("publicProprietaryConfirmed") is not True):
            found.append("public delivery under a proprietary license needs explicit terms; "
                         "confirm by setting license.publicProprietaryConfirmed to true")
    return found


def main() -> int:
    warn_only = "--warn" in sys.argv[1:]
    found = problems()
    if not found:
        print("delivery gate: license and delivery decisions are recorded")
        return 0
    bar = "!" * 72
    print(bar)
    print("DELIVERY BLOCKED: OWNER DECISION REQUIRED")
    for item in found:
        print(f"  - {item}")
        level = "warning" if warn_only else "error"
        print(f"::{level} title=Delivery blocked::{item}")
    print("Record the decision in .cohere/release.json. Nothing else can clear this gate.")
    print(bar)
    return 0 if warn_only else 1


if __name__ == "__main__":
    sys.exit(main())
