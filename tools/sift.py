"""Run a command or read files, keep the full original, and print only the filtered records and their counts.

python sift.py [--keep REGEX | --py CODE] [--start REGEX | --whole] (FILE... | -- COMMAND ARG...)

--py CODE defines rec(r): None or False excludes the record, any other value counts it as matched (a string is printed),
an exception makes it an error. An optional end(rows, errors) returns text to print last: rows holds rec's values for the
matched records, which are then not printed, errors holds (path, line, reason, text) per error record.
CODE "-" is read from stdin. The globals path and line locate the record.
"""
import argparse, codecs, contextlib, inspect, io, os, re, shutil, subprocess, sys, tempfile, time
from pathlib import Path

LIMIT, HEAD = 9500, 6000  # UTF-8 bytes, as the harness counts; with its "Exit code N" the total stays under 10,000; HEAD: filtered output only


def lines(path):
    """Yield (text, error reason) per line; only a newline ends a line."""
    data = Path(path).read_bytes()
    bom = next((e for b, e in ((codecs.BOM_UTF8, "utf-8-sig"), (codecs.BOM_UTF16_LE, "utf-16"), (codecs.BOM_UTF16_BE, "utf-16"))
                if data.startswith(b)), None)
    parts = data.decode(bom, "replace").split("\n") if bom else data.split(b"\n")
    if not parts[-1]:
        parts.pop()
    for part in parts:
        text, why = part, None
        if bom:
            why = f"not valid {bom}" if "\ufffd" in text else None
        else:
            for enc in ("utf-8", "cp949"):
                with contextlib.suppress(UnicodeDecodeError):
                    text = part.decode(enc)
                    break
            else:
                text, why = part.decode("utf-8", "replace"), "neither UTF-8 nor cp949"
        yield text.rstrip("\r"), "NUL byte" if "\0" in text else why


def records(path, start, whole):
    """Yield (first line number, text, error reason) per record."""
    if not start and not whole:
        for n, (text, why) in enumerate(lines(path), 1):
            yield n, text, why
        return
    first, held, bad, begun = 1, [], None, whole

    def flush():
        if begun:
            yield first, "\n".join(held), bad
        elif any(t.strip() for t in held):
            yield first, "\n".join(held), bad or "before the first --start match"

    for n, (text, why) in enumerate(lines(path), 1):
        if start and start.search(text):
            yield from flush()
            first, held, bad, begun = n, [], None, True
        held.append(text)
        bad = bad or why
    yield from flush()


def quote(arg):
    """Quote for Windows; Git Bash programs expand globs, braces and ~ in an argument left bare."""
    if re.fullmatch(r"[\w./\\:=+-]+", arg):
        return arg
    return '"' + re.sub(r'(\\*)("|\Z)', lambda m: m[1] * 2 + ('\\"' if m[2] else ""), arg) + '"'


@contextlib.contextmanager
def capture(out):
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
        yield


def parse(argv):
    """Return (options, compiled user namespace or None, command line or None); exits with 2 on any bad argument."""
    cut = argv.index("--") if "--" in argv else len(argv)
    command = argv[cut + 1:]
    ap = argparse.ArgumentParser(prog="sift.py", allow_abbrev=False, usage=__doc__.split("\n\n")[1].removeprefix("python "))
    pick, split = ap.add_mutually_exclusive_group(), ap.add_mutually_exclusive_group()
    pick.add_argument("--keep")
    pick.add_argument("--py")
    split.add_argument("--start")
    split.add_argument("--whole", action="store_true")
    ap.add_argument("files", nargs="*")
    opt = ap.parse_args(argv[:cut])
    if bool(opt.files) == bool(command):
        ap.error("give either files or -- and a command")
    for name in ("keep", "start"):
        if getattr(opt, name) is not None:
            try:
                setattr(opt, name, re.compile(getattr(opt, name), re.M))
            except re.error as e:
                ap.error(f"--{name}: {e}")
    if command:
        program = shutil.which(command[0])
        if not program:
            ap.error(f"program not found: {command[0]}")
        command[0] = program
        if program.lower().endswith((".cmd", ".bat")):
            # shortcut: cmd still reads a double quote and %NAME% inside an argument; run such a command through -- bash -c
            command = " ".join(f'"{a}"' for a in command)
        elif os.name == "nt":
            command = " ".join(map(quote, command))
    return ap, opt, command


def load(code, out):
    ns = {"path": None, "line": 0}
    with capture(out):
        exec(compile(code, "<--py>", "exec"), ns)
    if not callable(ns.get("rec")):
        raise ValueError("no function rec(r) defined")
    if callable(ns.get("end")):
        try:
            inspect.signature(ns["end"]).bind([], [])
        except (TypeError, ValueError) as e:
            raise ValueError(f"end must take (rows, errors): {e}")
    return ns


def one_line(text):
    return " ".join(text.split())


def main(argv):
    ap, opt, command = parse(argv)
    out, ns = io.StringIO(), None
    if opt.py is not None:
        try:
            ns = load(sys.stdin.buffer.read().decode("utf-8-sig") if opt.py == "-" else opt.py, out)
        except (Exception, SystemExit) as e:
            ap.error(f"--py: {type(e).__name__}: {e}")
    files, code = opt.files, 0
    if command:
        folder = Path(tempfile.gettempdir()) / "claude" / "sift"
        folder.mkdir(parents=True, exist_ok=True)
        raw = folder / f"{time.strftime('%Y%m%d-%H%M%S')}-{os.getpid()}.txt"
        with raw.open("wb") as f:
            try:
                code = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=f, stderr=subprocess.STDOUT).returncode
            except OSError as e:
                ap.error(f"cannot start the command: {e}")
        files = [str(raw)]

    total = matched = 0
    rows, errors, examples, failure = [], [], [], None
    end = ns.get("end") if ns and callable(ns.get("end")) else None

    def error(path, line, why, text=""):
        errors.append((path, line, why, text))
        if len(examples) < 3:
            where = f"{path}:{line}" if line else path
            examples.append(one_line(f"error: {where}: {why}: {text[:200]}")[:200])

    try:
        for path in files:
            prefix = f"{path}: " if len(files) > 1 and opt.keep else ""
            try:
                for line, text, why in records(path, opt.start, opt.whole):
                    total += 1
                    value = text
                    if not why and ns:
                        ns["path"], ns["line"] = path, line
                        try:
                            with capture(out):
                                value = ns["rec"](text)
                        except SystemExit as e:
                            error(path, line, f"SystemExit: {e}", text)
                            raise
                        except Exception as e:
                            why = f"{type(e).__name__}: {e}"
                    elif opt.keep and not opt.keep.search(text):
                        value = None
                    if why:
                        error(path, line, why, text)
                    elif value is not None and value is not False:
                        matched += 1
                        if end:
                            rows.append(value)
                        elif isinstance(value, str) and (value or not ns):
                            out.write(f"{prefix}{value}\n")
            except OSError as e:
                total += 1
                error(path, 0, e.strerror or str(e))
        if end:
            with capture(out):
                value = end(rows, [*errors])  # a copy: end must not change the counts
            if value is not None:
                out.write(f"{value}\n")
    except (Exception, SystemExit) as e:
        failure = f"sift failed, counts may be partial: {type(e).__name__}: {one_line(str(e))}"[:200]

    where = [Path(f).resolve() for f in files]
    if len(where) > 1:
        try:
            where = Path(os.path.commonpath([p.parent for p in where]))
        except ValueError:  # different drives
            where = where[0]
        source = f"{where.as_posix()} ({len(files)} files)"
    else:
        source = where[0].as_posix()
    last = (f"total={total} matched={matched} excluded={total - matched - len(errors)} errors={len(errors)}"
            + (f" exit={code}" if command else "") + f" raw={source}")
    tail = "".join(l + "\n" for l in [*examples, *([failure] if failure else []), last])
    body = out.getvalue()
    if body and not body.endswith("\n"):
        body += "\n"
    data = body.encode("utf-8", "replace")
    room = LIMIT - len(tail.encode("utf-8", "replace"))
    if len(data) > room:
        mark = "\n[... {} characters cut; narrow the filter and rerun on the raw= file ...]\n"
        keep = room - len(mark) - len(str(len(body)))
        first = HEAD if opt.keep or opt.py is not None else keep // 3  # unfiltered output: errors tend to be at the end
        head, end = data[:first].decode("utf-8", "ignore"), data[-max(1, keep - first):].decode("utf-8", "ignore")
        body = head + mark.format(len(body) - len(head) - len(end)) + end
    sys.stdout.reconfigure(encoding="utf-8", errors="replace", newline="\n")
    sys.stdout.write(body + tail)
    return 2 if failure else code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
