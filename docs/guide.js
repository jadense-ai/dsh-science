// Enhance the static guide. Commands, image links and chapter navigation also work without scripting.
const english = document.documentElement.lang === 'en';
const copyLabel = english ? 'Copy' : '复制';
const copiedLabel = english ? 'Copied' : '已复制';
const manualLabel = english ? 'Select and copy' : '请选择并复制';

for (const box of document.querySelectorAll('.command')) {
  const text = box.querySelector('code').textContent;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'copy';
  button.textContent = copyLabel;
  button.setAttribute('aria-live', 'polite');
  box.querySelector('header').append(button);
  let timer;
  button.addEventListener('click', async () => {
    try {
      if (!navigator.clipboard) throw Error();
      await navigator.clipboard.writeText(text);
      button.textContent = copiedLabel;
    } catch {
      const range = document.createRange();
      range.selectNodeContents(box.querySelector('code'));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      try {
        button.textContent = document.execCommand('copy') ? copiedLabel : manualLabel;
      } catch {
        button.textContent = manualLabel;
      }
    }
    clearTimeout(timer);
    timer = setTimeout(() => { button.textContent = copyLabel; }, 2200);
  });
}

const viewer = document.querySelector('dialog');
if (viewer && typeof viewer.showModal === 'function') {
  const preview = viewer.querySelector('img');
  const caption = viewer.querySelector('p');
  for (const link of document.querySelectorAll('figure a')) {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      preview.src = link.href;
      preview.alt = link.querySelector('img').alt;
      caption.textContent = link.closest('figure').querySelector('figcaption').textContent;
      viewer.showModal();
    });
  }
  viewer.querySelector('button').addEventListener('click', () => viewer.close());
  viewer.addEventListener('click', event => {
    if (event.target !== viewer) return;
    const {left, top, right, bottom} = viewer.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) viewer.close();
  });
  viewer.addEventListener('close', () => { preview.removeAttribute('src'); });
}

const languageLink = document.querySelector('.language');
function syncLanguageLink() {
  languageLink.hash = location.hash;
}
window.addEventListener('hashchange', syncLanguageLink);
syncLanguageLink();

const sections = [...document.querySelectorAll('.chapter')];
const navigation = [...document.querySelectorAll('.menu a')];
function markChapter() {
  let active = sections[0];
  for (const section of sections) {
    if (section.getBoundingClientRect().top <= 125) active = section;
  }
  for (const link of navigation) {
    if (link.hash === '#' + active.id) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('scroll', markChapter, {passive: true});
markChapter();
