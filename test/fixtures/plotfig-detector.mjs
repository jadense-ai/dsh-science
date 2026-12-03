import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const suffix = process.argv[2]
const fontSize = suffix === 'A' ? 18 : 22
const documentSvg = (text, fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" viewBox="0 0 240 120">
  <rect width="240" height="120" fill="white"/>
  <g id="detector"><rect x="10" y="12" width="120" height="36" fill="${fill}"/>
  <text id="detector-label" x="18" y="85" font-size="${fontSize}" font-family="Arial" fill="#25282a">${text}</text></g>
</svg>`
await writeFile('Detector.svg', documentSvg('Detector ' + suffix, '#24857b'))
if (suffix === 'A') await writeFile('Reference.svg', documentSvg('Reference panel', '#596881'))
console.log('FIGURE_PATH=' + resolve('Detector.svg').replaceAll('\\', '/'))
