// 安装向导、工作台交互热点、指令阶段筛选、复制与目录高亮。无脚本时所有静态内容仍完整可读。
(() => {
  const wizard = document.querySelector('[data-install-wizard]');
  if (wizard) {
    const platform = navigator.userAgentData?.platform || navigator.platform || '';
    let method = 'npm';
    let system = /mac/i.test(platform) ? 'macos' : /linux/i.test(platform) ? 'linux' : 'windows';
    let profile = system === 'linux' ? 'web' : 'desktop';
    const filters = wizard.querySelector('[data-filters]');
    const choices = [...filters.querySelectorAll('button')];
    const groups = [...wizard.querySelectorAll('[data-method-group]')];
    const variants = [...wizard.querySelectorAll('[data-variant]')];
    const languageLink = document.querySelector('[data-language]');

    function currentHash() {
      return (method === 'archive' ? 'archive-' : '') + profile + '-' + system;
    }

    function updateSelection() {
      for (const button of choices) {
        const activeValue = button.dataset.choice === 'method' ? method
          : button.dataset.choice === 'profile' ? profile : system;
        button.setAttribute('aria-pressed', String(button.value === activeValue));
      }
      for (const group of groups) {
        group.hidden = group.dataset.methodGroup !== method;
      }
      for (const panel of variants) {
        panel.hidden = panel.dataset.method !== method || panel.dataset.system !== system || panel.dataset.profile !== profile;
      }
      if (languageLink) languageLink.hash = location.hash === '#upgrade' ? location.hash : currentHash();
    }

    function readInstallAnchor() {
      const rawHash = location.hash.slice(1);
      if (rawHash === 'npm' || rawHash === 'archive') {
        method = rawHash;
      } else {
        const target = variants.find(panel => panel.id && panel.id === rawHash);
        if (target) {
          method = target.dataset.method || 'npm';
          profile = target.dataset.profile;
          system = target.dataset.system;
        }
      }
      updateSelection();
    }

    wizard.classList.add('is-ready');
    filters.hidden = false;
    for (const button of choices) {
      button.addEventListener('click', () => {
        if (button.dataset.choice === 'method') method = button.value;
        else if (button.dataset.choice === 'profile') profile = button.value;
        else system = button.value;
        const rawHash = location.hash.slice(1);
        if (rawHash === 'npm' || rawHash === 'archive' || variants.some(panel => panel.id && panel.id === rawHash)) {
          history.replaceState(null, '', '#' + currentHash());
        }
        updateSelection();
      });
    }
    for (const useWebLink of wizard.querySelectorAll('[data-use-web]')) {
      useWebLink.addEventListener('click', event => {
        event.preventDefault();
        method = useWebLink.dataset.useWeb || method;
        profile = 'web';
        system = 'linux';
        history.replaceState(null, '', '#' + currentHash());
        updateSelection();
        choices.find(button => button.value === 'web').focus();
      });
    }
    readInstallAnchor();
    window.addEventListener('hashchange', readInstallAnchor);
  }

  async function copyString(text, labelEl, doneText, fallbackText, fallbackNode) {
    try {
      await navigator.clipboard.writeText(text);
      labelEl.textContent = doneText;
    } catch {
      if (fallbackNode) {
        const range = document.createRange();
        range.selectNodeContents(fallbackNode);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
      labelEl.textContent = fallbackText;
    }
  }

  for (const button of document.querySelectorAll('[data-copy-command]')) {
    const label = button.querySelector('span');
    const originalLabel = label.textContent;
    let timer;
    button.hidden = false;
    button.addEventListener('click', async () => {
      const code = button.closest('.manual-command').querySelector('code');
      await copyString(code.textContent, label, button.dataset.done, button.dataset.fallback, code);
      clearTimeout(timer);
      timer = setTimeout(() => { label.textContent = originalLabel; }, 3000);
    });
  }

  for (const button of document.querySelectorAll('[data-copy-text]')) {
    const label = button.querySelector('span');
    const originalLabel = label.textContent;
    let timer;
    button.hidden = false;
    button.addEventListener('click', async () => {
      await copyString(button.dataset.copyText, label, button.dataset.done, button.dataset.fallback, null);
      clearTimeout(timer);
      timer = setTimeout(() => { label.textContent = originalLabel; }, 2600);
    });
  }

  const workbenchMap = document.querySelector('[data-workbench-map]');
  if (workbenchMap) {
    const triggers = [...workbenchMap.querySelectorAll('[data-spot-trigger]')];
    const panels = [...workbenchMap.querySelectorAll('[data-spot-panel]')];
    function selectSpot(id) {
      for (const btn of triggers) {
        const active = btn.dataset.spotTrigger === id;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
      for (const panel of panels) {
        panel.classList.toggle('is-active', panel.dataset.spotPanel === id);
      }
    }
    for (const btn of triggers) {
      btn.addEventListener('click', () => selectSpot(btn.dataset.spotTrigger));
    }
    for (const panel of panels) {
      panel.addEventListener('mouseenter', () => selectSpot(panel.dataset.spotPanel));
      panel.addEventListener('focusin', () => selectSpot(panel.dataset.spotPanel));
    }
  }

  const cmdDir = document.querySelector('[data-command-directory]');
  if (cmdDir) {
    const filterBar = cmdDir.querySelector('[data-stage-filters]');
    const buttons = [...cmdDir.querySelectorAll('[data-stage-choice]')];
    const stageGroups = [...cmdDir.querySelectorAll('[data-stage-group]')];
    if (filterBar) filterBar.hidden = false;
    for (const btn of buttons) {
      btn.addEventListener('click', () => {
        const chosen = btn.dataset.stageChoice;
        for (const other of buttons) {
          other.setAttribute('aria-pressed', String(other === btn));
        }
        for (const group of stageGroups) {
          group.hidden = chosen !== 'all' && group.dataset.stageGroup !== chosen;
        }
      });
    }
  }

  const chapters = [...document.querySelectorAll('.manual-chapter')];
  if (!chapters.length) return;
  const links = [...document.querySelectorAll('[data-chapter-nav] a')];
  const mobileToc = document.querySelector('.manual-mobile-toc');
  if (mobileToc) {
    for (const link of mobileToc.querySelectorAll('a')) {
      link.addEventListener('click', () => { mobileToc.open = false; });
    }
  }
  let scheduled = false;
  function updateToc() {
    scheduled = false;
    const sticky = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 70;
    const threshold = sticky + (mobileToc?.offsetHeight || 0) + 36;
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
  window.addEventListener('scroll', scheduleToc, { passive: true });
  window.addEventListener('resize', scheduleToc);
  window.addEventListener('load', scheduleToc);
  mobileToc?.addEventListener('toggle', scheduleToc);
  updateToc();
})();
