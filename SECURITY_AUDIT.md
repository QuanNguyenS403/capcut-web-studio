# Security Audit & Multi-Layer Sanitization Report

**Scope:** `D:\Capcut\repos\OpenCut` & `D:\Capcut\repos\Concat`  
**Isolation Policy:** All packages, caches, databases, media files, and runtime state are strictly locked inside `D:\Capcut`.

## Layer 1: Static Binary, Hook & Build Script Inspection
- **Git Hooks:** Verified 0 non-sample hooks in both repositories.
- **Binaries, Installers & External Downloaders Quarantined (`D:\Capcut\quarantine\`):**
  - `Concat/android-native/gradle/wrapper/gradle-wrapper.jar`
  - `Concat/android-native/gradlew.bat`
  - `Concat/scripts/ci/smoke-windows.ps1` (touched `LOCALAPPDATA` & `ShellExecute`)
  - `Concat/scripts/bundle-cards.sh` (touched `LOCALAPPDATA`)
  - `Concat/scripts/readme/` (sponsor/proxy referral badge scripts)
  - `Concat/scripts/ci/fetch.sh` (external curl downloader)
  - `Concat/scripts/ci/onnxruntime.sh` (external NuGet/`fetch.sh` downloader)
  - `Concat/src/scripts/ffmpeg-macos.sh` (external curl FFmpeg tarball downloader)
  - `Concat/src/scripts/ffmpeg-mobile.sh` (external curl FFmpeg tarball downloader)
  - `Concat/src/scripts/android-libs.sh` (external `fetch.sh` Android ONNX downloader)
  - `Concat/scripts/models.py` (external HuggingFace/GitHub model downloader)
  - `Concat/assets/windows/` (InnoSetup/WiX installers referencing `APPDATA`/`LOCALAPPDATA`)
  - `OpenCut/apps/web/wrangler.jsonc` (Cloudflare Workers deployment config)
- **`package.json` Lifecycle Scripts:** Verified 0 `preinstall` / `postinstall` / `prepare` scripts in `OpenCut` and `app`.

## Layer 2: External Tracking, Sponsor Ads & Network Call Inspection
- **Sponsor / Referral / Tracking URLs in `Concat`:**
  - Replaced `proxyon.io`, `JUB0T`, `trendshift.io`, `star-history.com`, `contrib.rocks`, `concatapp.com`, `discord.gg`, and `github.com/jub0t/Concat` across 58 Concat docs, READMEs, and all 27 locale JSON files (`src/crates/concat/locales/*.json`).
- **External Network & Deploy Config in `OpenCut`:**
  - Removed external Google Fonts links (`fonts.googleapis.com`, `fonts.gstatic.com`) from `OpenCut/apps/web/src/routes/__root.tsx` in favor of locally bundled `@fontsource-variable/inter`.
  - Removed `@cloudflare/vite-plugin`, `wrangler`, and `deploy` script from `OpenCut/apps/web/vite.config.ts` and `OpenCut/apps/web/package.json`.

## Layer 3: OS Credential Store, Proxy Execution & Host Filesystem Escape Neutralization
- **`Concat/src/crates/concat-host/src/account.rs`:** Neutralized Windows Credential Manager (`CredReadW`/`CredWriteW`/`CredDeleteW`), macOS Keychain, and `concatapp.com` OAuth polling.
- **`Concat/src/crates/concat-host/src/dirs.rs`:** Neutralized `%APPDATA%`, `%LOCALAPPDATA%`, and `cmd /C mklink /J` junction creation; locked `AppDirs::locate()` strictly to `D:\Capcut\data`.
- **`Concat/src/crates/concat-host/src/logs.rs`:** Locked `home()` to `D:\Capcut\data` (removed `USERPROFILE`/`HOME` lookup).
- **`Concat/src/crates/concat-host/src/route.rs`:** Neutralized `WinHttpGetProxyForUrl` / PAC proxy script execution and environment proxy probing.
- **`Concat/src/crates/concat-host/src/net.rs`:** Disabled outbound HTTP/HTTPS network client calls.
- **`Concat/src/crates/concat-host/src/updates.rs`:** Disabled `api.github.com` release fetching and `msiexec`/`sh` self-updaters.
- **`Concat/src/crates/concat-host/src/capcut.rs`:** Restricted `drafts_folder()` from scanning external `%LOCALAPPDATA%` / `~/Movies`; locked to `D:\Capcut\data\capcut-drafts`.
- **`Concat/src/crates/concat-vision/src/compact.rs`, `concat-host/src/enhance.rs`, `concat-render/src/upscale.rs`:** Removed `HOME` / `LOCALAPPDATA` (`app.concat.editor`, `org.standalones.concat`) model probing in `fetched_model()` and tests; locked strictly to `D:\Capcut\data\cutout-models`.
- **`Concat/src/crates/concat-server/src/lib.rs`:** Locked `home_root()` strictly to `D:\Capcut\data`.
- **`Concat/src/crates/concat/src/studio.rs` & `panes/relink.rs`:** Locked `home_folder()` and `shorten()` strictly to `D:\Capcut\data` (removed `std::env::home_dir()` host probes).
- **`Concat/src/crates/concat-host/src/models.rs`:** Replaced external GitHub/HF mirror constants (`jub0t/Concat`, `concatapp/assets`, `hf-mirror.com`) with `localhost.invalid`.
- **`Concat/src/crates/concat/src/panes/start.rs` & `account.rs`:** Locked default project folder to `D:\Capcut\data\projects` and replaced external links (`concatapp.com`, `discord.gg`, `github.com/jub0t/Concat`).

## Layer 4: Runtime Isolation Inside `D:\Capcut`
- `.npmrc` configured with project-local `store-dir` and `cache` inside `D:\Capcut\.pnpm-store` and `D:\Capcut\.npm-cache`, plus `ignore-scripts=true`.
- Local database, uploaded media, and rendered exports strictly inside `D:\Capcut\data\` (`capcut.db.json`, `media/`, `exports/`) enforced with `safeResolve` path-traversal checks.
