<div align="center">
  <h1>🌋 Smelt-Next</h1>
  <p><b>A fast, client-side web application for decrypting and patching Nintendo 3DS ROM files - wrapped in a realistic dual-screen handheld console UI.</b></p>

  [![Launch Smelt-Next](https://img.shields.io/badge/Launch-Smelt--Next%20Live-ff5500?style=for-the-badge)](https://vanshksingh.github.io/Smelt-3DS-Decryptor/)
  [![Web](https://img.shields.io/badge/Platform-Web%20%2F%20PWA-blue?style=for-the-badge)](#)
  [![Client-Side](https://img.shields.io/badge/Processing-100%25%20Client--Side-success?style=for-the-badge)](#)
  [![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)](#)
</div>

<p align="center">
  <b>👉 <a href="https://vanshksingh.github.io/Smelt-3DS-Decryptor/">Open Smelt-Next in your browser</a> - no installation required.</b>
</p>

<p align="center">
  <img src="showcase/smelt-next-showcase.gif" alt="Smelt-Next Showcase - Themes, Console Shells, and Backgrounds" width="960" />
</p>

---

## Overview

**Smelt-Next** brings the full **Smelt** ROM decryption and header-patching workflow directly into your browser with zero installation and zero server uploads. Every NCCH partition inspection, `NoCrypto` flag patch, and `.cia` extraction runs locally on your machine using Web Workers and Web Crypto.

Designed to prepare `.3ds`, `.cci`, and `.cia` files for modern emulators (such as Azahar, Lime3DS, or Citra), Smelt-Next pairs a clean batch queue with a skeuomorphic dual-screen handheld interface complete with interactive hardware controls, live telemetry LEDs, and synthesized background music.

---

## Key Features

- **100% Client-Side Processing**: ROMs never leave your device. Decryption, NCCH header inspection, and `.cia` extraction run locally in a dedicated Web Worker (`smelt-next/src/workers/decrypt.worker.js`).
- **Intelligent Pre-flight Analysis**: Reads NCCH headers to detect whether a ROM is encrypted, already decrypted, or simply missing the `NoCrypto` flag at `0x18F`.
- **Fast Metadata Header Patching**: Patches the `NoCrypto` flag in milliseconds when a ROM is already decrypted but fails to boot in emulators.
- **Full Cryptographic Decryption & `.cia` Extraction**: Decrypts encrypted NCCH partitions (including seed-crypto support via bundled `seeddb.bin`) and extracts `.cia` containers into clean, emulator-ready `.cci` / `.3ds` files.
- **Customizable Dual-Screen Console UI**:
  - **15 Shell Colors** (`X` button) - Aqua Blue, Cosmo Black, Flame Red, Midnight Purple, Pearl White, Mint Green, Spicy Orange, Cobalt Blue, and more.
  - **6 UI Themes** (`A` button) - 3 dark themes and 3 light themes, defaulting to **eShop Daylight**.
  - **5 Studio Backgrounds** (`B` button) - including **eShop Mint**, Galaxy, Sunset, and Studio grids.
  - **Synthesized Web Audio BGM** (`Y` button) - built-in procedural music player (`music-service.js`), plus `Power`, `Home`, and D-Pad controls.
- **Batch Queue & Stream/ZIP Downloads**: Drag and drop multiple ROMs, monitor real-time console logs and LED indicators, and download processed ROMs individually or in batch.

---

## Launch / Running Locally

### Live Web App (GitHub Pages)
Use **Smelt-Next** directly in your browser at **[https://vanshksingh.github.io/Smelt-3DS-Decryptor/](https://vanshksingh.github.io/Smelt-3DS-Decryptor/)** - all decryption and header patching runs 100% locally in your browser with zero uploads.

### Running Locally
Because Smelt-Next uses ES modules and Web Workers, serve `smelt-next/` over HTTP rather than opening `index.html` via `file://`:

```bash
python3 -m http.server 8080 -d smelt-next
```

Then open [http://localhost:8080](http://localhost:8080) in Chrome, Safari, Firefox, or Edge.

---

## Why can't I output a `.cia` file?

The developer expressly declines to offer the ability to output encrypted `.cia` containers.

The mathematical and cryptographic reality is that generating a valid `.cia` container requires Nintendo's RSA Private Keys. Unless you are planning on personally breaking into Nintendo Headquarters in Kyoto, bypassing their biometric security, and stealing their internal signing servers, any CIA you generate would be universally rejected by standard hardware and emulators for having a forged signature anyway.

Therefore, **Smelt-Next exclusively outputs decrypted `.cci` or `.3ds` formats**, which are universally accepted by all modern emulators. If you input a `.cia` file, Smelt-Next will intelligently extract the contents and output a clean `.cci` file for you.

---

## Legal & EULA

This Software is designed **solely for the purpose of personal data archival, format shifting, and interoperability of legally obtained, physically owned game media.**

- **NO PIRACY**: You explicitly represent and warrant that any and all files processed through this Software have been legally dumped directly from hardware or media that you legally purchased and own.
- **NO KEYS PROVIDED**: This software does **not** contain Nintendo's proprietary cryptographic AES or RSA keys.
- **DISCLAIMER**: The developer strictly condemns software piracy. The developer shall not be held responsible for your actions should you choose to violate international copyright laws.

Upon launch, Smelt-Next displays an End-User License Agreement (EULA) modal that you must accept before using the application.

---

## Legacy: Smelt for macOS (SwiftUI)

> The original native macOS SwiftUI application has been archived in the [`legacy/`](legacy/) directory (`legacy/Source`, `legacy/Assets`, `legacy/Scripts`, `legacy/Toolchain`).

<p align="center">
  <img width="1205" height="900" alt="Smelt macOS Legacy Screenshot" src="https://github.com/user-attachments/assets/04ca8a87-d5de-4313-bbf8-55262d151e55" />
</p>

### Download & Installation (Legacy macOS)

Download the compiled macOS releases from the [**Releases Page**](https://github.com/vanshksingh/Smelt-3DS-Decryptor/releases). Extract the `.zip` and drag `Smelt.app` into your Applications folder.

*Note: The pre-compiled macOS release requires an **Apple Silicon (M1/M2/M3/M4)** Mac, as the bundled decryption toolchain is compiled for `arm64`. Intel Macs are not supported by the pre-compiled `.zip` release.*

#### macOS Gatekeeper Warning
Because the legacy app is not signed through an Apple Developer account, macOS Gatekeeper may show an **"unidentified developer"** warning:

1. Double-click `Smelt.app` - macOS will show a warning popup saying the app cannot be opened.
2. Click **OK** or **Cancel** to close the popup.
3. Open **System Settings** → **Privacy & Security**.
4. Scroll down to the **Security** section where it says *Smelt was blocked from use because it is not from an identified developer*.
5. Click **Open Anyway** and enter your Mac login password when prompted.

### Build and Deploy (Legacy macOS)

To compile the archived SwiftUI application from source on macOS:

1. Clone this repository and open Terminal in the project directory.
2. Run the legacy build script:
   ```bash
   bash legacy/Scripts/build_app.sh
   ```
3. The build script resolves `legacy/` as its workspace root, compiles the binary, copies toolchain resources, removes Gatekeeper quarantine flags (`com.apple.quarantine`), and deploys `Smelt.app` to `~/Downloads/Smelt.app`.

---

## Acknowledgements & Credits

Smelt and Smelt-Next are built on top of foundational utilities and research from the 3DS homebrew and preservation communities:

* **[profi200](https://github.com/profi200)**: Original developer of `makerom` and `ctrtool`, essential core components of the [3DSGuy/Project_CTR](https://github.com/3DSGuy/Project_CTR) toolchain.
* **[3DSGuy](https://github.com/3DSGuy)**: Primary maintainer of the modernized [Project_CTR](https://github.com/3DSGuy/Project_CTR) suite.
* **[matiffeder](https://github.com/matiffeder)**: Creator of the original [Batch CIA 3DS Decryptor](https://github.com/matiffeder/stuff) scripts upon which this workflow was modeled.
* **54634564**: Developer of the core `decrypt` utility.
* **[shijimasoft](https://github.com/shijimasoft)**: Creator of [ctrdecrypt](https://github.com/shijimasoft/ctrdecrypt), the NCCH decryption engine.
