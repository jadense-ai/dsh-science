# Third-Party Notices

`@jadense/science` (**Jadense Science / 攻玉科研**) original source code is licensed under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**; see [LICENSE](./LICENSE). Brand names and logos are governed separately by [BRAND.md](./BRAND.md).

Official build artifacts (`dist/`) include the following open-source components and their license notices.

| Component | License | Bundled Target | License File |
| --- | --- | --- | --- |
| `vendor/scholar` (Jadense scholarly search core) | MIT | `dist/scholar.js` | `vendor/scholar/LICENSE` |
| `pdfjs-dist` (`4.10.38`, Mozilla Foundation) | Apache-2.0 | `dist/client.js`, `dist/pdf-node.js` | `dist/LICENSE-pdfjs-dist.txt` |
| `fflate` (Arjun Barrett) | MIT | `dist/zip.js`, `dist/client.js` | `dist/LICENSE-fflate.txt` |
| `svgpath` (Vitaly Puzrin) | MIT | SVG path and transform normalization | `dist/LICENSE-svgpath.txt` |
| `marked` (MarkedJS) | MIT | Markdown figure links in `dist/client.js` and `dist/plotfig-delivery.js` | `dist/LICENSE-marked.txt` |
| `@xmldom/xmldom` | MIT | `dist/scholar.js`, `dist/xmldom.js` | `dist/LICENSE-xmldom.txt` |
| [resvg-js 2.6.2](https://github.com/thx/resvg-js/tree/9ca058462ac529120c8cc84ddcd6fef644cc5406) (unmodified WASM) | MPL-2.0 | Offline SVG renderer | `dist/LICENSE-resvg.txt` |
| `@jsquash/webp` and libwebp | Apache-2.0 and BSD-3-Clause | WebP decoder | `dist/LICENSE-jsquash-webp.txt`, `dist/LICENSE-libwebp.txt` |
| Noto Sans Hans (Adobe and Google) | SIL OFL-1.1 | Offline preview fonts | `dist/LICENSE-noto.txt` |

Host peer interfaces (`react` and `@deepseek-ai/*`) are external runtime modules provided by the user's DeepSeek Harness installation and are not bundled into this package.
