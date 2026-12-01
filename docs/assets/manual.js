// 安装向导仅筛选构建时已生成的命令。阅读位置与语言入口共享同一组章节 ID。
(() => {
  const wizard = document.querySelector('[data-install-wizard]');
  if (wizard) {
    const platform = navigator.userAgentData?.platform || navigator.platform || '';
    let system = /mac/i.test(platform) ? 'macos' : /linux/i.test(platform) ? 'linux' : 'windows';
    let profile = system === 'linux' ? 'web' : 'desktop';
    const filters = wizard.querySelector('[data-filters]');
    const choices = [...filters.querySelectorAll('button')];
    const variants = [...wizard.querySelectorAll('[data-variant]')];
    const languageLink = document.querySelector('[data-language]');

    function updateSelection() {
      for (const button of choices) {
        const activeValue = button.dataset.choice === 'profile' ? profile : system;
        button.setAttribute('aria-pressed', String(button.value === activeValue));
      }
      for (const panel of variants) {
        panel.hidden = panel.dataset.system !== system || panel.dataset.profile !== profile;
      }
      if (languageLink) languageLink.hash = profile + '-' + system;
    }

    function readInstallAnchor() {
      const target = variants.find(panel => panel.id && '#' + panel.id === location.hash);
      if (target) {
        profile = target.dataset.profile;
        system = target.dataset.system;
      }
      updateSelection();
    }

    filters.hidden = false;
    for (const button of choices) {
      button.addEventListener('click', () => {
        if (button.dataset.choice === 'profile') profile = button.value;
        else system = button.value;
        // An explicit command anchor should still identify the selected combination on reload.
        if (variants.some(panel => panel.id && '#' + panel.id === location.hash)) {
          history.replaceState(null, '', '#' + profile + '-' + system);
        }
        updateSelection();
      });
    }
    wizard.querySelector('[data-use-web]').addEventListener('click', event => {
      event.preventDefault();
      profile = 'web';
      system = 'linux';
      history.replaceState(null, '', '#web-linux');
      updateSelection();
      choices.find(button => button.value === 'web').focus();
    });
    readInstallAnchor();
    window.addEventListener('hashchange', readInstallAnchor);
  }

  for (const button of document.querySelectorAll('[data-copy-command]')) {
    const label = button.querySelector('span');
    const originalLabel = label.textContent;
    let timer;
    button.hidden = false;
    button.addEventListener('click', async () => {
      const code = button.closest('.manual-command').querySelector('code');
      try {
        await navigator.clipboard.writeText(code.textContent);
        label.textContent = button.dataset.done;
      } catch {
        const range = document.createRange();
        range.selectNodeContents(code);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        label.textContent = button.dataset.fallback;
      }
      clearTimeout(timer);
      timer = setTimeout(() => { label.textContent = originalLabel; }, 3000);
    });
  }

  const chapters = [...document.querySelectorAll('.manual-chapter')];
  if (!chapters.length) return;
  const links = [...document.querySelectorAll('[data-chapter-nav] a')];
  const mobileToc = document.querySelector('.manual-mobile-toc');
  for (const link of mobileToc.querySelectorAll('a')) {
    link.addEventListener('click', () => { mobileToc.open = false; });
  }
  let scheduled = false;
  function updateToc() {
    scheduled = false;
    const sticky = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 70;
    const threshold = sticky + (mobileToc.offsetHeight || 0) + 36;
    let current = chapters[0];
    for (const chapter of chapters) {
      if (chapter.getBoundingClientRect().top > threshold) break;
      current = chapter;
    }
    for (const link of links) {
      if (link.hash === '#' + current.id) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
    const language = document.querySelector('[data-language]');
    if (language && (current !== chapters[0] || location.hash || current.getBoundingClientRect().top <= threshold)) language.hash = current.id;
    else if (language) language.hash = '';
  }
  function scheduleToc() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(updateToc);
  }
  window.addEventListener('scroll', scheduleToc, {passive: true});
  window.addEventListener('resize', scheduleToc);
  window.addEventListener('load', scheduleToc);
  mobileToc.addEventListener('toggle', scheduleToc);
  updateToc();
})();
