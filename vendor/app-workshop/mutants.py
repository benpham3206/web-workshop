"""Break each check's subject on purpose, and fail when the check does not notice.

    python3 tooling/mutants.py MUTANTS.json [--jobs N]

MUTANTS.json holds the command that runs one test, the directory to run it in, and the mutants:

    {"test_command": ["{python}", "-m", "unittest", "{test}"], "directory": "tests/generation",
     "mutants": [{"id": "...", "reason": "...", "file": "...", "test": "...", EDIT}]}

EDIT is one of:

    "replace": TEXT, "with": TEXT       TEXT appears exactly once in the file
    "delete_from": A, "delete_to": B    removes from A up to B, and B stays
    "delete_from": A                    removes from A to the end of the file
    "content": TEXT                     replaces the whole file

In `test_command`, {test} is the mutant's test and {python} is the interpreter that runs this file.
`file` and `directory` are relative to the Git repository that holds MUTANTS.json. An optional
"needs": ["node_modules"] names folders the tests use and Git does not track. Each copy gets a link
to the real folder, so a test must not write there.

Every edit and every test run happens in a copy of the tracked files, as they are now, in a new
temporary folder. The copy is a Git repository with one commit and the same tag names. The tests' own
temporary folder is in there too. All of it goes when the run ends. A run that is killed cannot remove
its folder, so the next run does.

A mutant fails the run when the text to edit is missing or repeated (stale), when its test passes
with the break in place (survived), when its test did not run or did not finish with the break in place
(not run), or when its test fails with no break (baseline). A test command says that its test did not
run by exiting with 75, so a skipped test or a failed build never counts as a caught break. Each run
also finds that number in MUTANT_DID_NOT_RUN. Exit 0 means every mutant failed its test, exit 1 that
one did not, and exit 2 that the run could not start.
"""

import argparse
import contextlib
import fcntl
import itertools
import json
import os
import queue
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

FIELDS = {"id", "reason", "file", "test"}
EDITS = ({"replace", "with"}, {"delete_from", "delete_to"}, {"delete_from"}, {"content"})
SECONDS_PER_RUN = 600
# The exit code a test command uses when its test was skipped, was not found, or could not start.
# It is `EX_TEMPFAIL` in sysexits.h, which no test framework here uses for a failed test.
DID_NOT_RUN = 75


class Unusable(Exception):
    """The run cannot start."""


class Stale(Exception):
    """A mutant's edit no longer applies to its file."""


def load(path):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        command, directory, mutants = data["test_command"], data.get("directory", "."), data["mutants"]
        needs = [str(name) for name in data.get("needs", [])]
        if not any("{test}" in part for part in command):
            raise Unusable("test_command needs {test} in one of its parts")
        if not mutants:
            raise Unusable("there are no mutants, so a pass would prove nothing")
        seen = set()
        for mutant in mutants:
            name = mutant.get("id")
            if FIELDS - set(mutant) or set(mutant) - FIELDS not in EDITS:
                raise Unusable(f"{name}: give id, reason, file, test, and one edit: replace and with, "
                               "delete_from with or without delete_to, or content")
            if name in seen:
                raise Unusable(f"{name}: two mutants have this id")
            seen.add(name)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        raise Unusable(f"cannot read {path}: {error!r}") from error
    return command, directory, needs, mutants


def edited(text, mutant):
    """The file's text with the mutant's break in it."""
    for key in ("replace", "delete_from", "delete_to"):
        if key in mutant and text.count(mutant[key]) != 1:
            raise Stale(f"{mutant[key]!r} appears {text.count(mutant[key])} times, and must appear once")
    if "content" in mutant:
        broken = mutant["content"]
    elif "replace" in mutant:
        broken = text.replace(mutant["replace"], mutant["with"])
    else:
        start = text.index(mutant["delete_from"])
        end = text.index(mutant["delete_to"]) if "delete_to" in mutant else len(text)
        if end < start:
            raise Stale("delete_to comes before delete_from")
        broken = text[:start] + text[end:]
    if broken == text:
        raise Stale("the edit changes nothing")
    return broken


def environment():
    """This process's environment, for the copy. A Git hook's GIT_DIR would point the copy's own
    commit at the real repository, and Make's variables would reach the tests' own make runs."""
    drop = {"MAKEFLAGS", "MFLAGS", "MAKELEVEL"}
    kept = {name: value for name, value in os.environ.items() if not name.startswith("GIT_") and name not in drop}
    # A cached module compiled from a broken file must never serve the next run.
    kept["PYTHONDONTWRITEBYTECODE"] = "1"
    # A test that cannot build what it tests exits with this code, so the break does not count as caught.
    kept["MUTANT_DID_NOT_RUN"] = str(DID_NOT_RUN)
    return kept


def git(folder, *arguments):
    return subprocess.run(["git", "-C", str(folder), *arguments], env=environment(), check=True,
                          capture_output=True, text=True).stdout


def inside(copy, name):
    path = copy / name
    if not path.resolve().is_relative_to(copy.resolve()):
        raise Unusable(f"{name} is outside the repository")
    return path


def copy_tracked(root, copy, needs=()):
    """Copy the tracked files and link each folder in `needs`, all in one commit, so a clean status still means unused."""
    copy.mkdir()
    for name in needs:
        if not inside(root, name).is_dir():
            raise Unusable(f"{name} is not a folder here. Install what the tests need first.")
        (copy / name).parent.mkdir(parents=True, exist_ok=True)
        (copy / name).symlink_to(root / name, target_is_directory=True)
    for name in git(root, "ls-files", "-z").split("\0")[:-1]:
        source = root / name
        # A tracked file can be deleted and not yet committed, and a submodule is a folder.
        if source.is_file() or source.is_symlink():
            (copy / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, copy / name, follow_symlinks=False)
    quiet = ("-c", "user.name=mutants", "-c", "user.email=mutants@localhost", "-c", "commit.gpgsign=false",
             "-c", "tag.gpgsign=false", "-c", "core.hooksPath=" + os.devnull)
    git(copy, "init", "--quiet", "--template=")
    git(copy, "add", "--all", "--force")
    git(copy, *quiet, "commit", "--quiet", "--message", "the tracked files")
    for tag in git(root, "tag", "--list").split():
        git(copy, *quiet, "tag", tag)


def lock(folder, *, wait):
    """Take the lock of a folder, and return what holds it. A link is no folder of ours."""
    held = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(held, fcntl.LOCK_EX if wait else fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        os.close(held)
        raise
    return held


@contextlib.contextmanager
def temporary_folder():
    """A new folder for this run's copies, gone when the run ends, and what holds its lock.

    A copy can hold a whole node_modules, and each file in it takes space on the disk even where the system
    shares its contents. Runs that left their copies filled a disk with 45 million files in one night. So each
    run holds a lock on its folder, and so does each test it starts. A folder that nobody holds was left by a
    run that was killed, and the next run removes it. All of them lie in one folder that only this tool uses, so
    nothing else is ever looked at.
    """
    parent = Path(tempfile.gettempdir()) / f"mutants-{os.getuid()}"
    parent.mkdir(mode=0o700, exist_ok=True)
    about = parent.lstat()
    if not stat.S_ISDIR(about.st_mode) or about.st_uid != os.getuid() or stat.S_IMODE(about.st_mode) != 0o700:
        raise Unusable(f"{parent} is not a folder that only you can use. Move it away.")
    left = {}
    making = lock(parent, wait=True)  # so no other run sees the new folder before it is locked
    try:
        for old in parent.glob("run-*"):
            with contextlib.suppress(OSError):
                left[old] = lock(old, wait=False)
        folder = Path(tempfile.mkdtemp(prefix="run-", dir=parent))
        mine = lock(folder, wait=True)
    finally:
        os.close(making)
    for old, held in left.items():
        remove(old)
        os.close(held)
    try:
        yield folder, mine
    finally:
        remove(folder)
        os.close(mine)


def remove(folder):
    """Delete a folder this tool made. A link in it goes, and what it points at stays."""
    shutil.rmtree(folder, ignore_errors=True)
    if folder.exists():
        print(f"mutants: {folder} could not be removed. Delete it by hand.", file=sys.stderr)


class Copies:
    """Copies of the pristine copy, one for each run in progress."""

    def __init__(self, pristine, held):
        self.pristine, self.free, self.numbers, self.held = pristine, queue.SimpleQueue(), itertools.count(), held
        # What a test leaves in its temporary folder, such as Node's cache of each copy, goes with the run.
        self.temporary = pristine.parent / "tmp"
        self.temporary.mkdir()

    def run(self, command, directory, name=None, broken=None):
        """Run the test command in a copy, with `broken` written to `name` for this run only.

        Returns the exit code, or None when the run did not finish, and the output.
        """
        try:
            copy = self.free.get_nowait()
        except queue.Empty:
            copy = self.pristine.parent / f"copy-{next(self.numbers)}"
            shutil.copytree(self.pristine, copy, symlinks=True)
        original = None
        if name is not None:
            original = (copy / name).read_bytes()
            (copy / name).write_bytes(broken)
        try:
            done = subprocess.run(command, check=False, cwd=copy / directory,
                                  env={**environment(), "TMPDIR": str(self.temporary)}, pass_fds=(self.held,), stdout=subprocess.PIPE,
                                  stderr=subprocess.STDOUT, encoding="utf-8", errors="replace",
                                  timeout=SECONDS_PER_RUN)
            result = done.returncode, done.stdout
        except subprocess.TimeoutExpired:
            result = None, f"The test did not finish in {SECONDS_PER_RUN} seconds."
        if original is not None:
            (copy / name).write_bytes(original)
        # A test that wrote into its copy leaves it unfit for the next run.
        if git(copy, "status", "--porcelain", "--ignored"):
            remove(copy)
        else:
            self.free.put(copy)
        return result


def run(path, jobs, folder, held):
    started = time.monotonic()
    root = Path(git(path.parent, "rev-parse", "--show-toplevel").strip())
    command, directory, needs, mutants = load(path)
    pristine = folder / "pristine"
    copy_tracked(root, pristine, needs)
    copies = Copies(pristine, held)
    inside(pristine, directory)

    planned = []
    for mutant in mutants:
        target = inside(pristine, mutant["file"])
        try:
            if not target.is_file():
                raise Stale("it is not a tracked file")
            planned.append((mutant, edited(target.read_bytes().decode("utf-8"), mutant).encode("utf-8"), None))
        except Stale as why:
            planned.append((mutant, None, str(why)))

    def one_test(test, *edit):
        parts = [part.replace("{python}", sys.executable).replace("{test}", test) for part in command]
        return copies.run(parts, directory, *edit)

    count = dict.fromkeys(("killed", "survived", "not run", "stale", "baseline"), 0)
    width = max(len(mutant["id"]) for mutant in mutants)
    with ThreadPoolExecutor(max_workers=jobs) as pool:
        unbroken = {test: pool.submit(one_test, test)
                    for test in dict.fromkeys(mutant["test"] for mutant, broken, _ in planned if broken is not None)}
        runs = [None if broken is None else pool.submit(one_test, mutant["test"], mutant["file"], broken)
                for mutant, broken, _ in planned]
        for (mutant, _, why), broken_run in zip(planned, runs):
            if broken_run is None:
                state, label = "stale", "STALE"
                advice = f"{why}. Change the mutant in {path.name} to match {mutant['file']}."
            elif unbroken[mutant["test"]].result()[0] != 0:
                state, label = "baseline", "BASELINE"
                tail = "\n".join(unbroken[mutant["test"]].result()[1].splitlines()[-15:])
                advice = f"The test fails with no break. Fix the test, or the mutant's test name.\n{tail}"
            elif broken_run.result()[0] == 0:
                state, label = "survived", "SURVIVED"
                advice = (f"The test passed with {mutant['file']} broken. Make it fail on this break. "
                          "A test that is skipped also passes.")
            elif broken_run.result()[0] in (None, DID_NOT_RUN):
                state, label = "not run", "NOT RUN"
                tail = "\n".join(broken_run.result()[1].splitlines()[-15:])
                advice = f"Nothing shows that the test notices {mutant['file']} broken. Give the mutant a test that runs.\n{tail}"
            else:
                state, label, advice = "killed", "killed", None
            count[state] += 1
            print(f"{label:8}  {mutant['id']:{width}}  {mutant['file']}  {mutant['test']}", flush=True)
            if advice:
                print("          " + advice.replace("\n", "\n          "), flush=True)

    print(f"{len(mutants)} mutants: {count['killed']} killed, {count['survived']} survived, {count['not run']} not run, "
          f"{count['stale']} stale, {count['baseline']} with a wrong baseline. {time.monotonic() - started:.0f} seconds.")
    return 0 if count["killed"] == len(mutants) else 1


def main(arguments=None):
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument("mutants", type=Path, help="the JSON file of mutants")
    parser.add_argument("--jobs", type=int, default=os.cpu_count() or 1, help="test runs at once (default: one per core)")
    options = parser.parse_args(arguments)
    try:
        with temporary_folder() as (folder, held):
            return run(options.mutants.resolve(), max(options.jobs, 1), folder, held)
    except Unusable as error:
        print(f"mutants: {error}", file=sys.stderr)
    except subprocess.CalledProcessError as error:
        print(f"mutants: {' '.join(map(str, error.cmd))} failed: {error.stderr.strip()}", file=sys.stderr)
    except OSError as error:
        print(f"mutants: {error}", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
