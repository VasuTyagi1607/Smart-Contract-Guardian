"""Live progress bus for the audit pipeline.

The pipeline already prints a detailed play-by-play to stdout. We tee that into
an in-memory buffer so the dashboard can stream it and show the audit working in
real time instead of a frozen 'scanning' spinner.
"""
import sys
import time
import threading

_lock = threading.Lock()
_state = {"status": "idle", "lines": [], "started": None}


def reset():
    with _lock:
        _state["status"] = "scanning"
        _state["lines"] = []
        _state["started"] = time.time()


def set_status(status):
    with _lock:
        _state["status"] = status


def add_line(text):
    text = text.rstrip("\n")
    if not text.strip():
        return
    with _lock:
        started = _state["started"] or time.time()
        _state["lines"].append({
            "i": len(_state["lines"]),
            "t": round(time.time() - started, 1),
            "text": text,
        })


def snapshot(since=0):
    with _lock:
        started = _state["started"]
        return {
            "status": _state["status"],
            "elapsed": round(time.time() - started, 1) if started else 0,
            "total": len(_state["lines"]),
            "lines": _state["lines"][since:],
        }


class TeeStdout:
    """Forwards writes to the real stdout AND the progress buffer (line-buffered)."""

    def __init__(self, real):
        self._real = real
        self._buf = ""

    def write(self, s):
        self._real.write(s)
        self._buf += s
        while "\n" in self._buf:
            line, self._buf = self._buf.split("\n", 1)
            add_line(line)
        return len(s)

    def flush(self):
        self._real.flush()

    def __getattr__(self, name):
        return getattr(self._real, name)


class capture:
    """Context manager: tee stdout into the progress buffer for the duration."""

    def __enter__(self):
        self._old = sys.stdout
        sys.stdout = TeeStdout(self._old)
        return self

    def __exit__(self, *exc):
        if getattr(sys.stdout, "_buf", ""):
            add_line(sys.stdout._buf)
        sys.stdout = self._old
        return False
