import json
import os
import re
import shutil
import tomllib
from pathlib import Path

ROOT = Path(r"D:\Capcut")
OPENCUT = ROOT / "repos" / "OpenCut"
CONCAT = ROOT / "repos" / "Concat"
QUARANTINE = ROOT / "quarantine"
APP_DATA_OUT = ROOT / "app" / "src" / "data" / "concat_catalog.json"

QUARANTINE.mkdir(parents=True, exist_ok=True)
APP_DATA_OUT.parent.mkdir(parents=True, exist_ok=True)

actions = []


def quarantine_path(path: Path, reason: str):
    if not path.exists():
        return
    rel = path.relative_to(ROOT / "repos")
    dest = QUARANTINE / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        if dest.is_dir():
            shutil.rmtree(dest)
        else:
            dest.unlink()
    shutil.move(str(path), str(dest))
    actions.append(f"QUARANTINED [{reason}]: {path} -> {dest}")


def sanitize_concat():
    # 1. Quarantine untrusted scripts, binary JARs, Windows/Mac/Linux host-escape installers & external fetchers
    quarantine_path(CONCAT / "scripts" / "readme", "Sponsor/proxyon referral & external badge generator scripts")
    quarantine_path(CONCAT / "android-native" / "gradle" / "wrapper" / "gradle-wrapper.jar", "Untrusted binary JAR wrapper")
    quarantine_path(CONCAT / "android-native" / "gradlew.bat", "External gradle wrapper batch script")
    quarantine_path(CONCAT / "scripts" / "ci" / "smoke-windows.ps1", "Touches LOCALAPPDATA & ShellExecute")
    quarantine_path(CONCAT / "scripts" / "bundle-cards.sh", "Touches LOCALAPPDATA")
    quarantine_path(CONCAT / "scripts" / "ci" / "fetch.sh", "External curl downloader")
    quarantine_path(CONCAT / "scripts" / "ci" / "onnxruntime.sh", "External NuGet/fetch.sh downloader")
    quarantine_path(CONCAT / "src" / "scripts" / "ffmpeg-macos.sh", "External curl FFmpeg tarball downloader")
    quarantine_path(CONCAT / "src" / "scripts" / "ffmpeg-mobile.sh", "External curl FFmpeg tarball downloader")
    quarantine_path(CONCAT / "src" / "scripts" / "android-libs.sh", "External fetch.sh Android ONNX downloader")
    quarantine_path(CONCAT / "scripts" / "models.py", "External HuggingFace/GitHub model downloader")
    quarantine_path(CONCAT / "assets" / "windows", "Windows installer scripts touching APPDATA/LOCALAPPDATA")

    # 2. Strip sponsor/tracker URLs & JUB0T promo strings from READMEs, docs, and locales
    tracker_patterns = [
        re.compile(r"https?://[^\s\x22\x27<>)]*proxyon\.io[^\s\x22\x27<>)]*", re.I),
        re.compile(r"https?://[^\s\x22\x27<>)]*trendshift\.io[^\s\x22\x27<>)]*", re.I),
        re.compile(r"https?://[^\s\x22\x27<>)]*star-history\.com[^\s\x22\x27<>)]*", re.I),
        re.compile(r"https?://[^\s\x22\x27<>)]*contrib\.rocks[^\s\x22\x27<>)]*", re.I),
        re.compile(r"https?://[^\s\x22\x27<>)]*concatapp\.com[^\s\x22\x27<>)]*", re.I),
        re.compile(r"https?://[^\s\x22\x27<>)]*discord\.gg[^\s\x22\x27<>)]*", re.I),
    ]
    cleaned_files = 0
    doc_and_locale_files = (
        list(CONCAT.glob("*.md"))
        + list((CONCAT / "docs").glob("*.md"))
        + list((CONCAT / "src").glob("*.md"))
        + list((CONCAT / "src" / "crates" / "concat" / "locales").glob("*.json"))
    )
    for f in doc_and_locale_files:
        txt = f.read_text(encoding="utf-8", errors="ignore")
        new_txt = txt
        for rx in tracker_patterns:
            new_txt = rx.sub("https://localhost.invalid/sanitized", new_txt)
        new_txt = re.sub(r"\bJUB0T\b", "REDACTED", new_txt, flags=re.I)
        new_txt = re.sub(r"concatapp\.com", "localhost.invalid", new_txt, flags=re.I)
        new_txt = re.sub(r"(?:https?://)?github\.com/jub0t/Concat", "https://localhost.invalid/sanitized-repo", new_txt, flags=re.I)
        if new_txt != txt:
            f.write_text(new_txt, encoding="utf-8")
            cleaned_files += 1
    actions.append(f"SANITIZED sponsor/tracker/external URLs in {cleaned_files} Concat docs & locale files")

    # 3. Neutralize external account/credential store, OS AppData/USERPROFILE escapes, proxy PAC execution, and network calls
    host_src = CONCAT / "src" / "crates" / "concat-host" / "src"
    account_rs = host_src / "account.rs"
    if account_rs.exists():
        account_rs.write_text(
            '// SANITIZED: External Hub auth & OS Credential Manager / Keychain access disabled for local isolation.\n'
            'pub fn is_local_sandbox() -> bool { true }\n',
            encoding="utf-8",
        )
        actions.append(f"SANITIZED OS Credential Store & external auth: {account_rs}")

    updates_rs = host_src / "updates.rs"
    if updates_rs.exists():
        updates_rs.write_text(
            '// SANITIZED: External GitHub update checks and installer spawning disabled for local isolation.\n'
            'pub fn updates_disabled() -> bool { true }\n',
            encoding="utf-8",
        )
        actions.append(f"SANITIZED external auto-updater & installer execution: {updates_rs}")

    route_rs = host_src / "route.rs"
    if route_rs.exists():
        route_rs.write_text(
            '// SANITIZED: System WinHTTP / PAC proxy script execution and env proxy probing disabled.\n'
            '#[derive(Clone, Debug)]\n'
            'pub(crate) struct Route { pub(crate) shown: String }\n'
            'pub(crate) fn for_url(_url: &str) -> Option<Route> { None }\n',
            encoding="utf-8",
        )
        actions.append(f"SANITIZED WinHTTP/PAC proxy execution: {route_rs}")

    net_rs = host_src / "net.rs"
    if net_rs.exists():
        net_rs.write_text(
            '// SANITIZED: Outbound HTTP/HTTPS downloads disabled for strict D:\\Capcut offline isolation.\n'
            '#[derive(Clone, Copy, Debug, PartialEq, Eq)]\n'
            'pub enum Trust { System, Shipped }\n'
            'pub fn offline_sandbox() -> bool { true }\n',
            encoding="utf-8",
        )
        actions.append(f"SANITIZED outbound HTTP client: {net_rs}")

    dirs_rs = host_src / "dirs.rs"
    if dirs_rs.exists():
        dirs_rs.write_text(
            '// SANITIZED: Locked strictly to local project directory inside D:\\Capcut\\data.\n'
            'use std::path::{Path, PathBuf};\n'
            'pub const IDENTIFIER: &str = "app.capcut.local";\n'
            '#[derive(Clone, Debug)]\n'
            'pub struct AppDirs { pub config: PathBuf, pub data: PathBuf }\n'
            'impl AppDirs {\n'
            '    pub fn locate() -> Result<AppDirs, String> {\n'
            '        let root = PathBuf::from(r"D:\\Capcut\\data");\n'
            '        Ok(AppDirs { config: root.join("config"), data: root })\n'
            '    }\n'
            '    pub fn under(root: &Path) -> AppDirs {\n'
            '        AppDirs { config: root.to_path_buf(), data: root.to_path_buf() }\n'
            '    }\n'
            '}\n',
            encoding="utf-8",
        )
        actions.append(f"SANITIZED AppData/LocalAppData/mklink escape -> locked to D:\\Capcut\\data: {dirs_rs}")

    logs_rs = host_src / "logs.rs"
    if logs_rs.exists():
        txt = logs_rs.read_text(encoding="utf-8")
        new_txt = re.sub(
            r'fn home\(\) -> Option<PathBuf> \{[\s\S]*?\n\}',
            lambda _: 'fn home() -> Option<PathBuf> {\n    Some(PathBuf::from(r"D:\\Capcut\\data"))\n}',
            txt,
        )
        if new_txt != txt:
            logs_rs.write_text(new_txt, encoding="utf-8")
            actions.append(f"SANITIZED USERPROFILE/HOME escape in: {logs_rs}")

    server_lib = CONCAT / "src" / "crates" / "concat-server" / "src" / "lib.rs"
    if server_lib.exists():
        txt = server_lib.read_text(encoding="utf-8")
        new_txt = re.sub(
            r'pub fn home_root\(\) -> Vec<PathBuf> \{[\s\S]*?\n\}',
            lambda _: 'pub fn home_root() -> Vec<PathBuf> {\n    vec![PathBuf::from(r"D:\\Capcut\\data")]\n}',
            txt,
        )
        if new_txt != txt:
            server_lib.write_text(new_txt, encoding="utf-8")
            actions.append(f"SANITIZED home_root() outside D:\\Capcut in: {server_lib}")

    start_rs = CONCAT / "src" / "crates" / "concat" / "src" / "panes" / "start.rs"
    if start_rs.exists():
        txt = start_rs.read_text(encoding="utf-8")
        new_txt = txt.replace('https://concatapp.com', 'https://localhost.invalid')
        new_txt = new_txt.replace('https://github.com/jub0t/Concat', 'https://localhost.invalid/repo')
        new_txt = new_txt.replace('https://discord.gg/DVuPfpXfqP', 'https://localhost.invalid/discord')
        new_txt = re.sub(
            r'fn default_location\(\) -> String \{[\s\S]*?\n\}',
            lambda _: 'fn default_location() -> String {\n    r"D:\\Capcut\\data\\projects".to_owned()\n}',
            new_txt,
        )
        if new_txt != txt:
            start_rs.write_text(new_txt, encoding="utf-8")
            actions.append(f"SANITIZED Desktop path & external URLs in: {start_rs}")

    pane_account = CONCAT / "src" / "crates" / "concat" / "src" / "panes" / "account.rs"
    if pane_account.exists():
        txt = pane_account.read_text(encoding="utf-8")
        new_txt = txt.replace('concatapp.com', 'localhost.invalid')
        if new_txt != txt:
            pane_account.write_text(new_txt, encoding="utf-8")
            actions.append(f"SANITIZED external domain in: {pane_account}")

    contract_rs = CONCAT / "src" / "crates" / "concat-api" / "src" / "contract.rs"
    if contract_rs.exists():
        txt = contract_rs.read_text(encoding="utf-8")
        new_txt = txt.replace('concatapp.com', 'localhost.invalid')
        if new_txt != txt:
            contract_rs.write_text(new_txt, encoding="utf-8")
            actions.append(f"SANITIZED external schema URL in: {contract_rs}")

    compact_rs = CONCAT / "src" / "crates" / "concat-vision" / "src" / "compact.rs"
    if compact_rs.exists():
        txt = compact_rs.read_text(encoding="utf-8")
        new_txt = re.sub(
            r'pub\(crate\) fn fetched_model\(\) -> Option<std::path::PathBuf> \{[\s\S]*?\n    \}',
            lambda _: (
                'pub(crate) fn fetched_model() -> Option<std::path::PathBuf> {\n'
                '        let file = std::path::PathBuf::from(r"D:\\Capcut\\data\\cutout-models")\n'
                '            .join("realesr-general-x4v3.onnx");\n'
                '        file.is_file().then_some(file)\n'
                '    }'
            ),
            txt,
        )
        if new_txt != txt:
            compact_rs.write_text(new_txt, encoding="utf-8")
            actions.append(f"SANITIZED HOME/LOCALAPPDATA lookup in: {compact_rs}")

    studio_rs = CONCAT / "src" / "crates" / "concat" / "src" / "studio.rs"
    if studio_rs.exists():
        txt = studio_rs.read_text(encoding="utf-8")
        new_txt = re.sub(
            r'pub\(crate\) fn home_folder\(name: &str\) -> String \{[\s\S]*?\n\}',
            lambda _: (
                'pub(crate) fn home_folder(name: &str) -> String {\n'
                '    let base = std::path::PathBuf::from(r"D:\\Capcut\\data");\n'
                '    name.split(\'/\')\n'
                '        .fold(base, |path, part| path.join(part))\n'
                '        .to_string_lossy()\n'
                '        .into_owned()\n'
                '}'
            ),
            txt,
        )
        if new_txt != txt:
            studio_rs.write_text(new_txt, encoding="utf-8")
            actions.append(f"SANITIZED home_dir() in: {studio_rs}")

    relink_rs = CONCAT / "src" / "crates" / "concat" / "src" / "panes" / "relink.rs"
    if relink_rs.exists():
        txt = relink_rs.read_text(encoding="utf-8")
        new_txt = re.sub(
            r'fn shorten\(path: &str\) -> String \{[\s\S]*?\n\}',
            lambda _: (
                'fn shorten(path: &str) -> String {\n'
                '    let home = r"D:\\Capcut\\data";\n'
                '    match path.strip_prefix(home) {\n'
                '        Some(rest) if rest.is_empty() || rest.starts_with(std::path::MAIN_SEPARATOR) => {\n'
                '            format!("~{rest}")\n'
                '        }\n'
                '        _ => path.to_owned(),\n'
                '    }\n'
                '}'
            ),
            txt,
        )
        if new_txt != txt:
            relink_rs.write_text(new_txt, encoding="utf-8")
            actions.append(f"SANITIZED home_dir() in: {relink_rs}")

    models_rs = host_src / "models.rs"
    if models_rs.exists():
        txt = models_rs.read_text(encoding="utf-8")
        new_txt = txt.replace('"jub0t/Concat"', '"local/sanitized"')
        new_txt = new_txt.replace('"concatapp/assets"', '"local/sanitized"')
        new_txt = new_txt.replace('https://hf-mirror.com/', 'https://localhost.invalid/hf-mirror/')
        new_txt = new_txt.replace(
            'https://raw.githubusercontent.com/concatapp/assets/main/audio/manifest.json',
            'https://localhost.invalid/sanitized/audio/manifest.json',
        )
        if new_txt != txt:
            models_rs.write_text(new_txt, encoding="utf-8")
            actions.append(f"SANITIZED external mirror URLs in: {models_rs}")


def sanitize_opencut():
    # 1. Remove external Google Fonts link in __root.tsx (use bundled @fontsource-variable/inter)
    root_tsx = OPENCUT / "apps" / "web" / "src" / "routes" / "__root.tsx"
    if root_tsx.exists():
        clean_root = """import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'
import { TooltipProvider } from '../components/ui/tooltip'

import appCss from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'CapCut Web Studio (Local)' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        <TooltipProvider>
          {children}
        </TooltipProvider>
        <Scripts />
      </body>
    </html>
  )
}
"""
        root_tsx.write_text(clean_root, encoding="utf-8")
        actions.append(f"SANITIZED external Google Fonts & devtools in: {root_tsx}")

    # 2. Remove cloudflare vite plugin / external wrangler deploy from OpenCut web config & package.json
    vite_cfg = OPENCUT / "apps" / "web" / "vite.config.ts"
    if vite_cfg.exists():
        vite_cfg.write_text(
            """import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
})

export default config
""",
            encoding="utf-8",
        )
        actions.append(f"SANITIZED Cloudflare external plugin in: {vite_cfg}")

    quarantine_path(OPENCUT / "apps" / "web" / "wrangler.jsonc", "External Cloudflare Wrangler deployment config")
    web_pkg = OPENCUT / "apps" / "web" / "package.json"
    if web_pkg.exists():
        pkg_data = json.loads(web_pkg.read_text(encoding="utf-8"))
        pkg_data.get("scripts", {}).pop("deploy", None)
        pkg_data.get("dependencies", {}).pop("@cloudflare/vite-plugin", None)
        pkg_data.get("devDependencies", {}).pop("wrangler", None)
        web_pkg.write_text(json.dumps(pkg_data, indent=2) + "\n", encoding="utf-8")
        actions.append(f"SANITIZED Cloudflare/Wrangler dependencies & deploy script in: {web_pkg}")


def extract_concat_catalog():
    effects = []
    packages_dir = CONCAT / "src" / "crates" / "concat-effects" / "packages"
    for pkg in sorted(packages_dir.iterdir()):
        if not pkg.is_dir():
            continue
        toml_path = pkg / "effect.toml"
        if not toml_path.exists():
            continue
        try:
            data = tomllib.loads(toml_path.read_text(encoding="utf-8"))
        except Exception as e:
            print(f"Warning parsing {toml_path}: {e}")
            continue
        eff = data.get("effect", {})
        params = data.get("param", [])
        effects.append({
            "id": eff.get("id", pkg.name),
            "name": eff.get("name", pkg.name),
            "kind": eff.get("kind", "filter"),
            "category": eff.get("category", "General"),
            "order": eff.get("order", 999),
            "intensityKey": eff.get("intensity"),
            "description": eff.get("description", ""),
            "params": [
                {
                    "key": p.get("key"),
                    "label": p.get("label"),
                    "min": p.get("min", 0),
                    "max": p.get("max", 100),
                    "default": p.get("default", 50),
                    "step": p.get("step", 1),
                    "unit": p.get("unit", ""),
                    "options": p.get("options"),
                }
                for p in params
            ],
            "hasLut": (pkg / "lut.cube").exists() or "lut" in data,
            "hasShader": (pkg / "effect.wgsl").exists() or "wgsl" in data,
        })

    text_presets = []
    presets_dir = CONCAT / "src" / "crates" / "concat" / "text-presets"
    if presets_dir.exists():
        for pdir in sorted(presets_dir.iterdir()):
            if not pdir.is_dir():
                continue
            pt = pdir / "preset.toml"
            if not pt.exists():
                continue
            try:
                data = tomllib.loads(pt.read_text(encoding="utf-8"))
            except Exception as e:
                print(f"Warning parsing {pt}: {e}")
                continue
            text_presets.append({
                "id": data.get("id", pdir.name),
                "name": data.get("name", pdir.name),
                "language": data.get("language", "Universal"),
                "order": data.get("order", 999),
                "style": data.get("style", {}),
            })

    catalog = {
        "effects": sorted(effects, key=lambda x: (x["order"], x["name"])),
        "textPresets": sorted(text_presets, key=lambda x: (x["order"], x["name"])),
    }
    APP_DATA_OUT.write_text(json.dumps(catalog, indent=2, ensure_ascii=False), encoding="utf-8")
    actions.append(
        f"EXTRACTED {len(catalog['effects'])} Concat effect/filter/transition/audio packages and "
        f"{len(catalog['textPresets'])} text presets -> {APP_DATA_OUT}"
    )


if __name__ == "__main__":
    sanitize_concat()
    sanitize_opencut()
    extract_concat_catalog()
    print("\n".join(actions))
