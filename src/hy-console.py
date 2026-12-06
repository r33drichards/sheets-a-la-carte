"""Hy session plus worksheet bridge. A run stages edits; the UI commits them."""
import contextlib
import io
import json
import math
import re
import sys
import types

import hy

MAX_RANGE = 10000
_read_only = False
_workbook = {}
_edits = {}
_module = types.ModuleType("workbook_repl")
sys.modules[_module.__name__] = _module
_scope = _module.__dict__


def address(key):
    match = re.fullmatch(r"([A-Za-z]{1,3})([1-9][0-9]{0,6})", str(key).strip())
    if not match:
        raise ValueError(f"Invalid cell address: {key}")
    col = 0
    for c in match[1].upper():
        col = col * 26 + ord(c) - 64
    row = int(match[2])
    if row > 1048576 or col > 16384:
        raise ValueError(f"Cell outside A1:XFD1048576: {key}")
    return row - 1, col - 1


def label(row, col):
    if not (0 <= row < 1048576 and 0 <= col < 16384):
        raise ValueError("Write would extend beyond the address space")
    s, i = "", col + 1
    while i:
        i, mod = divmod(i - 1, 26)
        s = chr(65 + mod) + s
    return s + str(row + 1)


def cell_text(value):
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, float) and not math.isfinite(value):
        return "" if math.isnan(value) else str(value)
    raw = str(value)
    if len(raw) > 512:
        raise ValueError("A cell can hold at most 512 characters")
    return raw


def literal(raw):
    if raw == "":
        return None
    if raw.upper() in ("TRUE", "FALSE"):
        return raw.upper() == "TRUE"
    try:
        return int(raw)
    except ValueError:
        try:
            n = float(raw)
            return n if math.isfinite(n) else raw
        except ValueError:
            return raw


class Grid:
    def __init__(self, name):
        self.name = name

    def _address(self, key):
        return label(*address(key))

    def raw(self, key):
        k = self._address(key)
        return _edits.get((self.name, k), _workbook[self.name].get(k, {}).get("raw", ""))

    def get(self, key):
        k = self._address(key)
        if (self.name, k) in _edits:
            return literal(_edits[self.name, k])
        return _workbook[self.name].get(k, {}).get("value")

    def put(self, key, value):
        if _read_only:
            raise RuntimeError("Hy cell formulas are read-only. Use the Hy console to edit cells.")
        k = self._address(key)
        if self.name not in _workbook:
            raise KeyError(self.name)
        if len(_edits) >= MAX_RANGE and (self.name, k) not in _edits:
            raise ValueError("One run can edit at most 10,000 cells")
        _edits[self.name, k] = cell_text(value)

    def values(self, region):
        start, sep, stop = region.partition(":")
        r1, c1 = address(start)
        r2, c2 = address(stop if sep else start)
        if r2 < r1 or c2 < c1 or (r2 - r1 + 1) * (c2 - c1 + 1) > MAX_RANGE:
            raise ValueError("Use a forward range of at most 10,000 cells")
        return [[self.get(label(r, c)) for c in range(c1, c2 + 1)] for r in range(r1, r2 + 1)]

    def write(self, start, rows):
        r0, c0 = address(start)
        for r, row in enumerate(rows):
            for c, value in enumerate(row):
                self.put(label(r0 + r, c0 + c), value)

    def frame(self, region, headers=False):
        """Return a pandas DataFrame. Enable pandas before calling."""
        pd = _scope.get("pd")
        if pd is None:
            raise RuntimeError("Enable pandas in the console first")
        data = self.values(region)
        if headers:
            return pd.DataFrame(data[1:], columns=data[0])
        return pd.DataFrame(data)

    def write_frame(self, start, df, headers=True):
        if headers:
            r, c = address(start)
            self.write(start, [[str(name) for name in df.columns]])
            start = label(r + 1, c) if len(df) else start
        self.write(start, df.astype(object).where(df.notna(), None).itertuples(index=False, name=None))

    __getitem__ = get
    __setitem__ = put

    def __repr__(self):
        return f"<Grid {self.name}>"


class Output(io.StringIO):
    def write(self, text):
        remaining = max(0, 16000 - self.tell())
        super().write(text[:remaining])
        return len(text)


def run_hy(source, workbook_json, active, mode):
    import numpy as np
    import pandas as pd

    global _workbook, _edits, _read_only
    _read_only = mode == "cell"
    old_names = _workbook.keys()
    _workbook, _edits = json.loads(workbook_json), {}
    for name in old_names - _workbook.keys():
        _scope.pop(name, None)
    grids = {name: Grid(name) for name in _workbook}
    _scope.update(grids)
    _scope["grids"] = grids
    _scope["grid"] = grids[active]
    _scope["pd"] = pd
    module = types.ModuleType("workbook_cell") if _read_only else _module
    scope = module.__dict__
    if _read_only:
        scope.update(grids, grids=grids, grid=grids[active], pd=pd)
    out = Output()
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            result = None
            for form in hy.read_many(source):
                result = hy.eval(form, globals=scope, locals=scope, module=module)
        if _read_only:
            if isinstance(result, np.generic):
                result = result.item()
            if result is None:
                value = ""
            elif isinstance(result, bool):
                value = "TRUE" if result else "FALSE"
            elif isinstance(result, (int, float)) and math.isfinite(float(result)):
                value = str(result)
            else:
                # A leading apostrophe feeds text to the engine without interpreting it as a formula.
                value = "'" + (result if isinstance(result, str) else repr(result))[:511]
            return json.dumps({"text": out.getvalue(), "value": value, "edits": []})
        return json.dumps({
            "text": out.getvalue() + (repr(result)[:16000] if result is not None else ""),
            "edits": [[name, key, raw] for (name, key), raw in _edits.items()],
        })
    except BaseException as ex:
        return json.dumps({"text": out.getvalue(), "error": f"{type(ex).__name__}: {ex}"[:1000], "edits": []})
    finally:
        _read_only = False
