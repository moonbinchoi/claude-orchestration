"""Runs sift.py from the command line and compares it with known values. Usage: python test_sift.py"""
import os, re, shutil, subprocess, sys, tempfile, time
from pathlib import Path

SIFT = Path(__file__).with_name("sift.py")
LAST = re.compile(r"total=(\d+) matched=(\d+) excluded=(\d+) errors=(\d+)(?: exit=(\d+))? raw=(.+)\n\Z")
CUT = re.compile(r"\n\[\.\.\. (\d+) characters cut; [^\]\n]*raw=[^\]\n]*\]\n")
tmp = tempfile.TemporaryDirectory()
D = Path(tmp.name).resolve()
ENV = {**os.environ, "TMPDIR": str(D), "TEMP": str(D), "TMP": str(D)}


def raw_run(*args, stdin=b""):
    p = subprocess.run([sys.executable, SIFT, *map(str, args)], input=stdin, capture_output=True, env=ENV, cwd=D)
    assert b"\r" not in p.stdout, p.stdout[:200]
    return p.returncode, p.stdout.decode("utf-8"), p.stderr.decode("utf-8", "replace")


def run(*args, stdin=b""):
    code, out, err = raw_run(*args, stdin=stdin)
    m = LAST.search(out)
    assert m, (args, code, out[-400:], err[-400:])
    last = dict(zip(("total", "matched", "excluded", "errors", "exit"), (None if v is None else int(v) for v in m.groups()[:5])), raw=m[6])
    assert last["total"] == last["matched"] + last["excluded"] + last["errors"], last
    assert len(out.encode()) <= 9500, len(out.encode())  # the harness limit counts UTF-8 bytes
    return code, out, last


def counts(last):
    return tuple(last[k] for k in ("total", "matched", "excluded", "errors"))


def file(name, content):
    p = D / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(content if isinstance(content, bytes) else content.encode("utf-8"))
    return p


def test_keep():
    f = file("keep.log", "".join(f"{'ERR' if i % 4 == 0 else 'ok'} line {i}\n" for i in range(20)))
    code, out, last = run("--keep", "ERR", f)
    assert code == 0 and counts(last) == (20, 5, 15, 0) and last["exit"] is None
    assert last["raw"] == f.as_posix() and out.count("ERR line") == 5 and "ok line" not in out


def test_records():
    recs = []
    for i in range(20):
        recs.append(f"--- req={i}\nservice=a\n" + ("" if i in (3, 17) else f"status={'ERROR' if i % 4 == 0 else 'OK'}\n"))
    code = b"""
n = 0
def rec(r):
    global n
    if "status=" not in r: raise ValueError("no status")
    n += "status=ERROR" in r
    return "status=ERROR" in r
def end(rows, errors): return f"failed: {n} rows={len(rows)} errors={len(errors)}"
"""
    rc, out, last = run("--start", "^--- ", "--py", "-", file("records.log", "".join(recs)), stdin=code)
    assert rc == 0 and counts(last) == (20, 5, 13, 2) and "failed: 5 rows=5 errors=2" in out
    errors = [l for l in out.splitlines() if l.startswith("error: ")]
    assert len(errors) == 2 and all("no status" in e for e in errors) and ":10:" in errors[0], errors


def test_rec_values():
    code = "v = iter(['x', '', True, 0, None, False])\ndef rec(r): return next(v)"
    _, out, last = run("--py", code, file("values.log", "a\nb\nc\nd\ne\nf\n"))
    assert counts(last) == (6, 4, 2, 0) and out.splitlines()[:-1] == ["x"], out


def test_end_cannot_change_counts():
    code = "def rec(r):\n if r == 'bad': raise ValueError(r)\n return r\ndef end(rows, errors): rows.clear(); errors.clear()"
    rc, out, last = run("--py", code, file("mutate.log", "a\nbad\n"))
    assert rc == 0 and counts(last) == (2, 1, 0, 1), out


def test_end_lists():
    f = file("lists.log", b"# s\n# z\n# e\n# boom\n" + b"x" * 500 + b"\n# bad\n\xff\xff\n")
    code = """
def rec(r):
    key = r.split()[1]
    if key == "boom": raise ValueError(key)
    return {"s": "str", "z": 0, "e": []}[key]
def end(rows, errors): return ascii((rows, errors))
"""
    _, out, last = run("--start", "^#", "--py", code, f)
    errors = [(str(f), 4, "ValueError: boom", "# boom\n" + "x" * 500),
              (str(f), 6, "neither UTF-8 nor cp949", "# bad\n\ufffd\ufffd")]
    assert counts(last) == (5, 3, 0, 2) and out.splitlines()[0] == ascii((["str", 0, []], errors)), ascii(out)
    assert [l[:7] for l in out.splitlines()[1:-1]] == ["error: "] * 2, ascii(out)


def test_end_unopenable():
    none = D / "lists-none.log"
    code = "def rec(r): return True\ndef end(rows, errors): return ascii([(p, l, t) for p, l, why, t in errors])"
    _, out, last = run("--py", code, none)
    assert counts(last) == (1, 0, 0, 1) and out.splitlines()[0] == ascii([(str(none), 0, "")]), out


def test_print_without_newline():
    _, out, _ = run("--py", "def rec(r): print(r, end='')", file("nonl.log", "a\n"))
    assert out.startswith("a\ntotal="), out


def test_globals():
    a, b = file("g/a.log", "1\n2\n"), file("g/b.log", "3\n")
    _, out, _ = run("--py", "def rec(r): return f'{path}:{line}'", a, b)
    assert out.splitlines()[:-1] == [f"{a}:1", f"{a}:2", f"{b}:1"], out


def test_preamble():
    assert counts(run("--start", "^#", file("pre1.log", "\nnoise\n# a\n1\n# b\n"))[2]) == (3, 2, 0, 1)
    assert counts(run("--start", "^#", file("pre2.log", "\n\n# a\n1\n# b\n"))[2]) == (2, 2, 0, 0)


def test_whole():
    assert counts(run("--whole", "--keep", "b", file("whole.log", "a\nb\nc\n"))[2]) == (1, 1, 0, 0)


def test_encodings():
    text = "환불 신청\n다른 줄\n"
    for name, data in {"utf8": text.encode(), "bom": text.encode("utf-8-sig"), "cp949": text.encode("cp949"),
                       "utf16": b"\xff\xfe" + text.encode("utf-16-le")}.items():
        _, out, last = run("--keep", "^환불", file(name + ".txt", data))
        assert counts(last) == (2, 1, 1, 0) and out.splitlines()[0] == "환불 신청", (name, out)


def test_mixed():
    _, out, last = run(file("mixed.txt", "가나\n".encode() + "다라\n".encode("cp949") + b"\xff\xff\n"))
    assert counts(last) == (3, 2, 0, 1) and out.startswith("가나\n다라\n") and ":3:" in out, out
    last = run(file("nobom.txt", "abc\ndef\n".encode("utf-16-le")))[2]
    assert last["errors"] == last["total"] >= 2, last


def test_separators():
    _, out, last = run("--py", "def rec(r): return ascii(r)", file("sep.txt", "a\u2028b\x0bc\r\nd\n"))
    assert last["total"] == 2 and out.splitlines()[0] == r"'a\u2028b\x0bc'", out


def test_many_files():
    fs = [file(f"many/{d}/x.log", f"hit {d}\nmiss\n") for d in "abc"]
    _, out, last = run("--keep", "hit", *fs, D / "many/none.log")
    assert counts(last) == (7, 3, 3, 1) and last["raw"] == f"{(D / 'many').as_posix()} (4 files)", last
    assert all(f"{f}: hit" in out for f in fs)


def test_command():
    child = "import sys; print('one'); print('two'); sys.stdout.flush(); print('three', file=sys.stderr); sys.exit(7)"
    code, _, last = run("--", sys.executable, "-c", child)
    assert code == 7 and last["total"] == 3 and last["exit"] == 7, last
    assert "/claude/sift/" in last["raw"] and Path(last["raw"]).read_text().split() == ["one", "two", "three"]


def test_no_filter():
    child = file("long.py", "print('first line')\nfor i in range(600): print('x' * 50)\nprint('FAILED (failures=2)')\nraise SystemExit(1)\n")
    code, out, last = run("--", sys.executable, child)
    assert code == 1 and last["exit"] == 1 and out.startswith("first line\n") and "FAILED (failures=2)" in out
    assert len(Path(last["raw"]).read_text()) > 30_000


def test_cap():
    lines = "".join(f"{i:05d} " + "y" * 94 + "\n" for i in range(5000))
    big = "z" * 200_000
    noisy = "".join(f"bad {i} " + "e" * 5000 + "\n" for i in range(5)) + lines
    korean = ("가" * 29 + "\n") * 300
    cases = [((file("lines.txt", lines),), lines), ((file("korean.txt", korean),), korean), (("--whole", file("big.txt", big)), big + "\n"),
             (("--py", "print('p' * 50000)\ndef rec(r): return False", file("one.txt", "a\n")), "p" * 50000 + "\n"),
             (("--py", "def rec(r):\n    if r[:3] == 'bad': raise ValueError(r)\n    return r", file("noisy.txt", noisy)), lines)]
    for args, body in cases:
        _, out, last = run(*args)
        m = CUT.search(out)
        errors = "".join(l + "\n" for l in out.splitlines() if l.startswith("error: "))
        tail = LAST.sub("", out[m.end():])
        if errors:
            assert last["errors"] == 5 and errors.count("\n") == 3 and all(len(l) <= 200 for l in errors.splitlines())
            assert tail.endswith(errors)
            tail = tail[:-len(errors)]
        head = out[:m.start()]
        assert body.startswith(head) and tail and body.endswith(tail)
        h, t = len(head.encode()), len(tail.encode())
        if "--py" in args:  # filtered: the first 6,000 bytes, the rest from the end
            assert 5998 <= h <= 6000, (h, t)
        else:  # unfiltered: about 1/3 from the start, 2/3 from the end
            assert h + t > 9000 and abs(t - 2 * h) <= 10, (h, t)
        assert len(head) + int(m[1]) + len(tail) == len(body), (m[1], len(tail), len(body))


def test_bad_args():
    mark = D / "ran"
    cmd = ("--", sys.executable, "-c", f"open({str(mark)!r}, 'w')")
    f = file("ok.txt", "a\n")
    for args in (("--keep", "(", *cmd), ("--py", "def rec(r) return", *cmd), ("--py", "x = 1", *cmd), ("--start", "(", *cmd),
                 (f, *cmd), ("--", "no-such-program-xyz"), ("--",), ()):
        code, out, err = raw_run(*args)
        assert code == 2 and (out + err).strip() and not mark.exists() and "can't open file" not in err, (args, code, out, err)
    code, out, err = raw_run("--py", "def rec(r): return True\ndef end(): pass", *cmd)
    assert code == 2 and "(rows, errors)" in out + err and not mark.exists(), (code, out, err)


def test_late_failure():
    for code in ("def rec(r): return True\ndef end(rows, errors): raise RuntimeError('late')", "import sys\ndef rec(r): sys.exit('late')"):
        rc, out, last = run("--py", code, "--", sys.executable, "-c", "print('a')")
        assert rc == 2 and "late" in out and last["exit"] == 0, out


def test_batch_args():
    if os.name != "nt":
        return
    show = file("show.py", "import sys\nfor a in sys.argv[1:]: print(ascii(a))\n")
    bat = file("a b/show.cmd", f'@"{sys.executable}" "{show}" %*\r\n@exit /b 3\r\n')
    args = ["a|b", "c&d", "e f", "한글"]
    code, out, _ = run("--keep", "^'", "--", bat, *args)
    assert code == 3 and out.splitlines()[:-1] == [ascii(a) for a in args], out


def test_literal_args():
    """Git Bash programs expand unquoted globs, braces and ~ by themselves."""
    folder = file("glob/one.log", "aab\naxb\na*b\n").parent
    file("glob/two.log", "")
    file("glob/aab", "")
    args = ["*.log", "{a,b}", "~", 'a"b', "c\\", 'd\\"e', "", "/c", "한 글"]
    _, out, _ = run("--", sys.executable, "-c", "import sys\nfor a in sys.argv[1:]: print(ascii(a))", *args)
    assert out.splitlines()[:-1] == [ascii(a) for a in args], out
    if shutil.which("bash"):
        _, out, last = run("--", "find", folder.as_posix(), "-name", "*.log")
        assert last["matched"] == 2 and last["exit"] == 0, out
        _, out, _ = run("--", "printf", "%s\\n", *args[:4])
        assert out.splitlines()[:-1] == args[:4], out


def test_cmd_with_backslash_path():
    if os.name == "nt":
        code, out, last = run("--", "cmd", "/c", os.environ["SYSTEMROOT"] + r"\System32\where.exe", "cmd*")
        assert code == 0 and last["matched"] >= 1, out


def test_stderr_of_user_code():
    code, out, err = raw_run("--py", "import sys\ndef rec(r): print('e' * 50000, file=sys.stderr)", file("err.log", "a\n"))
    assert code == 0 and not err and len(out.encode()) <= 9500 and LAST.search(out)


def test_exit_in_rec():
    code, out, last = run("--py", "def rec(r):\n    if r == 'b': raise SystemExit('stop')\n    return True", file("exit.log", "a\nb\nc\n"))
    assert code == 2 and counts(last) == (2, 1, 0, 1) and "counts may be partial" in out, out


def test_killed():
    folder = D / "claude" / "sift"
    before = set(folder.glob("*"))
    p = subprocess.Popen([sys.executable, SIFT, "--", sys.executable, "-c", "import time; print('partial', flush=True); time.sleep(5)"],
                         env=ENV, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    new, until = [], time.time() + 4
    while time.time() < until and not any(f.stat().st_size for f in new):
        time.sleep(0.1)
        new = list(set(folder.glob("*")) - before)
    p.kill()
    p.wait()
    assert len(new) == 1 and new[0].read_text().strip() == "partial"
    time.sleep(5)  # the orphaned child still holds the file


failed = 0
for name, test in list(globals().items()):
    if name.startswith("test_"):
        try:
            test()
        except AssertionError as e:
            failed += 1
            print("FAIL", name, str(e)[:600])
tmp.cleanup()
print(f"{failed} failed" if failed else "OK")
sys.exit(bool(failed))
