#!/usr/bin/env python3
"""Render skin preview images with the Hilody app's off-screen renderer.

Workflow:
  1. Build fresh dist/<id>/skin.zip packages via build.build_all().
  2. Run `nix develop -c nice -n 19 tool/skin_preview/render.sh <zips...> --out <dir>`
     inside --app. A non-zero exit fails the whole batch without modifying src/.
  3. For each selected skin and each part in RENDERED_PARTS it has, read preview.<part>:
     - {"light": "...", "dark": "..."} writes both files from <part>-{light,dark}.png.
     - "<path>" (single shared preview) writes one file from <part>-dark.png.
     Exact filenames and extensions from skin.json are preserved (.webp encoded via
     cwebp; .png copied as-is).
  4. Validate image headers, 800x320 dimensions, and <= 100 KiB file size
     (check.MAX_PREVIEW_BYTES). Oversized .webp files retry quality 90 -> 80 -> 70
     before failing.
  5. Unless --dry-run, write validated previews into src/ (leaving skin.json and
     version untouched) and run build.build_all() again to update dist/, skins.json,
     and the README galleries.
  6. Print a summary table and the app commit SHA (`git -C <app> rev-parse HEAD`).

Usage:
  nix shell 'nixpkgs#libwebp' -c python3 -I tools/render_previews.py \\
    --app /path/to/hilody-community [--out-dir /tmp/previews] [--dry-run] [id ...]
"""
import argparse
from dataclasses import dataclass
import importlib.util
import pathlib
import shutil
import subprocess
import sys
import tempfile
from typing import Callable

ROOT = pathlib.Path(__file__).resolve().parent.parent
TOOLS = pathlib.Path(__file__).resolve().parent

_build_spec = importlib.util.spec_from_file_location("build", TOOLS / "build.py")
build = importlib.util.module_from_spec(_build_spec)
_build_spec.loader.exec_module(build)
check = build.check

KIB: int = check.KIB
MAX_PREVIEW_BYTES: int = check.MAX_PREVIEW_BYTES
# Parts the app's render.sh draws today. Add "lyrics" once a released app draws that part,
# until then the lyrics pictures in src/ come from the preview export of a development build.
RENDERED_PARTS: tuple[str, ...] = ("seekbar",)
WEBP_QUALITIES: tuple[int, ...] = (90, 80, 70)
RENDER_SCRIPT_REL = pathlib.Path("tool/skin_preview/render.sh")


class RenderError(Exception):
    """Raised when preview rendering, conversion, or validation fails."""


@dataclass(frozen=True)
class PreviewTarget:
    skin_id: str
    skin_dir: pathlib.Path
    rel_path: str
    source_mode: str  # "light" or "dark"
    part: str = "seekbar"


@dataclass(frozen=True)
class FileResult:
    skin_id: str
    skin_dir: pathlib.Path
    rel_path: str
    size_bytes: int | None
    quality: int | None
    ok: bool
    error: str | None = None
    data: bytes | None = None
    staged_path: pathlib.Path | None = None


@dataclass(frozen=True)
class RenderSummary:
    results: list[FileResult]
    app_commit: str
    table: str
    dry_run: bool


RenderRunner = Callable[[pathlib.Path, list[pathlib.Path], pathlib.Path], None]
WebpConverter = Callable[[pathlib.Path, pathlib.Path, int], None]
CommitLookup = Callable[[pathlib.Path], str]


def format_kib(n_bytes: int) -> str:
    return f"{n_bytes / KIB:.1f} KiB"


def missing_cwebp_message(app_dir: pathlib.Path | None = None) -> str:
    app_hint = str(app_dir) if app_dir is not None else "<hilody-community>"
    return (
        "cwebp not found on PATH (required to convert rendered PNGs to .webp).\n"
        "Run with libwebp on PATH, for example:\n"
        f"  nix shell 'nixpkgs#libwebp' -c python3 -I tools/render_previews.py --app {app_hint} ..."
    )


def build_render_command(
    zip_paths: list[pathlib.Path],
    out_dir: pathlib.Path,
) -> list[str]:
    return [
        "nix",
        "develop",
        "-c",
        "nice",
        "-n",
        "19",
        RENDER_SCRIPT_REL.as_posix(),
        *[str(z.resolve()) for z in zip_paths],
        "--out",
        str(out_dir.resolve()),
    ]


def run_render_sh(
    app_dir: pathlib.Path,
    zip_paths: list[pathlib.Path],
    out_dir: pathlib.Path,
) -> None:
    render_script = app_dir / RENDER_SCRIPT_REL
    if not render_script.is_file():
        raise RenderError(f"App preview renderer not found: {render_script}")

    cmd = build_render_command(zip_paths, out_dir)
    proc = subprocess.run(cmd, cwd=app_dir, capture_output=True, text=True)
    if proc.returncode != 0:
        details = "\n".join(part for part in (proc.stdout.strip(), proc.stderr.strip()) if part)
        msg = f"{RENDER_SCRIPT_REL.as_posix()} failed with exit code {proc.returncode}"
        if details:
            msg = f"{msg}:\n{details}"
        raise RenderError(msg)


def convert_png_to_webp(
    cwebp_bin: str,
    src_png: pathlib.Path,
    dst_webp: pathlib.Path,
    quality: int,
) -> None:
    dst_webp.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        cwebp_bin,
        "-q",
        str(quality),
        "-m",
        "6",
        "-metadata",
        "none",
        str(src_png),
        "-o",
        str(dst_webp),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        details = "\n".join(part for part in (proc.stdout.strip(), proc.stderr.strip()) if part)
        msg = f"cwebp failed (exit {proc.returncode}) for {src_png.name} at q={quality}"
        if details:
            msg = f"{msg}: {details}"
        raise RenderError(msg)


def get_app_commit(app_dir: pathlib.Path) -> str:
    proc = subprocess.run(
        ["git", "-C", str(app_dir), "rev-parse", "HEAD"],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        return "unknown"
    return proc.stdout.strip() or "unknown"


def _targets_for_manifest(
    skin_id: str,
    skin_dir: pathlib.Path,
    manifest: dict,
) -> list[PreviewTarget]:
    preview = manifest.get("preview")
    targets: list[PreviewTarget] = []
    for part in RENDERED_PARTS:
        if part not in manifest:
            continue
        if not isinstance(preview, dict) or part not in preview:
            raise RenderError(f"{skin_id}: skin.json is missing preview.{part}")
        raw_pv = preview[part]
        if isinstance(raw_pv, str):
            # Single shared preview path uses the rendered dark-theme PNG.
            targets.append(PreviewTarget(skin_id, skin_dir, raw_pv, "dark", part))
        elif isinstance(raw_pv, dict):
            for mode in ("light", "dark"):
                rel = raw_pv.get(mode)
                if not isinstance(rel, str):
                    raise RenderError(f"{skin_id}: preview.{part}.{mode} must be a string path")
                targets.append(PreviewTarget(skin_id, skin_dir, rel, mode, part))
        else:
            raise RenderError(
                f'{skin_id}: preview.{part} must be a path string or {{"light", "dark"}} object'
            )

    for target in targets:
        if not check.PREVIEW_PATH.match(target.rel_path) or ".." in pathlib.PurePosixPath(target.rel_path).parts:
            raise RenderError(f"{skin_id}: invalid preview path {target.rel_path!r}")
    return targets


def discover_targets(
    root: pathlib.Path,
    skin_ids: list[str] | None = None,
) -> list[tuple[str, pathlib.Path, list[PreviewTarget]]]:
    src_dir = root / "src"
    discovered = check.discover_skin_dirs(src_dir)
    # A package the app cannot draw at all would fail the whole batch, so leave it out.
    skin_dirs: dict[str, pathlib.Path] = {
        skin_dir.name: skin_dir for part, skin_dir in discovered if part in RENDERED_PARTS
    }
    if not skin_dirs:
        raise RenderError(f"No {'/'.join(RENDERED_PARTS)} skins found under {src_dir}")

    if skin_ids:
        requested = list(dict.fromkeys(skin_ids))
        missing = [sid for sid in requested if sid not in skin_dirs]
        if missing:
            raise RenderError(f"Unknown skin id(s) the app can draw: {', '.join(missing)}")
        selected_ids = requested
    else:
        selected_ids = sorted(skin_dirs)

    selected: list[tuple[str, pathlib.Path, list[PreviewTarget]]] = []
    for sid in selected_ids:
        skin_dir = skin_dirs[sid]
        manifest_bytes = (skin_dir / "skin.json").read_bytes()
        try:
            manifest = check.parse_manifest_bytes(manifest_bytes)
        except check.Problem as e:
            raise RenderError(f"{sid}: {e}") from e
        targets = _targets_for_manifest(sid, skin_dir, manifest)
        selected.append((sid, skin_dir, targets))
    return selected


def _process_target(
    target: PreviewTarget,
    render_dir: pathlib.Path,
    staged_root: pathlib.Path,
    webp_converter: WebpConverter | None,
) -> FileResult:
    src_png = render_dir / target.skin_id / f"{target.part}-{target.source_mode}.png"
    if not src_png.is_file():
        return FileResult(
            skin_id=target.skin_id,
            skin_dir=target.skin_dir,
            rel_path=target.rel_path,
            size_bytes=None,
            quality=None,
            ok=False,
            error=f"missing rendered PNG: {src_png.name}",
        )

    ext = pathlib.Path(target.rel_path).suffix.lower()
    staged_path = staged_root / target.skin_id / target.rel_path
    staged_path.parent.mkdir(parents=True, exist_ok=True)
    max_kib = MAX_PREVIEW_BYTES // KIB
    expected_size = check.PREVIEW_SIZES[target.part]

    if ext == ".png":
        data = src_png.read_bytes()
        staged_path.write_bytes(data)
        try:
            dims = check.image_info(target.rel_path, data)
        except check.Problem as e:
            return FileResult(
                skin_id=target.skin_id,
                skin_dir=target.skin_dir,
                rel_path=target.rel_path,
                size_bytes=len(data),
                quality=None,
                ok=False,
                error=str(e),
                staged_path=staged_path,
            )
        if dims != expected_size:
            w, h = dims
            ew, eh = expected_size
            return FileResult(
                skin_id=target.skin_id,
                skin_dir=target.skin_dir,
                rel_path=target.rel_path,
                size_bytes=len(data),
                quality=None,
                ok=False,
                error=f"dimensions {w}x{h} != {ew}x{eh}",
                staged_path=staged_path,
            )
        if len(data) > MAX_PREVIEW_BYTES:
            return FileResult(
                skin_id=target.skin_id,
                skin_dir=target.skin_dir,
                rel_path=target.rel_path,
                size_bytes=len(data),
                quality=None,
                ok=False,
                error=f"exceeds {max_kib} KiB ({format_kib(len(data))})",
                staged_path=staged_path,
            )
        return FileResult(
            skin_id=target.skin_id,
            skin_dir=target.skin_dir,
            rel_path=target.rel_path,
            size_bytes=len(data),
            quality=None,
            ok=True,
            data=data,
            staged_path=staged_path,
        )

    if ext == ".webp":
        if webp_converter is None:
            raise RenderError(missing_cwebp_message())
        last_data: bytes | None = None
        last_quality: int | None = None
        for quality in WEBP_QUALITIES:
            try:
                webp_converter(src_png, staged_path, quality)
            except RenderError as e:
                return FileResult(
                    skin_id=target.skin_id,
                    skin_dir=target.skin_dir,
                    rel_path=target.rel_path,
                    size_bytes=None,
                    quality=quality,
                    ok=False,
                    error=str(e),
                    staged_path=staged_path,
                )
            data = staged_path.read_bytes()
            try:
                dims = check.image_info(target.rel_path, data)
            except check.Problem as e:
                return FileResult(
                    skin_id=target.skin_id,
                    skin_dir=target.skin_dir,
                    rel_path=target.rel_path,
                    size_bytes=len(data),
                    quality=quality,
                    ok=False,
                    error=str(e),
                    staged_path=staged_path,
                )
            if dims != expected_size:
                w, h = dims
                ew, eh = expected_size
                return FileResult(
                    skin_id=target.skin_id,
                    skin_dir=target.skin_dir,
                    rel_path=target.rel_path,
                    size_bytes=len(data),
                    quality=quality,
                    ok=False,
                    error=f"dimensions {w}x{h} != {ew}x{eh}",
                    staged_path=staged_path,
                )
            last_data = data
            last_quality = quality
            if len(data) <= MAX_PREVIEW_BYTES:
                return FileResult(
                    skin_id=target.skin_id,
                    skin_dir=target.skin_dir,
                    rel_path=target.rel_path,
                    size_bytes=len(data),
                    quality=quality,
                    ok=True,
                    data=data,
                    staged_path=staged_path,
                )

        assert last_data is not None and last_quality is not None
        return FileResult(
            skin_id=target.skin_id,
            skin_dir=target.skin_dir,
            rel_path=target.rel_path,
            size_bytes=len(last_data),
            quality=last_quality,
            ok=False,
            error=f"exceeds {max_kib} KiB even at q={last_quality} ({format_kib(len(last_data))})",
            staged_path=staged_path,
        )

    return FileResult(
        skin_id=target.skin_id,
        skin_dir=target.skin_dir,
        rel_path=target.rel_path,
        size_bytes=None,
        quality=None,
        ok=False,
        error=f"unsupported preview extension {ext!r}",
    )


def format_summary_table(
    results: list[FileResult],
    app_commit: str,
    *,
    dry_run: bool = False,
) -> str:
    rows: list[tuple[str, str, str, str]] = []
    for r in results:
        if r.size_bytes is None:
            size_str = "-"
        elif r.quality is not None:
            size_str = f"{format_kib(r.size_bytes)} ({r.size_bytes:,} B, q{r.quality})"
        else:
            size_str = f"{format_kib(r.size_bytes)} ({r.size_bytes:,} B)"
        status_str = "OK" if r.ok else f"ERROR: {r.error}"
        rows.append((r.skin_id, r.rel_path, size_str, status_str))

    headers = ("ID", "File", "Size", "Status")
    widths = [
        max(len(headers[i]), *(len(row[i]) for row in rows)) if rows else len(headers[i])
        for i in range(4)
    ]
    fmt = f"{{:<{widths[0]}}}  {{:<{widths[1]}}}  {{:<{widths[2]}}}  {{}}"
    lines = [
        fmt.format(*headers),
        "-" * (sum(widths) + 6),
    ]
    for row in rows:
        lines.append(fmt.format(*row))
    lines.append("")
    lines.append(f"App commit: {app_commit}")
    if dry_run:
        lines.append("Dry run: src/ untouched and second build skipped.")
    return "\n".join(lines)


def render_previews(
    app_dir: pathlib.Path,
    skin_ids: list[str] | None = None,
    *,
    root: pathlib.Path = ROOT,
    out_dir: pathlib.Path | None = None,
    dry_run: bool = False,
    quiet: bool = False,
    render_fn: RenderRunner | None = None,
    webp_converter: WebpConverter | None = None,
    commit_fn: CommitLookup | None = None,
    find_cwebp: Callable[[], str | None] | None = None,
) -> RenderSummary:
    if out_dir is not None and out_dir.resolve().is_relative_to(root.resolve()):
        # Stale outputs under out_dir are deleted below; never let that reach the skin sources.
        raise RenderError(f"--out-dir must be outside the repository: {out_dir}")
    app_dir = app_dir.resolve()
    if not app_dir.is_dir():
        raise RenderError(f"App directory does not exist: {app_dir}")
    if render_fn is None and not (app_dir / RENDER_SCRIPT_REL).is_file():
        raise RenderError(f"App preview renderer not found: {app_dir / RENDER_SCRIPT_REL}")

    selected = discover_targets(root, skin_ids)
    all_targets = [t for _, _, targets in selected for t in targets]
    needs_webp = any(pathlib.Path(t.rel_path).suffix.lower() == ".webp" for t in all_targets)

    converter = webp_converter
    if needs_webp and converter is None:
        lookup = find_cwebp if find_cwebp is not None else (lambda: shutil.which("cwebp"))
        cwebp_bin = lookup()
        if not cwebp_bin:
            raise RenderError(missing_cwebp_message(app_dir))
        converter = lambda src_png, dst_webp, q, _bin=cwebp_bin: convert_png_to_webp(
            _bin, src_png, dst_webp, q
        )

    # Step 1: build fresh dist/<id>/skin.zip packages via build.py.
    build.build_all(root, quiet=True)
    zip_paths: list[pathlib.Path] = []
    for sid, _, _ in selected:
        zip_path = root / "dist" / sid / "skin.zip"
        if not zip_path.is_file():
            raise RenderError(f"{sid}: expected built package at {zip_path}")
        zip_paths.append(zip_path)

    temp_ctx = tempfile.TemporaryDirectory(prefix="hilody-skin-previews-") if out_dir is None else None
    try:
        work_dir = pathlib.Path(temp_ctx.name) if temp_ctx is not None else out_dir.resolve()
        work_dir.mkdir(parents=True, exist_ok=True)
        staged_root = work_dir / "_staged"

        # Clear any stale outputs for selected IDs before invoking render.sh.
        for sid, _, _ in selected:
            for stale in (work_dir / sid, staged_root / sid):
                if stale.exists():
                    shutil.rmtree(stale)

        # Step 2: render PNG previews with the app renderer.
        if not quiet:
            print(f"Rendering {len(selected)} skin(s) via {RENDER_SCRIPT_REL.as_posix()}...", flush=True)
        runner = render_fn if render_fn is not None else run_render_sh
        runner(app_dir, zip_paths, work_dir)

        # Steps 3 & 4: convert/copy and enforce format, dimensions, and <= 100 KiB limit.
        results: list[FileResult] = []
        for _, _, targets in selected:
            for target in targets:
                results.append(_process_target(target, work_dir, staged_root, converter))

        app_commit = (commit_fn if commit_fn is not None else get_app_commit)(app_dir)
        table = format_summary_table(results, app_commit, dry_run=dry_run)

        failed = [r for r in results if not r.ok]
        if failed:
            if not quiet:
                print(table)
            raise RenderError(
                f"{len(failed)} preview file(s) failed validation; no files were written to src/"
            )

        # Step 5: write into src/ (leaving skin.json / version untouched) and rebuild.
        if not dry_run:
            for r in results:
                assert r.data is not None
                dst = r.skin_dir / r.rel_path
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(r.data)
            build.build_all(root, quiet=True)

        if not quiet:
            print(table)
        return RenderSummary(results=results, app_commit=app_commit, table=table, dry_run=dry_run)
    finally:
        if temp_ctx is not None:
            temp_ctx.cleanup()


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Render canonical 800x320 skin previews with the Hilody app renderer, "
            "convert/check against the 100 KiB limit, and rebuild the skins catalog."
        )
    )
    parser.add_argument(
        "--app",
        required=True,
        type=pathlib.Path,
        help="Path to the hilody-community checkout containing tool/skin_preview/render.sh.",
    )
    parser.add_argument(
        "--out-dir",
        type=pathlib.Path,
        default=None,
        help="Optional working directory for rendered PNGs and staged previews (kept on exit).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Render, convert, and validate without writing to src/ or running the second build.",
    )
    parser.add_argument(
        "ids",
        nargs="*",
        help="Optional skin IDs to render (defaults to every skin the app can draw).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    try:
        render_previews(
            app_dir=args.app,
            skin_ids=args.ids or None,
            root=ROOT,
            out_dir=args.out_dir,
            dry_run=args.dry_run,
        )
    except RenderError as e:
        raise SystemExit(f"error: {e}")


if __name__ == "__main__":
    main()
