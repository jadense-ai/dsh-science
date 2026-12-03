<p align="center">
  <img src="./assets/logo.svg" width="80" height="80" alt="Jadense Science Logo">
</p>

<h1 align="center">Jadense Science</h1>

<p align="center"><strong>Read papers, verify sources, and edit publication figures locally in DeepSeek Harness</strong></p>

<p align="center">
  <a href="https://www.deepseek.com/harness/"><img src="https://img.shields.io/badge/DeepSeek_Harness-%5E0.2.2--rc.3-0fa76e" alt="DeepSeek Harness ^0.2.2-rc.3"></a>
  <a href="https://github.com/jadense-ai/jadense-science/releases/latest"><img src="https://img.shields.io/github/v/release/jadense-ai/jadense-science?color=0fa76e" alt="GitHub Release"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0--only-475569" alt="AGPL-3.0-only"></a>
  <a href="#data-and-privacy"><img src="https://img.shields.io/badge/Local--First-No_Account_Required-0fa76e" alt="Local-First &amp; No Account Required"></a>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <strong>English</strong>
</p>

<p align="center">
  <a href="https://github.com/jadense-ai/jadense-science/releases/download/v1.0.4/jadense-science-1.0.4.tgz"><strong>⬇️ Download v1.0.4 Plugin (.tgz)</strong></a> ·
  <a href="https://jadense-ai.github.io/jadense-science/en/">🌐 Live Demo</a> ·
  <a href="#quick-start">⚡ 3-Minute Start</a> ·
  <a href="#editable-paper-figures">🎨 8 Editable Paper Figures</a> ·
  <a href="https://jadense-ai.github.io/jadense-science/en/guide.html">📖 User Guide</a> ·
  <a href="https://github.com/jadense-ai/jadense-science/issues">💬 Feedback</a>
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
| **Revising paper figures** | You need to change a label, move an arrow, or replace measured data | Open the layered SVG from the reply to edit labels and vector shapes, or ask the AI to rerun the workspace script and update the same source file |
| **Switching to coding** | Always-on research prompts clutter everyday software engineering conversations | Default **Auto** mode activates only in folders with papers, keeping ordinary coding workspaces completely clean |

- **Separate Global & Project Libraries (6-Level Folders & AI Management)**: Keep core references in your Global Library across projects and project-specific PDFs inside each workspace. Import mixed PDF, BibTeX, RIS, CSL-JSON, and CSV/TSV files, organize into 6-level folder trees, sync losslessly between libraries, or manage collections in chat with `/jds-library` (`@文献管理`). Read in **Original PDF** or single-column **Reading Mode** with synced 4-color highlights and Markdown notes. [Library guide →](https://jadense-ai.github.io/jadense-science/en/guide.html#library) · [Reader & notes guide →](https://jadense-ai.github.io/jadense-science/en/guide.html#reader)
- **13-Skill Manuscript Workflow & Zero-Python Offline Word Export**: Type `/jds-` in chat for close reading (`/jds-xray`, `/jds-card`, `/jds-exemplar`), ideation and proposals (`/jds-ideate`, `/jds-proposal`), drafting and polishing (`/jds-write`, `/jds-polish`), deterministic auditing (`/jds-refs`, `/jds-audit`, `/jds-check`), simulated peer review, and rebuttals (`/jds-review`, `/jds-rebuttal`). Use `/jds-docx` to compile Markdown + BibTeX offline into `.docx` with editable native OMML equations, three-line tables, four citation styles, and university cover templates. [Manuscript guide →](https://jadense-ai.github.io/jadense-science/en/guide.html#manuscript)
- **Editable scientific figures.** With `/jds-figure`, the AI selects a guide for the figure type, plans the final size, typography and panel labels, then draws a layered SVG in the workspace using Python, R, JavaScript or SVG directly. Click **Open figure** in the reply to edit text and vector layers. Reopen the asset from the Figure Library or export PNG, SVG and PDF locally. [Scientific figures guide →](https://jadense-ai.github.io/jadense-science/en/guide.html#figures)
- **25-Source Literature Search (Including CNKI & WoS) & Open Skills**: Use `/jds-search` to query 19 open keyless databases and 4 personal-key sources locally, plus CNKI and Web of Science through your local browser with campus access. Install open-source skills from GitHub in **Research Workshop** without signing in. [25-source search guide →](https://jadense-ai.github.io/jadense-science/en/guide.html#search) · [Research workshop guide →](https://jadense-ai.github.io/jadense-science/en/guide.html#workshop)
- **Optional Cloud Sync & Project Download**: Connect a [Jadense China](https://jadense.cn) account whenever you want to use account chat/image models, personal cloud files, saved papers, or download existing cloud research projects to your computer with resumable file transfers. Leaving it disconnected has zero impact on local features. [Project migration guide →](https://jadense-ai.github.io/jadense-science/en/guide.html#migration) · [Full feature overview →](https://jadense-ai.github.io/jadense-science/en/features.html)

Use `/jds-slides` in chat with your audience, time limit, and main findings. The skill helps you structure the talk, choose evidence and figures for each slide, and check readability against your university or event template. DSH can use its built-in `office-pptx` skill to work with PowerPoint files. The local tools enabled in your session determine whether you can read a template, create an editable PPTX, preview slides, or export a PDF. [Presentation guide →](https://jadense-ai.github.io/jadense-science/en/guide.html#slides)

---

<a id="quick-start"></a>

## ⚡ 3-Minute Quick Start

### Before You Begin

1. **Software**: Install [DeepSeek Harness](https://www.deepseek.com/harness/) (compatible with `^0.2.2-rc.3`, verified on `0.2.2-rc.5` Desktop and local Web Host).
2. **No Python, no account needed**: PDF parsing, reflowed reading, notes, and vector figure editing all ship offline inside the plugin.
3. **Chat model**: Paper Q&A and script plotting use whichever chat model you already set up in DSH; optional AI bitmap generation supports your own API keys (BYOK) or a Jadense account.

### Step 1: Install the plugin (Desktop)

Version 1.0.4 uses the npm package name `@jadense/science`. If you installed `@jadense/dsh-science`, follow the [upgrade steps](https://jadense-ai.github.io/jadense-science/en/install.html#upgrade) to remove it before installing the new release.

To install from npm on Windows Desktop, enter `@jadense/science@1.0.4` under **Plugins → Add plugin**, install it, then select **Enable now**. For a terminal installation, quit the host, run `dsh plugin --profile desktop add @jadense/science@1.0.4`, then reopen it.

You can also download the archive. Keep its original filename and follow the steps below with the archive intact. [Download jadense-science-1.0.4.tgz](https://github.com/jadense-ai/jadense-science/releases/download/v1.0.4/jadense-science-1.0.4.tgz)

**Windows Desktop**

In the DSH sidebar, open **Plugins → Add plugin**. In File Explorer, right-click the downloaded package and select **Copy as path**. Paste it into **Package name or address** and remove the surrounding quotation marks, or paste the package download link above. Click **Install**, then **Enable now**.

**Terminal installation (Windows / macOS)**

For a terminal installation, open DeepSeek Harness Desktop once and let the main window load. Quit the app from the system tray on Windows or with `⌘Q` on macOS. Run the command for your system in your Downloads folder and wait for the terminal prompt before reopening DSH.

**Windows PowerShell**

```powershell
dsh plugin --profile desktop add (Resolve-Path .\jadense-science-1.0.4.tgz).Path
```

**macOS Terminal**

```sh
dsh plugin --profile desktop add "$PWD/jadense-science-1.0.4.tgz"
```

<details>
<summary><strong>Local Web Host · <code>dsh</code> not found in PowerShell · Upgrading from an earlier release · Checksum verification</strong></summary>

- **Install on a local Web Host (Windows / macOS / Linux)**: Download the same `.tgz`, stop your running Web Host, replace `--profile desktop` with `--profile web` in the command above, wait for the command to finish, and restart Web Host. If you run DSH via `npx`, replace the leading `dsh` with `npx @deepseek-ai/dsh@0.2.2-rc.5`.
- **`dsh` not found in Windows PowerShell?**: Use the bundled CLI at `resources\runtime\cli\bin\dsh.cmd` inside your DSH Desktop install folder: `& "C:\path\to\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add ...` with the same arguments.
- **Upgrade from `@jadense/dsh-science`**. Quit the host and run `dsh plugin --profile desktop remove @jadense/dsh-science` (use `--profile web` for Web Host). Install and enable the new release in the same profile. Keep your existing `DSH_HOME`, personal library and workspace directories.
- **Upgrade from early preview `jadense-in-dsh`**: If you previously installed `jadense-in-dsh`, run `dsh plugin --profile desktop remove jadense-in-dsh` first (`web` for Web Host), then add the new `.tgz`. All existing libraries, highlights, figures, and chats are preserved intact.
- **Verify SHA-256 checksum**: Save [SHA256SUMS](https://github.com/jadense-ai/jadense-science/releases/download/v1.0.4/SHA256SUMS) in the same folder. Run `(Get-FileHash -Algorithm SHA256 .\jadense-science-1.0.4.tgz).Hash` in PowerShell, `shasum -a 256 -c SHA256SUMS` on macOS, or `sha256sum -c SHA256SUMS` on Linux. You can also copy commands by OS in the **[Online Install Guide](https://jadense-ai.github.io/jadense-science/en/install.html)**.

</details>

### Step 2: Read Your First Paper & Check Citations

1. In DSH, click **Library (`文献库`)** in the left sidebar, and choose either your global personal library or the current project library.
2. Drag in a digital PDF with selectable text and open the **Academic Reader (`打开学术阅读器`)** to try both **Original (`原文`)** and single-column **Reading Mode (`阅读模式`)**.
3. Highlight a key sentence or jot down a Markdown note; click **`@Cite` (`@引用本篇`)** at the top of the reader to ask a question, then hover or click any blue page citation in the answer to jump straight back to that paragraph in the PDF.

### Step 3: Create Your First Editable Figure

- **Create a blank artboard**: In the Figure Library (`绘图库`), choose **New Artboard** to create a blank double-column figure. Examples in the empty library let you try layer editing and local export.
- **Plot your experimental data.** Put `measurements.csv` in the workspace and send “`/jds-figure` Plot the mean with an uncertainty band at 183 mm double-column width, set axis labels to 7 pt and save `figures/mean.svg`.” Click **Open figure** in the final reply to inspect the layers. Ask for new axis limits or label sizes in the same chat. After making manual edits, use **Reference current figure** in the editor or **Continue editing** in the library to give the AI the current version.

---

<a id="editable-paper-figures"></a>

## Interface Tour & Eight Editable Paper Figures

<p align="center">
  <img src="./docs/readme/workbench-showcase-en.png" alt="Jadense Science in DeepSeek Harness: verifying paper citations, editing layered figures, organizing project papers, and installing open skills" width="100%">
</p>

The Figure Library includes **eight original bilingual figure templates** pre-sized to standard `183 mm` double-column journal width (`8 pt` panel letters, `5–7 pt` labels), with every line, curve, and text label kept on editable vector layers. Click any of the four live SVGs below to inspect full detail, or browse all eight in the **[Online Vector Gallery](https://jadense-ai.github.io/jadense-science/en/features.html#vector-gallery)**:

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
| **Bring Your Own Key (BYOK)** | Chat uses your DSH model; for AI bitmap images, add OpenAI Images, Seedream, or Gemini keys under **Settings → Image Models** (pick the default under **Settings → Tool Management → Scientific Figures**) | API keys are stored encrypted in your OS credential store (never exposed in plaintext to the UI or model). Requests go straight to your chosen provider, with **no automatic retries on failed paid image calls** to avoid duplicate charges. |
| **Optional Jadense Account** | Sign in under **Settings → Connect Jadense** (currently serving [Jadense China](https://jadense.cn)) | Access permitted account chat/image models, personal cloud drive, saved papers, subscriber skill mirrors, and resumable cloud-to-local project downloads. Disconnecting has zero effect on local features. |

**Where your local files are stored (plain, portable files you can back up anytime):**

| Content | Default Folder |
| --- | --- |
| Personal paper library | `$DSH_HOME/jadense/library/` (customizable in **Settings → General**) |
| Project papers, folders & notes | `<workspace>/papers/` stores original PDFs; `.jadense/papers/<id>/` and `.jadense/collections.json` store metadata, extracted text, highlights, Markdown notes, and 6-level folder trees |
| Manuscript ledgers & personal exemplars | `<workspace>/.jadense/paper-harness/` stores terminology, claim, and revision ledgers plus reading cards; `$DSH_HOME/jadense/paper-harness/exemplars/` stores personal writing exemplars |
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

- `npm pack` produces `jadense-science-1.0.4.tgz` in the root folder, ready for `dsh plugin add`.
- Once the new npm package and GitHub Release assets are available, update the [site release metadata](./tools/site-content/shared.mjs) and run `npm run docs:build` to refresh the install links.
- Run `npm run docs:build` to rebuild the bilingual GitHub Pages site (`/docs`), or `node tools/build-readme-assets.mjs` to regenerate the README illustrations.
- On Windows with DSH Desktop and Microsoft Edge installed, set `DSH_DESKTOP_EXE` and run `node test/smoke.mjs --package ./jadense-science-1.0.4.tgz --browser --transfers` for isolated end-to-end verification, or `node tools/export-journal-samples.mjs ./journal-samples` to export all eight sample suites.

<details>
<summary><strong>Architecture &amp; 10 controlled Agent tools for plugin developers (click to expand)</strong></summary>

1. **On-demand research instructions.** Research Mode checks the session override, workspace `.jadense/papers`, the `jadense-research` preset and the default mode, in that order. The native `/jds-figure` skill loads its overview and figure-specific guidance in drawing sessions. Ordinary coding sessions use the host prompt. Dynamic blocks with titles or paths set `interpolate: false`.
2. **Open Five-Layer Local Paper Format**: Each imported paper writes five plain text/JSON files under `.jadense/papers/<paperId>/`—`meta.json` (canonical metadata & dedup key), `outline.json` (section tree, normalized paragraph coordinates `blocks`, and 3-line table matrices), `fulltext.md` (page-anchored text), `annotations.jsonl` (4-color highlights), and `notes.md`—without creating hidden folders in non-paper projects.
3. **Editable assets from delivered SVGs.** At the end of a drawing turn, the plugin associates workspace SVGs in the reply with figures under `plotfig/figures/<figureId>/`. Repeated links open the same asset. A PNG, JPEG or WebP preview can identify a sibling SVG with the same stem. Redrawing the same source path updates the figure. If both the editor and source have changed, the new drawing is saved separately to preserve manual edits.

| Tool Name | Purpose | Safety & Permission Boundary |
| --- | --- | --- |
| `jadense_paper_library` | Search dual libraries, organize 6-level folders, import mixed formats, attach PDFs, sync across libraries, and export references | Restricted to authorized workspaces or personal library (configurable auto-open or `/jds-library`); cannot delete papers or access arbitrary host paths |
| `jadense_paper_read` | Read papers by overview, page range, section, search query, or annotations | Capped at 8 pages per call; returns `jadense-cite://` paragraph links and `missingTextPages` notices |
| `queryScholar` | Search 25 scholarly sources (including CNKI &amp; Web of Science local-browser query planning and checks) with one-click import | Connects directly from your machine via open APIs, encrypted personal keys, or your local browser |
| `jadense_paper_manuscript` | Maintain terminology, claim, and revision ledgers, exemplar libraries, and zero-Python offline Word (`.docx`) export with native OMML equations | Confined to the authorized workspace; never writes to or overwrites originals under `papers/` |
| `jadense_paper_audit` | Run deterministic 12-axis consistency &amp; statistics sweeps, DOI/reference checks, and double-blind or rebuttal pre-submission audits | Pure local Node auditing; online verification can be disabled and unpublished prose is never sent verbatim |
| `jadense_plotfig_generate` | Generate bitmap elements in the workspace through an account image model or BYOK provider | Returns a local asset path for the drawing script. The user decides whether to retry a failed paid request |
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
  <a href="https://www.star-history.com/#jadense-ai/jadense-science&Date">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=jadense-ai/jadense-science&amp;type=Date&amp;theme=dark">
      <img alt="Jadense Science Star History Chart" src="https://api.star-history.com/svg?repos=jadense-ai/jadense-science&amp;type=Date" width="100%">
    </picture>
  </a>
</p>

## License & Feedback

- **License & brand policy**: Original client source code is licensed under **[AGPL-3.0-only](./LICENSE)**, while bundled third-party components retain their own licenses (see **[Third-Party Notices](./THIRD_PARTY_NOTICES.md)**). The `Jadense`, `Jadense Science`, and `攻玉科研` names and the three-whale logo are governed by **[BRAND.md](./BRAND.md)**; UI guidelines are documented in **[DESIGN.md](./DESIGN.md)**.
- **Bug reports & suggestions**: Open an issue on **[GitHub Issues](https://github.com/jadense-ai/jadense-science/issues)** with your OS, DSH version, plugin version, profile (`desktop` or `web`), and steps to reproduce (please remove personal API keys and unpublished manuscript data before posting).
