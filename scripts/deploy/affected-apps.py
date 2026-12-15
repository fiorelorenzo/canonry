#!/usr/bin/env python3
"""Decides which apps a preview deploy has to ship (LOR-1327).

Two apps are built and deployed from this monorepo, `web` and `landing`
(scripts/deploy/apps.json). Redeploying both on every green main restarts a stack whose
code did not move and, worse, hides which deploy carried which change, so a deploy is
only for an app whose build inputs changed since the commit its own preview is serving.

An app is affected when a file changed since that commit that is one of:

  * inside the app's own package, or inside a workspace package it depends on,
    directly or transitively. The graph is the one pnpm installs from: `workspace:`
    dependencies (dependencies, devDependencies, optionalDependencies and
    peerDependencies) between the packages `pnpm-workspace.yaml` globs. Nothing here needs
    `pnpm install` or even pnpm on the runner, only the package.json files;
  * one of the app's own build files outside a package (`paths`), for example the web
    image's Dockerfile and compose file;
  * a deploy script that ships inside every release: release.sh copies scripts/deploy
    into releases/<sha>, and the backup units and restore rehearsals run from
    current/scripts/deploy, so a merge that only touches them still has to refresh both
    stacks (`shipped` in apps.json; the tests, fixtures, this resolver and apps.json are
    not copied to anything that runs, so they are excluded);
  * one of the files that change what every build resolves (`global`: the lockfile, the
    root package.json, the workspace file, the Node version).

Everything else deploys nothing: docs, the workflows, scripts/, the other app's own
files. The lockfile is deliberately all-or-nothing; a finer answer would mean reading
its importers section, and a redundant preview deploy costs minutes where a missed one
costs a stale preview nobody notices.

The commit each app is compared against is the one its preview reports on /healthz.
When that is empty, malformed, not a commit this checkout has, or the app was never
deployed, the app is deployed: an unknown baseline is never read as "unchanged".

Usage:
  affected-apps.py --head SHA [--live APP=COMMIT ...] [--root DIR]
  affected-apps.py --changed-files FILE|- [--root DIR]

Prints one JSON object, `{"apps": [...], "reasons": {app: why}}`, on stdout; `apps` lists
every app that has to deploy, in apps.json order.
"""

import argparse
import fnmatch
import json
import os
import re
import subprocess
import sys

DEP_FIELDS = ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies")
SHA_RE = re.compile(r"^[0-9a-f]{40}$")


def workspace_globs(root):
    """The `packages:` globs of pnpm-workspace.yaml (a flat list, no yaml parser needed)."""
    globs, in_packages = [], False
    with open(os.path.join(root, "pnpm-workspace.yaml")) as f:
        for line in f:
            line = line.split("#", 1)[0].rstrip()
            if not line.strip():
                continue
            if re.match(r"^\S", line):
                in_packages = line.startswith("packages:")
                continue
            m = re.match(r"^\s+-\s*['\"]?([^'\"]+?)['\"]?\s*$", line)
            if in_packages and m:
                globs.append(m.group(1))
    return globs


def load_workspace(root):
    """{package name: {"dir": repo-relative dir, "deps": {workspace package names}}}."""
    packages = {}
    for glob in workspace_globs(root):
        parent = os.path.dirname(glob)
        base = os.path.join(root, parent)
        if not os.path.isdir(base):
            continue
        for entry in sorted(os.listdir(base)):
            rel = os.path.join(parent, entry) if parent else entry
            if not fnmatch.fnmatch(rel, glob):
                continue
            manifest = os.path.join(root, rel, "package.json")
            if os.path.isfile(manifest):
                with open(manifest) as f:
                    data = json.load(f)
                packages[data["name"]] = {"dir": rel, "manifest": data}
    names = set(packages)
    for pkg in packages.values():
        deps = set()
        for field in DEP_FIELDS:
            for dep, spec in (pkg["manifest"].get(field) or {}).items():
                if dep in names and str(spec).startswith("workspace:"):
                    deps.add(dep)
        pkg["deps"] = deps
        del pkg["manifest"]
    return packages


def closure(workspace, name):
    """`name` and every workspace package it depends on, transitively."""
    seen, todo = set(), [name]
    while todo:
        current = todo.pop()
        if current in seen:
            continue
        seen.add(current)
        todo.extend(workspace[current]["deps"])
    return seen


def matches(path, pattern):
    return path == pattern or (pattern.endswith("/") and path.startswith(pattern))


def ships(path, shipped):
    """Whether `path` is a deploy script that release.sh bundles into every release."""
    if not path.startswith(shipped["dir"]):
        return False
    rest = path[len(shipped["dir"]):]
    return not any(
        rest.startswith(x) if x.endswith("/") else fnmatch.fnmatch(rest, x)
        for x in shipped["exclude"]
    )


def affected(changed, workspace, config):
    """{app: reason} for every app in `config` that `changed` (repo-relative paths) affects."""
    result = {}
    for app, spec in config["apps"].items():
        package = spec["package"]
        if package not in workspace:
            raise SystemExit(f"apps.json: app {app} names package {package!r}, which is not in the workspace")
        inputs = {workspace[n]["dir"]: n for n in closure(workspace, package)}
        for path in changed:
            if any(matches(path, g) for g in config["global"]):
                result[app] = f"{path} changes every build"
            elif ships(path, config["shipped"]):
                result[app] = f"{path} ships in every release"
            elif any(matches(path, p) for p in spec["paths"]):
                result[app] = f"{path} is a build file of {app}"
            else:
                owner = next((d for d in inputs if path.startswith(d + "/")), None)
                if owner is None:
                    continue
                result[app] = (
                    f"{path} is in {inputs[owner]}"
                    if inputs[owner] == package
                    else f"{path} is in {inputs[owner]}, which {package} depends on"
                )
            break
    return result


def git(root, *args):
    return subprocess.run(["git", "-C", root, *args], capture_output=True, check=False)


def changed_since(root, live, head):
    out = git(root, "diff", "--name-only", "--no-renames", "-z", live, head)
    if out.returncode != 0:
        return None
    return [p for p in out.stdout.decode().split("\0") if p]


def resolve(root, head, live):
    config = json.load(open(os.path.join(root, "scripts/deploy/apps.json")))
    workspace = load_workspace(root)
    reasons = {}
    for app in config["apps"]:
        commit = live.get(app, "")
        if not SHA_RE.match(commit):
            reasons[app] = "deploys: its preview reports no commit" if not commit else f"deploys: its preview reports {commit!r}, which is not a commit sha"
            continue
        if commit == head:
            reasons[app] = "skips: that commit is already live"
            continue
        changed = changed_since(root, commit, head)
        if changed is None:
            reasons[app] = f"deploys: live commit {commit} is not in this checkout"
            continue
        why = affected(changed, workspace, {**config, "apps": {app: config["apps"][app]}}).get(app)
        reasons[app] = f"deploys: {why} (since {commit[:7]})" if why else f"skips: nothing it builds from changed since {commit[:7]}"
    return config, reasons


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--root", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
    ap.add_argument("--head", help="the commit being deployed")
    ap.add_argument("--live", action="append", default=[], metavar="APP=COMMIT", help="the commit an app's preview serves (empty when unknown)")
    ap.add_argument("--changed-files", metavar="FILE", help="newline separated paths ('-' for stdin), instead of a git diff")
    args = ap.parse_args()
    root = os.path.abspath(args.root)

    if args.changed_files:
        config = json.load(open(os.path.join(root, "scripts/deploy/apps.json")))
        text = sys.stdin.read() if args.changed_files == "-" else open(args.changed_files).read()
        found = affected([p for p in text.split("\n") if p], load_workspace(root), config)
        reasons = {a: (f"deploys: {found[a]}" if a in found else "skips: no changed file is a build input") for a in config["apps"]}
    elif args.head:
        live = dict(item.split("=", 1) for item in args.live)
        config, reasons = resolve(root, args.head, live)
    else:
        ap.error("pass --head or --changed-files")

    apps = [a for a in config["apps"] if reasons[a].startswith("deploys")]
    json.dump({"apps": apps, "reasons": reasons}, sys.stdout)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
