# macOS Storage Investigation Report

**Date:** December 19, 2026  
**Volume:** `/System/Volumes/Data` — `228Gi` total, `196Gi` used, **`7.2Gi` available** (`97%` capacity at time of scan)  
**Mode:** Read-only investigation (zero files or caches deleted)

---

## 1. Safe Temporary Caches (Low Risk — Rebuilt Automatically if Needed)

| Exact Path | Size | Contents | Safe to Remove? | Potential Consequences |
| :--- | ---: | :--- | :--- | :--- |
| `/Users/balakrishna/Library/Caches/Homebrew` | `2.7G` | Downloaded Homebrew `.tar.gz`/bottle archives | **Yes** (`brew cleanup`) | Future `brew reinstall` will re-download bottles. |
| `/Users/balakrishna/Library/Caches/Google` | `2.0G` | Google Chrome / Updater HTTP & media caches | **Yes** | Chrome will re-cache web assets; active tabs/cookies in `Application Support/Google/Chrome` are untouched. |
| `/Users/balakrishna/Library/Caches/antigravity-updater` | `345M` | Downloaded Antigravity app update installers | **Yes** | Next update check re-downloads the installer if needed. |
| `/Users/balakrishna/Library/Caches/com.google.antigravity` | `455M` | Antigravity IDE HTTP/Electron cache | **Yes** (when app closed) | App rebuilds cache on next launch. |
| `/Users/balakrishna/Library/Application Support/Cursor/CachedData` | `291M` | Cursor V8 code cache | **Yes** (when Cursor closed) | Cursor regenerates code cache on next launch. |
| `/Users/balakrishna/Library/Application Support/Cursor/logs` | `363M` | Historical Cursor IDE log files | **Yes** | Old IDE logs removed; no settings or history affected. |

---

## 2. Optional Developer Caches & Tooling Artifacts (Requires Explicit Approval)

| Exact Path | Size | Contents | Safe to Remove? | Potential Consequences |
| :--- | ---: | :--- | :--- | :--- |
| `/Users/balakrishna/Library/Caches/ms-playwright` | `1.0G` | Downloaded Playwright browser binaries | **Optional** | Must re-run `npx playwright install` if Playwright tests are used. |
| `/Users/balakrishna/Library/Caches/ms-playwright-go` | `251M` | Playwright Go browser binaries | **Optional** | Must re-download if Playwright Go is used. |
| `/Users/balakrishna/Library/Caches/pnpm` | `741M` | pnpm global content-addressable store/cache | **Optional** | Future `pnpm install` re-fetches packages. |
| `/Users/balakrishna/Library/Caches/CocoaPods` | `733M` | iOS CocoaPods pod cache | **Optional** | Future `pod install` re-downloads pods. |
| `/Users/balakrishna/Library/Caches/puccinialin` | `645M` | Rust/Python build cache (maturin/puccinialin) | **Optional** | Future source builds re-download/recompile. |
| `/Users/balakrishna/Library/Caches/node-gyp` | `348M` | Cached Node.js C++ header tarballs | **Optional** | Future native addon builds re-download headers. |
| `/Users/balakrishna/Library/Caches/pip` | `255M` | Python pip wheel/HTTP cache | **Optional** | Future `pip install` re-downloads wheels. |
| `/Users/balakrishna/Library/Application Support/Cursor/User/globalStorage` | `20G` | Cursor extension state, AI/chat DB (`state.vscdb`), and global extension storage | **Caution — Review First** | Removing this deletes Cursor chat history and global extension state. |
| `/Users/balakrishna/Library/Application Support/Claude-3p/vm_bundles` | `10G` | Claude Desktop Linux VM image bundles | **Caution — Review First** | Claude Desktop code/VM execution will re-download the 10 GB VM bundle if needed. |
| `/Users/balakrishna/Library/Application Support/com.wondershare.Installer` | `1.0G` | Wondershare installer files | **Optional** (if not reinstalling) | Must re-download Wondershare installer if needed later. |
| `/Users/balakrishna/Library/Developer/Xcode` & `CoreSimulator` | `< 300K` | Minimal `UserData` (`224K`), `DerivedData` (`0B`), `CoreSimulator` (`4K`) | **N/A** (negligible) | No meaningful space to reclaim here. |
| Docker | N/A | Docker daemon not running / socket absent | **N/A** | Could not query `docker system df` without daemon running. |

---

## 3. Personal Files — Do Not Touch

| Exact Path | Size | Contents |
| :--- | ---: | :--- |
| `/Users/balakrishna/Downloads` | `3.1G` | User downloads (installers, archives, documents) |
| `/Users/balakrishna/YSM_WEBSITE` | `1.2G` | Active `YSM_WEBSITE` repo, `YSM_WEBSITE_backup_*`, `recovered_nov27`, `.env.local` |
| `/Users/balakrishna/Movies` | `440K` | User movie/video files |
| `/Users/balakrishna/Desktop` | `140K` | User desktop files |
| `/Users/balakrishna/Pictures` | `8.0K` | User pictures |

---

## 4. System-Managed & Protected Application Storage — Do Not Touch

| Exact Path | Size | Notes |
| :--- | ---: | :--- |
| `/Users/balakrishna/Library/Application Support/Google/Chrome` | `3.6G` | Active Chrome profiles, bookmarks, extensions, and local storage. |
| `/Users/balakrishna/Library/Application Support/Antigravity IDE` & `Antigravity` | `3.8G` (`2.9G` + `928M`) | Active Antigravity IDE state and workspace data. |
| `/Users/balakrishna/Library/Application Support/Code` | `2.1G` | VS Code extensions and user state. |
| `/Users/balakrishna/Library/Containers` | Scan timed out on macOS TCC/iCloud containers | System-sandboxed app containers; do not delete manually. |

---

## Next Steps (Awaiting Your Approval)

No files or caches have been deleted. Also note that `/System/Volumes/Data` currently shows **`7.2Gi` available** (above the 5 GB threshold for `npm run build`). Let me know:
1. Which **Safe Temporary Caches** (e.g., `Homebrew` `2.7G`, `Google` cache `2.0G`) you approve cleaning, if any; and
2. Whether you want to proceed with re-running `npm run build` now that `7.2Gi` is available.
