<p align="center">
  <img src="./assets/logo.svg" width="80" height="80" alt="Jadense Science Logo">
</p>

<h1 align="center">Jadense Science</h1>

<p align="center"><strong>Read papers, verify sources, and edit publication figures locally in DeepSeek Harness</strong></p>

<p align="center">
  <a href="https://www.deepseek.com/harness/"><img src="https://img.shields.io/badge/DeepSeek_Harness-%5E0.2.2--rc.3-0fa76e" alt="DeepSeek Harness ^0.2.2-rc.3"></a>
  <a href="https://github.com/jadense-ai/dsh-science/releases/latest"><img src="https://img.shields.io/github/v/release/jadense-ai/dsh-science?color=0fa76e" alt="GitHub Release"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0--only-475569" alt="AGPL-3.0-only"></a>
  <a href="#data-and-privacy"><img src="https://img.shields.io/badge/Local--First-No_Account_Required-0fa76e" alt="Local-First &amp; No Account Required"></a>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <strong>English</strong>
</p>

<p align="center">
  <a href="https://github.com/jadense-ai/dsh-science/releases/download/v1.0.3/jadense-dsh-science-1.0.3.tgz"><strong>⬇️ Download v1.0.3 Plugin (.tgz)</strong></a> ·
  <a href="https://jadense-ai.github.io/dsh-science/en/">🌐 Live Demo</a> ·
  <a href="#quick-start">⚡ 3-Minute Start</a> ·
  <a href="#editable-paper-figures">🎨 8 Editable Paper Figures</a> ·
  <a href="https://jadense-ai.github.io/dsh-science/en/guide.html">📖 User Guide</a> ·
  <a href="https://github.com/jadense-ai/dsh-science/issues">💬 Feedback</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/readme/hero-banner-en-dark.svg">
    <img src="./docs/readme/hero-banner-en.svg" alt="Jadense Science: Verify paper sources and edit layered figures in DeepSeek Harness" width="100%">
  </picture>
</p>

**Jadense Science** is a local research plugin built for scientists, postdocs, and students using **DeepSeek Harness (DSH)**. Drop your project PDFs into a workspace to read and take notes, click inline page citations in AI answers to verify the exact passage in the manuscript, and turn experimental data into layered vector figures you can keep editing. **No Python setup and no account are required**—everything runs locally out of the box, and the plugin automatically stays quiet when you open ordinary coding projects.

---

<a id="features"></a>

## Everyday Research Workflows

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/readme/feature-panorama-en-dark.svg">
    <img src="./docs/readme/feature-panorama-en.svg" alt="Jadense Science four everyday workflows: paper reading, source verification, editable figures, and search" width="100%">
  </picture>
</p>

| Everyday Pain Point | Generic Chat Tabs & Flat Exports | Jadense Science (Inside DeepSeek Harness) |
| --- | --- | --- |
| **Checking AI answers** | Numbers and claims have no clear page link, forcing you to hunt through the PDF by hand | Key claims include clickable page links—hover to preview the quote, click to jump straight to the highlighted PDF passage, with clear notices on scanned pages |
| **Revising paper figures** | Flat raster images force you to redraw the whole figure just to tweak a font size or swap new data | Text, arrows, and curves live on separate layers; rerun your script to update a curve in place without disturbing your layout, sized to `183 mm` print standards |
| **Switching to coding** | Always-on research prompts clutter everyday software engineering conversations | Default **Auto** mode activates only in folders with papers, keeping ordinary coding workspaces completely clean |

- **Separate Personal & Project Libraries**: Keep core references in your personal library across projects, and store project-specific PDFs and notes right inside your workspace. Drag in PDF, BibTeX, RIS, or CSL-JSON files together with automatic metadata extraction and deduplication. Read in **Original PDF** or reflow dense two-column papers into a comfortable **Reading Mode** (preserving crisp figures and reconstructed 3-line tables), with 4-color highlights and Markdown notes synced across both views. [Reader & notes guide →](https://jadense-ai.github.io/dsh-science/en/guide.html#reader)
- **Editable Layered Scientific Figures**: Manage all your figures in the left **Figure Library**, and fine-tune active figures right beside your chat in **Figure Studio**. Start from 8 built-in bilingual journal templates or plot your own CSV data—every label, arrow, and sub-panel stays on its own editable layer, with free local export to PNG, layered SVG (ready for Illustrator or Inkscape), and PDF. [Scientific figures guide →](https://jadense-ai.github.io/dsh-science/en/guide.html#figures)
- **Built-in Literature Search & Open Skills**: Search arXiv, PubMed, Crossref, OpenAlex, Semantic Scholar, and Google Scholar directly from your machine and save papers in one click. Install open-source skills from GitHub for systematic literature screening, statistical analysis, and pre-submission checks without signing in. [Research workshop guide →](https://jadense-ai.github.io/dsh-science/en/guide.html#workshop)
- **Optional Cloud Sync & Project Download**: Connect a [Jadense China](https://jadense.cn) account whenever you want to use account chat/image models, personal cloud files, saved papers, or download existing cloud research projects to your computer with resumable file transfers. Leaving it disconnected has zero impact on local features. [Project migration guide →](https://jadense-ai.github.io/dsh-science/en/guide.html#migration) · [Full feature overview →](https://jadense-ai.github.io/dsh-science/en/features.html)

Use `/jds-slides` in chat with your audience, time limit, and main findings. The skill helps you structure the talk, choose evidence and figures for each slide, and check readability against your university or event template. DSH can use its built-in `office-pptx` skill to work with PowerPoint files. The local tools enabled in your session determine whether you can read a template, create an editable PPTX, preview slides, or export a PDF.

---

<a id="quick-start"></a>

## ⚡ 3-Minute Quick Start

### Before You Begin

1. **Software**: Install [DeepSeek Harness](https://www.deepseek.com/harness/) (compatible with `^0.2.2-rc.3`, verified on `0.2.2-rc.5` Desktop and local Web Host).
2. **No Python, no account needed**: PDF parsing, reflowed reading, notes, and vector figure editing all ship offline inside the plugin.
3. **Chat model**: Paper Q&A and script plotting use whichever chat model you already set up in DSH; optional AI bitmap generation supports your own API keys (BYOK) or a Jadense account.

### Step 1: Install the plugin (Desktop)

To install this release from npm on Windows Desktop, enter `@jadense/dsh-science@1.0.3` under **Plugins → Add plugin**, install it, then select **Enable now**. For a terminal installation, quit the host, run `dsh plugin --profile desktop add @jadense/dsh-science@1.0.3`, then reopen it.

You can also download the archive. Keep its original filename and follow the steps below with the archive intact. [Download jadense-dsh-science-1.0.3.tgz](https://github.com/jadense-ai/dsh-science/releases/download/v1.0.3/jadense-dsh-science-1.0.3.tgz)

**Windows Desktop**

In the DSH sidebar, open **Plugins → Add plugin**. In File Explorer, right-click the downloaded package and select **Copy as path**. Paste it into **Package name or address** and remove the surrounding quotation marks, or paste the package download link above. Click **Install**, then **Enable now**.

**Terminal installation (Windows / macOS)**

For a terminal installation, open DeepSeek Harness Desktop once and let the main window load. Quit the app from the system tray on Windows or with `⌘Q` on macOS. Run the command for your system in your Downloads folder and wait for the terminal prompt before reopening DSH.

**Windows PowerShell**

```powershell
dsh plugin --profile desktop add (Resolve-Path .\jadense-dsh-science-1.0.3.tgz).Path
```

**macOS Terminal**

```sh
dsh plugin --profile desktop add "$PWD/jadense-dsh-science-1.0.3.tgz"
```

<details>
<summary><strong>Local Web Host · <code>dsh</code> not found in PowerShell · Upgrading from preview · Checksum verification</strong></summary>

- **Install on a local Web Host (Windows / macOS / Linux)**: Download the same `.tgz`, stop your running Web Host, replace `--profile desktop` with `--profile web` in the command above, wait for the command to finish, and restart Web Host. If you run DSH via `npx`, replace the leading `dsh` with `npx @deepseek-ai/dsh@0.2.2-rc.5`.
- **`dsh` not found in Windows PowerShell?**: Use the bundled CLI at `resources\runtime\cli\bin\dsh.cmd` inside your DSH Desktop install folder: `& "C:\path\to\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add ...` with the same arguments.
- **Upgrade from early preview `jadense-in-dsh`**: If you previously installed `jadense-in-dsh`, run `dsh plugin --profile desktop remove jadense-in-dsh` first (`web` for Web Host), then add the new `.tgz`. All existing libraries, highlights, figures, and chats are preserved intact.
- **Verify SHA-256 checksum**: Save [SHA256SUMS](https://github.com/jadense-ai/dsh-science/releases/download/v1.0.3/SHA256SUMS) in the same folder. Run `(Get-FileHash -Algorithm SHA256 .\jadense-dsh-science-1.0.3.tgz).Hash` in PowerShell, `shasum -a 256 -c SHA256SUMS` on macOS, or `sha256sum -c SHA256SUMS` on Linux. You can also copy commands by OS in the **[Online Install Guide](https://jadense-ai.github.io/dsh-science/en/install.html)**.

</details>

### Step 2: Read Your First Paper & Check Citations

1. In DSH, click **Library (`文献库`)** in the left sidebar, and choose either your global personal library or the current project library.
2. Drag in a digital PDF with selectable text and open the **Academic Reader (`打开学术阅读器`)** to try both **Original (`原文`)** and single-column **Reading Mode (`阅读模式`)**.
3. Highlight a key sentence or jot down a Markdown note; click **`@Cite` (`@引用本篇`)** at the top of the reader to ask a question, then hover or click any blue page citation in the answer to jump straight back to that paragraph in the PDF.

### Step 3: Create Your First Editable Figure

- **Create a blank artboard**: In the Figure Library (`绘图库`), choose **New Artboard** to create a blank double-column figure. Examples in the empty library let you try layer editing and local export.
- **Plot your own experimental data**: Drop `measurements.csv` into your workspace, enter **`/jds-figure`** (or type `/` and pick `jds-figure`) in the chat input, and ask: *“/jds-figure Plot the mean curve with an error band into panel B, formatted for a 183 mm double-column figure with 7 pt axis labels.”* Follow-up edits in the same chat do not need `/jds-figure` again—just ask the AI to rerun the script to update the curve in place without messing up the rest of your layout.

---

<a id="editable-paper-figures"></a>

## Interface Tour & Eight Editable Paper Figures

<p align="center">
  <img src="./docs/readme/workbench-showcase-en.png" alt="Jadense Science in DeepSeek Harness: verifying paper citations, editing layered figures, organizing project papers, and installing open skills" width="100%">
</p>

The Figure Library includes **eight original bilingual figure templates** pre-sized to standard `183 mm` double-column journal width (`8 pt` panel letters, `5–7 pt` labels), with every line, curve, and text label kept on editable vector layers. Click any of the four live SVGs below to inspect full detail, or browse all eight in the **[Online Vector Gallery](https://jadense-ai.github.io/dsh-science/en/features.html#vector-gallery)**:

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="./docs/samples/en/transport-section.svg"><img src="./docs/samples/en/transport-section.svg" alt="Mechanism cross-section: Capillary supply in a porous ceramic evaporator" width="100%"></a>
      <p align="center"><sub><strong>01 · Mechanism Cross-Section</strong> (Porous ceramic capillary supply · 196 editable layers)</sub></p>
    </td>
    <td width="50%" valign="top">
      <a href="./docs/samples/en/strategy-atlas.svg"><img src="./docs/samples/en/strategy-atlas.svg" alt="Comparative overview: Passive roof cooling strategies" width="100%"></a>
      <p align="center"><sub><strong>02 · Comparative Overview</strong> (Passive roof cooling assemblies &amp; curves · 388 editable layers)</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="./docs/samples/en/ablation-compare.svg"><img src="./docs/samples/en/ablation-compare.svg" alt="Quantitative results: Paired soil-column profiles and confidence bands" width="100%"></a>
      <p align="center"><sub><strong>04 · Quantitative Results</strong> (Paired observations, depth profiles &amp; confidence bands)</sub></p>
    </td>
    <td width="50%" valign="top">
      <a href="./docs/samples/en/thermal-storage-wheel.svg"><img src="./docs/samples/en/thermal-storage-wheel.svg" alt="Review wheel diagram: Nine-sector thermal energy storage" width="100%"></a>
      <p align="center"><sub><strong>08 · Review Diagram</strong> (Nine-sector thermal storage · editable curved text)</sub></p>
    </td>
  </tr>
</table>

<details>
<summary><strong>View all 8 bilingual figure templates, use cases, and published layout references</strong></summary>

| Figure Type | Typical Use Case & Included Example (Original Schematics & Simulated Data) | Published Layout Reference |
| --- | --- | --- |
| **Mechanism cross-section** | Illustrate internal material structures and transport processes (ceramic cutaway, pore menisci, wetting fronts). | *Nature Communications*, [passive cooling & atmospheric water, Fig. 5](https://www.nature.com/articles/s41467-026-74110-z/figures/5) |
| **Comparative overview** | Compare experimental designs alongside measured curves (shading, ventilation, and evaporative roofs). | *Nature Reviews Clean Technology*, [passive cooling for buildings, Fig. 1](https://www.nature.com/articles/s44359-026-00177-y/figures/1) |
| **Experimental procedure** | Walk through measurement and calibration stages (probe scan grid, raw height map, and residuals). | *Nature Photonics*, [compressive microscopy, Fig. 1](https://www.nature.com/articles/s41566-026-01974-4/figures/1) |
| **Quantitative results** | Combine multi-panel statistical plots (paired soil columns, spatial profiles, time series, confidence bands). | *Nature Climate Change*, [canopy-mediated climate feedbacks, Fig. 3](https://www.nature.com/articles/s41558-026-02692-z/figures/3) |
| **Closed-loop optimization** | Show iterative “measure → surrogate model → next candidate” experimental loops. | *Nature Synthesis*, [self-driving reaction optimization lab, Fig. 2](https://www.nature.com/articles/s44160-026-01053-0/figures/2) |
| **Workflow** | Map multi-step analysis pipelines with quality checks (diffraction calibration, fitting, residual checks). | *Nature Communications*, [crystal structure determination, Fig. 1](https://www.nature.com/articles/s41467-026-70035-9/figures/1) |
| **Architecture** | Present model architectures next to reconstruction outputs (multi-scale encoder, skip links, terrain transects). | *Nature Communications*, [Cross-Unet, Fig. 9](https://www.nature.com/articles/s41467-026-73817-3/figures/9) |
| **Review diagram** | Summarize a field across radial categories and curved labels in review articles. | *Nature Reviews Clean Technology*, [electrified thermal storage, Supp. Fig. 1, p. 22](https://static-content.springer.com/esm/art%3A10.1038%2Fs44359-025-00131-4/MediaObjects/44359_2025_131_MOESM1_ESM.pdf#page=22) |

</details>

---

<a id="data-and-privacy"></a>

## Data Privacy & Local Storage: Your Manuscripts Stay on Your Machine

| How You Use It | What You Need | Where Data Goes & Billing |
| --- | --- | --- |
| **Local-first workflow (Default)** | No account, no extra API keys | PDF parsing, single-column reflow, highlights, Markdown notes, and PNG / SVG / PDF exports run completely offline on your computer. Literature search, metadata lookup, and GitHub skill downloads connect directly from your machine to those public websites. |
| **Bring Your Own Key (BYOK)** | Chat uses your DSH model; for AI bitmap images, add OpenAI Images, Seedream, or Gemini keys in **Settings → Image Config** | API keys are stored encrypted in your OS credential store (never exposed in plaintext to the UI or model). Requests go straight to your chosen provider, with **no automatic retries on failed paid image calls** to avoid duplicate charges. |
| **Optional Jadense Account** | Sign in under **Settings → Connect Jadense** (currently serving [Jadense China](https://jadense.cn)) | Access permitted account chat/image models, personal cloud drive, saved papers, subscriber skill mirrors, and resumable cloud-to-local project downloads. Disconnecting has zero effect on local features. |

**Where your local files are stored (plain, portable files you can back up anytime):**

| Content | Default Folder |
| --- | --- |
| Personal paper library | `$DSH_HOME/jadense/library/` (customizable in **Settings → General**) |
| Project papers & reading notes | `<workspace>/papers/` stores original PDFs; `.jadense/papers/<id>/` stores metadata, extracted text, highlights, and Markdown notes |
| Scientific figures & artboards | `$DSH_HOME/jadense/plotfig/` |
| Installed research skills | `<workspace>/.dsh/skills/` or globally under `$DSH_HOME/skills/` |

---

<a id="architecture"></a>

## Build from Source & Technical Reference

Verified from a clean checkout with **Node.js 24.10.0** and **npm 11.6.1**. Clone the repository to compile the client, PDF parser, and preview worker, run unit and site contract tests, and build the installable `.tgz` package without any private backend:

```sh
npm ci
npm test
npm pack
```

- `npm pack` produces `jadense-dsh-science-1.0.3.tgz` in the root folder, ready for `dsh plugin add`.
- Run `npm run docs:build` to rebuild the bilingual GitHub Pages site (`/docs`), or `node tools/build-readme-assets.mjs` to regenerate the README illustrations.
- On Windows with DSH Desktop and Microsoft Edge installed, set `DSH_DESKTOP_EXE` and run `node test/smoke.mjs --package ./jadense-dsh-science-1.0.3.tgz --browser --transfers` for isolated end-to-end verification, or `node tools/export-journal-samples.mjs ./journal-samples` to export all eight sample suites.

<details>
<summary><strong>Architecture &amp; 9 controlled Agent tools for plugin developers (click to expand)</strong></summary>

1. **On-Demand Prompt Assembly (`0 B` in Coding Chats)**: Research Mode resolves in order: `sessionOverride (on|off) → .jadense/papers in workspace → jadense-research preset → defaultMode (auto)`. The Scientific Figure harness registers as a bundled `/jds-figure` DSH skill via `ctx.skills` (`userInvocable: true, modelInvocable: false`) paired with `agent/pre-step` and `system-prompt/assemble` hooks so typing `/jds-figure` (or continuing a figure from the Figure Library) activates live session canvas context for subsequent turns. When inactive, hooks strip all research and plotting instructions (`0 B` injected). Dynamic blocks containing paper titles or paths set `interpolate: false` so LaTeX `{{...}}` macros never break host template rendering.
2. **Open Five-Layer Local Paper Format**: Each imported paper writes five plain text/JSON files under `.jadense/papers/<paperId>/`—`meta.json` (canonical metadata & dedup key), `outline.json` (section tree, normalized paragraph coordinates `blocks`, and 3-line table matrices), `fulltext.md` (page-anchored text), `annotations.jsonl` (4-color highlights), and `notes.md`—without creating hidden folders in non-paper projects.
3. **Decoupled Figure Assets & Per-Figure Locks**: Figures persist under `plotfig/figures/<figureId>/` backed by a content-addressed asset pool. During AI layout edits or paid image generation, the host acquires an exclusive per-figure lock (`423 PLOTFIG_FIGURE_BUSY` on concurrent writes) and renders an offline PNG preview so vision models can verify layout and typography.

| Tool Name | Purpose | Safety & Permission Boundary |
| --- | --- | --- |
| `jadense_paper_library` | Search/list local libraries, import citations or workspace PDFs, update tags/notes, export references | Restricted to authorized workspaces or personal library; cannot delete papers or access arbitrary host paths |
| `jadense_paper_read` | Read papers by overview, page range, section, search query, or annotations | Capped at 8 pages per call; returns `jadense-cite://` paragraph links and `missingTextPages` notices |
| `queryScholar` | Search 6 public academic databases with one-click library import | Connects directly from your machine under each source's own access and quota rules |
| `jadense_plotfig_canvas` | Inspect, create, or edit layered artboards, import workspace script outputs, set print `pt` sizing, and render previews | Scoped to figures attached to the active chat; guarded by per-figure locks and workspace path checks |
| `jadense_plotfig_generate` | Generate figures, version chains, or transparent layers via account models or BYOK keys | Verifies attachment and locks before billing; request fingerprinting with zero auto-retry |
| `jadense_search_skills` | Browse and search the open-source research skill catalog | Read-only public catalog query |
| `jadense_install_skill` | Install a skill into the current workspace or globally | Overwriting an existing skill requires user `approval`; CDN mirror checks subscriber status |
| `jadense_cloud_files` | Browse, upload, and download personal Jadense cloud files | Requires explicit account sign-in; local file access confined to authorized workspaces |
| `jadense_lab_resources` | Read and update personal cloud lab resource records | Requires explicit account sign-in with version checks to prevent concurrent overwrites |

</details>

---

<a id="support"></a>

## Support the Project

If **Jadense Science** saves you time checking paper citations or preparing figures for a manuscript or group meeting, please consider giving the repository a **Star ⭐** at the top right or sharing it with your labmates and colleagues.

If you would like to buy the maintainers a coffee to support long-term open-source maintenance:

- ☕ **[Open the Alipay / WeChat Pay Sponsorship Page](./support/README.md)** (completely voluntary—donations never gate software features or exchange for API credits, subscriptions, or commercial support).

## Star History

<p align="center">
  <a href="https://www.star-history.com/#jadense-ai/dsh-science&Date">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=jadense-ai/dsh-science&amp;type=Date&amp;theme=dark">
      <img alt="Jadense Science Star History Chart" src="https://api.star-history.com/svg?repos=jadense-ai/dsh-science&amp;type=Date" width="100%">
    </picture>
  </a>
</p>

## License & Feedback

- **License & brand policy**: Original client source code is licensed under **[AGPL-3.0-only](./LICENSE)**, while bundled third-party components retain their own licenses (see **[Third-Party Notices](./THIRD_PARTY_NOTICES.md)**). The `Jadense`, `Jadense Science`, and `攻玉科研` names and the three-whale logo are governed by **[BRAND.md](./BRAND.md)**; UI guidelines are documented in **[DESIGN.md](./DESIGN.md)**.
- **Bug reports & suggestions**: Open an issue on **[GitHub Issues](https://github.com/jadense-ai/dsh-science/issues)** with your OS, DSH version, plugin version, profile (`desktop` or `web`), and steps to reproduce (please remove personal API keys and unpublished manuscript data before posting).
