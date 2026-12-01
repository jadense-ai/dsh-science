# Jadense Science

[简体中文](./README.md) · **English**

Read papers in DeepSeek Harness (DSH), follow AI citations back to the original passage, and turn workspace data into editable figures. PDF import, annotations, notes and figure export work locally without a Jadense account.

[Download the v1.0.0 plugin](https://github.com/jadense-ai/dsh-science/releases/download/v1.0.0/jadense-dsh-science-1.0.0.tgz) · [Illustrated guide](https://jadense-ai.github.io/dsh-science/en/) · [Release notes](https://github.com/jadense-ai/dsh-science/releases/tag/v1.0.0) · [SHA256SUMS](https://github.com/jadense-ai/dsh-science/releases/download/v1.0.0/SHA256SUMS) · [Report an issue](https://github.com/jadense-ai/dsh-science/issues)

**Install on desktop.** Download the `.tgz` above and keep it under its original name, still packed. Open DeepSeek Harness Desktop once and let the main window load to initialize the desktop profile. Quit the app completely (on Windows, use the system tray). Open a terminal in the download directory, run the command for your system, then reopen the app. Web Host and early test package users can jump to [Installation and upgrades](#installation-and-upgrades). [Get DeepSeek Harness](https://www.deepseek.com/harness/)

Windows PowerShell

```powershell
dsh plugin --profile desktop add (Resolve-Path .\jadense-dsh-science-1.0.0.tgz).Path
```

macOS terminal

```sh
dsh plugin --profile desktop add "$PWD/jadense-dsh-science-1.0.0.tgz"
```

![Editable scientific figures in the DSH figure gallery](./docs/screenshots/figure-gallery.png)

## Installation and upgrades

The plugin has been tested with DSH `0.2.2-rc.5` and declares the DSH version range `^0.2.2-rc.3`. If `dsh` is missing from your Windows PATH, run `dsh.cmd` from `resources/runtime/cli/bin` inside the desktop installation directory with the same arguments.

**Install on a local Web Host.** Download the same `.tgz` and stop the running host. From the download directory, run the command for your system, then restart the Web Host. If you normally launch the host with `npx`, replace the leading `dsh` with `npx @deepseek-ai/dsh@0.2.2-rc.5`.

Windows PowerShell

```powershell
dsh plugin --profile web add (Resolve-Path .\jadense-dsh-science-1.0.0.tgz).Path
```

macOS or Linux terminal

```sh
dsh plugin --profile web add "$PWD/jadense-dsh-science-1.0.0.tgz"
```

**Verify the download.** Save `SHA256SUMS` alongside the archive. In Windows PowerShell, run `(Get-FileHash -Algorithm SHA256 .\jadense-dsh-science-1.0.0.tgz).Hash` and compare it with the entry for the archive. On macOS, use `shasum -a 256 -c SHA256SUMS`. On Linux, use `sha256sum -c SHA256SUMS`. [All v1.0.0 release assets](https://github.com/jadense-ai/dsh-science/releases/tag/v1.0.0)

**Upgrade from the early test package.** If this profile already has `jadense-in-dsh` installed, run `dsh plugin --profile desktop remove jadense-in-dsh` first (use `web` for a Web Host). Then install the downloaded archive using the command for your host above. Keep the same DSH data directory and workspace to reopen your existing library, figures and conversations.

## Read your first paper

1. Restart DSH, open Library (`文献库`) in the left sidebar, and choose the personal library or the current workspace library.
2. Drag in a PDF with selectable text. Select the entry and open the academic reader (`打开学术阅读器`). Switch between the original PDF (`原文`) and the reflowed reading view (`阅读模式`).
3. Highlight a sentence or add a Markdown note, then reopen the paper to see the annotation. With a chat model configured, you can also use Ask AI (`引用问 AI`) and follow a citation in the response back to the source passage.

## Inside the workbench

| Task | What you can do in DSH |
| --- | --- |
| Organize a library | Drop PDF, BibTeX, RIS and CSL-JSON files together. Merge duplicates, keep citation-only records, filter by folder, star or PDF availability, and export citations as BibTeX, CSL-JSON or Markdown. |
| Read and cite evidence | Read the original page alongside reflowed text and figures. Four-color highlights and notes follow the paper across views. Citation links preview the cited passage and take you there. The reader flags scanned pages that lack a text layer. |
| Switch research mode | Choose Auto, On or Off for each conversation. Auto adds research instructions in a workspace with a paper library or when you select the research preset. Ordinary coding workspaces retain the host's usual prompts. |
| Compose figures | Start an artboard in the figure library or enable Scientific Drawing in a conversation. Edit shapes, text, arrows and images as layers. Reopen figures across conversations and export PNG, layered SVG or PDF locally. |
| Search and install skills | Search arXiv, OpenAlex, Crossref, PubMed, Semantic Scholar and Google Scholar from the host machine and save results to your library. Each source sets its own access and quota rules. Browse the online skill catalog and install from GitHub for one workspace or all DSH conversations without a Jadense account. Subscribers can also download eligible skills from the CDN mirror. |
| Connect models and cloud services | Authorize Jadense in Settings to use the models available to your account, cloud files, saved papers and resumable project downloads. Account-based image generation spends Jadense credits. Alternatively, configure your own OpenAI Images, Seedream or Gemini endpoint and key. The selected provider's terms and charges apply. |

### Editable figure examples

The figure library includes eight examples with English and Chinese editions. Choose **Use this example** to edit the layers, labels and layout. Captions identify the methods, schematics and simulated data. [Browse the illustrated guide](https://jadense-ai.github.io/dsh-science/en/)

<details>
<summary>Explore the eight original examples and their published design references</summary>

| Figure type | Local example | Published reference |
| --- | --- | --- |
| Mechanism cross-section | A ceramic evaporator, pore sections and wetting fronts explain capillary supply. | *Nature Communications*, [passive cooling and atmospheric water, Fig. 5](https://www.nature.com/articles/s41467-026-74110-z/figures/5) |
| Comparative overview | Roof sections compare shading, ventilation and evaporation alongside hourly temperatures. | *Nature Reviews Clean Technology*, [passive cooling for the built environment, Fig. 1](https://www.nature.com/articles/s44359-026-00177-y/figures/1) |
| Experimental procedure | Follow a probe and scan grid through raw height, correction and residual maps. | *Nature Photonics*, [compressive microscopy, Fig. 1](https://www.nature.com/articles/s41566-026-01974-4/figures/1) |
| Quantitative results | Paired soil-column observations, depth profiles, time series and confidence intervals. | *Nature Climate Change*, [canopy-mediated climate feedbacks, Fig. 3](https://www.nature.com/articles/s41558-026-02692-z/figures/3) |
| Closed-loop optimization | Connect observed beam spots and model predictions to the next measurement candidate. | *Nature Synthesis*, [a self-driving laboratory for reaction optimization, Fig. 2](https://www.nature.com/articles/s44160-026-01053-0/figures/2) |
| Workflow | Trace diffraction rings through calibration, profile fitting and residual checks. | *Nature Communications*, [crystal structure determination, Fig. 1](https://www.nature.com/articles/s41467-026-70035-9/figures/1) |
| Architecture | Relate encoder stages and skip connections to masked terrain and a reconstructed transect. | *Nature Communications*, [Cross-Unet, Fig. 9](https://www.nature.com/articles/s41467-026-73817-3/figures/9) |
| Review diagram | Nine sectors illustrate sensible, latent and thermochemical heat storage. | *Nature Reviews Clean Technology*, [electrified thermal energy storage, Supplementary Fig. 1, p. 22](https://static-content.springer.com/esm/art%3A10.1038%2Fs44359-025-00131-4/MediaObjects/44359_2025_131_MOESM1_ESM.pdf#page=22) |

</details>

To plot your own data, add `measurements.csv` to the workspace, enable Scientific Drawing, and ask “Plot the mean with an uncertainty band in panel B.” The model can run a plotting script in the workspace and insert the generated SVG or PNG into the artboard. A later request can change the axis scale, rerun the script and update the same layer.

## Where your files live

| Content | Default location |
| --- | --- |
| Personal paper library | `$DSH_HOME/jadense/library/`, configurable in Settings → General |
| Workspace papers and notes | `papers/` stores originals. `.jadense/papers/` stores metadata, extracted text, annotations and notes. `.jadense/INDEX.md` lists the entries. |
| Figures shared across conversations | `$DSH_HOME/jadense/plotfig/` |
| Installed skills | `.dsh/skills/` in a workspace, or `$DSH_HOME/skills/` globally |

PDF parsing, preview fonts and artboard rendering ship with the plugin. Searches, metadata enrichment and skill downloads contact the relevant services. Chat and image generation use the selected model provider. Jadense account features currently use the China site. [Jadense](https://jadense.cn)

## Build from source

The source build for this version was verified with Node.js 24.10.0 and npm 11.6.1. Run the commands below from the repository root. `npm test` builds the client, PDF parser and preview worker before running the unit tests. `npm pack` produces `jadense-dsh-science-1.0.0.tgz`, ready for installation through DSH.

```sh
npm ci
npm test
npm pack
```

For the Windows host smoke test, install DSH Desktop and Microsoft Edge, set `DSH_DESKTOP_EXE` to the full path of the host executable and run `node test/smoke.mjs --package ./jadense-dsh-science-1.0.0.tgz --browser --transfers`. It uses a temporary DSH data directory and test account fixtures. To export the figure collection with SVG, PDF, PNG, captions and supporting data, run `node tools/export-journal-samples.mjs ./journal-samples`.

To maintain the release site, edit the bilingual content and templates in `tools/site-content/` and the browser scripts and styles in `docs/assets/`. Run `npm run docs:build` to regenerate the four pages in each language and their Plotfig SVGs offline. Commit the generated files alongside the source. GitHub Pages serves `/docs` from `main`.

## License and feedback

Original source code is licensed under AGPL-3.0-only. Bundled third-party components retain their own licenses. The names and three-whale logo are covered by the project's brand policy. [License](./LICENSE) · [Third-party notices](./THIRD_PARTY_NOTICES.md) · [Brand policy](./BRAND.md)

When reporting an issue, include the DSH version, plugin version, profile and steps to reproduce it. [GitHub Issues](https://github.com/jadense-ai/dsh-science/issues)
