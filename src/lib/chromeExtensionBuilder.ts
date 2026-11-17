export interface ExtensionArchiveFile {
  name: string;
  content: string | Uint8Array;
}

export function buildChromeExtensionFiles(
  serverUrl: string,
  icons: { icon16: Uint8Array; icon48: Uint8Array; icon128: Uint8Array }
): ExtensionArchiveFile[] {
  const isHttpsServer = /^https:\/\//i.test(serverUrl);
  const manifest = {
    manifest_version: 3,
    name: 'FB Group Share',
    short_name: 'FB Group Share',
    version: '2.3.0',
    description:
      'Schedule and automate Facebook Group posts with spintax, multi-photo uploads, and safe anti-spam pacing in Chrome.',
    author: 'FB Group Share',
    minimum_chrome_version: '116',
    ...(isHttpsServer ? { homepage_url: `${serverUrl}/privacy-policy` } : {}),
    icons: {
      '16': 'icons/icon16.png',
      '48': 'icons/icon48.png',
      '128': 'icons/icon128.png',
    },
    permissions: ['activeTab', 'alarms', 'notifications', 'scripting', 'storage', 'unlimitedStorage'],
    host_permissions: ['https://*.facebook.com/*'],
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self';",
    },
    background: {
      service_worker: 'background.js',
    },
    action: {
      default_popup: 'popup.html',
      default_title: 'FB Group Share',
      default_icon: {
        '16': 'icons/icon16.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      },
    },
    options_page: 'dashboard.html',
    content_scripts: [
      {
        matches: ['https://*.facebook.com/*'],
        js: ['content.js'],
        run_at: 'document_idle',
      },
    ],
  };

  const contentJs = `(() => {
  if (window.__fbGroupShareContentLoaded) return;
  window.__fbGroupShareContentLoaded = true;

  let activePostRunId = 0;
  let abortedUpToRunId = 0;

  function abortCurrentRun() {
    if (activePostRunId > abortedUpToRunId) {
      abortedUpToRunId = activePostRunId;
    }
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function cancellableSleep(ms, isAborted) {
    const end = Date.now() + Math.max(0, ms);
    while (Date.now() < end) {
      if (isAborted && isAborted()) return false;
      await sleep(Math.min(150, Math.max(0, end - Date.now())));
    }
    return !(isAborted && isAborted());
  }

  function humanJitter(minMs, maxMs, isAborted) {
    const duration = Math.floor(minMs + Math.random() * Math.max(0, maxMs - minMs));
    return cancellableSleep(duration, isAborted);
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      style.opacity !== '0'
    );
  }

  /**
   * Waits using a MutationObserver + fallback interval until predicate returns truthy, timeout expires, or run is aborted.
   */
  function waitForCondition(predicateFn, timeoutMs = 12000, pollMs = 250, isAborted = null) {
    return new Promise((resolve) => {
      if (isAborted && isAborted()) {
        resolve(null);
        return;
      }
      const initial = predicateFn();
      if (initial) {
        resolve(initial);
        return;
      }

      let settled = false;
      const cleanup = () => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        clearInterval(poller);
        clearTimeout(timer);
      };

      const check = () => {
        if (isAborted && isAborted()) {
          cleanup();
          resolve(null);
          return;
        }
        const result = predicateFn();
        if (result) {
          cleanup();
          resolve(result);
        }
      };

      const observer = new MutationObserver(check);
      observer.observe(document.documentElement || document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-disabled', 'disabled', 'style', 'hidden'],
      });

      const poller = setInterval(check, Math.min(pollMs, 200));
      const timer = setTimeout(() => {
        cleanup();
        resolve(null);
      }, timeoutMs);
    });
  }

  function findComposerTrigger() {
    const phrases = [
      'write something',
      'create a public post',
      'start a discussion',
      'escribe algo',
      'crea una publicación',
      'crea una publicacion',
      'inicia una conversación',
      '¿qué estás pensando',
      'que estas pensando',
      'escreva algo',
      'criar publicação',
      'écrivez quelque chose',
      "what's on your mind",
    ];

    const candidates = Array.from(
      document.querySelectorAll(
        '[role="button"], button, a[role="button"], div[tabindex="0"], span[role="button"]'
      )
    );

    for (const el of candidates) {
      if (!isVisible(el)) continue;
      const label = (
        (el.getAttribute('aria-label') || '') +
        ' ' +
        (el.innerText || '')
      )
        .trim()
        .toLowerCase();
      if (!label) continue;
      if (phrases.some((phrase) => label.includes(phrase))) {
        return el;
      }
    }

    // Mobile m.facebook.com fallback composer trigger
    const mobileInput = document.querySelector(
      'form[action*="/composer/"] textarea, [data-sigil*="composer"] a, [data-sigil*="m-composer-input"]'
    );
    if (mobileInput && isVisible(mobileInput)) {
      return mobileInput;
    }

    return null;
  }

  function findComposerEditor() {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isVisible);
    const scopes = dialogs.length > 0 ? [dialogs[dialogs.length - 1], document] : [document];

    for (const scope of scopes) {
      const editables = Array.from(
        scope.querySelectorAll(
          '[role="textbox"][contenteditable="true"], div[contenteditable="true"][aria-label], div[contenteditable="true"]'
        )
      ).filter((el) => {
        if (!isVisible(el)) return false;
        const aria = (el.getAttribute('aria-label') || '').toLowerCase();
        // Never select a comment box below feed items when scanning outside a dialog
        if (scope === document && (aria.includes('comment') || aria.includes('comenta'))) {
          return false;
        }
        return true;
      });
      if (editables.length > 0) {
        return { editor: editables[editables.length - 1], scope, isDialog: scope !== document };
      }

      const textareas = Array.from(scope.querySelectorAll('textarea')).filter((el) => {
        if (!isVisible(el)) return false;
        const placeholder = (el.getAttribute('placeholder') || '').toLowerCase();
        if (scope === document && (placeholder.includes('comment') || placeholder.includes('comenta'))) {
          return false;
        }
        return true;
      });
      if (textareas.length > 0) {
        return { editor: textareas[textareas.length - 1], scope, isDialog: scope !== document };
      }
    }
    return null;
  }

  function detectBlockers() {
    const url = window.location.href;
    if (/\\/login|checkpoint|recover/i.test(url)) {
      return 'Facebook requires login or security checkpoint verification in this Chrome profile.';
    }
    if (document.querySelector('form[action*="login"], input[name="email"][type="text"]')) {
      return 'Not logged into Facebook in this Chrome browser.';
    }
    const buttons = Array.from(document.querySelectorAll('[role="button"], button'));
    const joinOnly = buttons.find((el) => {
      if (!isVisible(el)) return false;
      const txt = (el.innerText || el.getAttribute('aria-label') || '').trim();
      return /^(Join group|Unirte al grupo|Unirse al grupo|Entrar no grupo|Rejoindre le groupe)$/i.test(txt);
    });
    const composerExists = Boolean(findComposerTrigger() || findComposerEditor());
    if (joinOnly && !composerExists) {
      return 'You have not joined this Facebook Group yet (Join group button is visible).';
    }
    return null;
  }

  async function clearEditableEditor(editor) {
    editor.focus();
    const existingText = (editor.innerText || editor.textContent || '').trim();
    if (existingText.length === 0) {
      await sleep(50);
      return;
    }
    try {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(editor);
      selection.removeAllRanges();
      selection.addRange(range);
    } catch {
      // Ignore selection range error
    }
    document.execCommand('selectAll', false);
    document.execCommand('delete', false);
    await sleep(80);
  }

  function inspectEditorLines(editor) {
    const raw = (editor.innerText || editor.textContent || '').replace(/\\r\\n?/g, '\\n');
    const lines = raw.split('\\n');
    const blockNodes = editor.querySelectorAll('p, div, br').length;
    return {
      trimmedLen: raw.trim().length,
      lineCount: lines.length,
      blockNodes,
    };
  }

  async function insertMessageText(editor, text, isAborted) {
    const normalized = String(text || '').replace(/\\r\\n?/g, '\\n');
    editor.focus();
    await humanJitter(250, 550, isAborted);
    if (isAborted && isAborted()) return;

    if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
      const proto = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value');
      if (proto && proto.set) {
        proto.set.call(editor, normalized);
      } else {
        editor.value = normalized;
      }
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      editor.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    const expectedLines = normalized.split('\\n');
    const hasNewlines = expectedLines.length > 1;

    // Strategy 1: Dispatch ClipboardEvent paste (Lexical's clipboard parser turns paragraphs/newlines into real Lexical nodes)
    await clearEditableEditor(editor);
    if (isAborted && isAborted()) return;

    let pasteSucceeded = false;
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', normalized);
      const htmlParagraphs = expectedLines
        .map((line) => {
          const safe = line
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
          return '<p>' + (safe || '<br>') + '</p>';
        })
        .join('');
      dt.setData('text/html', htmlParagraphs);

      const pasteEvt = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      });
      editor.dispatchEvent(pasteEvt);
      await sleep(240);

      const stats = inspectEditorLines(editor);
      if (stats.trimmedLen > 0) {
        if (!hasNewlines || stats.lineCount >= expectedLines.length || stats.blockNodes >= expectedLines.length) {
          pasteSucceeded = true;
        }
      }
    } catch {
      pasteSucceeded = false;
    }

    if (pasteSucceeded) return;

    // Strategy 2: Line-by-line execCommand insertion with explicit insertParagraph / insertLineBreak between lines
    await clearEditableEditor(editor);
    if (isAborted && isAborted()) return;

    for (let i = 0; i < expectedLines.length; i += 1) {
      if (isAborted && isAborted()) return;
      const line = expectedLines[i];
      if (line.length > 0) {
        document.execCommand('insertText', false, line);
      }
      if (i < expectedLines.length - 1) {
        const paraInserted = document.execCommand('insertParagraph', false);
        if (!paraInserted) {
          document.execCommand('insertLineBreak', false);
        }
        await sleep(25);
      }
    }
    editor.dispatchEvent(new Event('input', { bubbles: true }));

    await humanJitter(200, 400, isAborted);
    if (isAborted && isAborted()) return;

    const current = (editor.innerText || editor.textContent || '').trim();
    if (current.length === 0) {
      editor.textContent = normalized;
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function inspectComposerMedia(scope) {
    const imgs = Array.from(scope.querySelectorAll('img')).filter((img) => {
      if (!isVisible(img)) return false;
      const src = img.getAttribute('src') || '';
      if (src.startsWith('blob:')) return true;
      const rect = img.getBoundingClientRect();
      // Ignore small profile avatars / toolbar icons (< 70px)
      return rect.width >= 70 && rect.height >= 70 && !src.includes('emoji.php');
    });

    const editOrRemoveControls = Array.from(
      scope.querySelectorAll('[role="button"], button')
    ).filter((btn) => {
      if (!isVisible(btn)) return false;
      const label = (btn.getAttribute('aria-label') || btn.innerText || '').toLowerCase();
      return (
        label.includes('remove photo') ||
        label.includes('remove post attachment') ||
        label.includes('edit all') ||
        label.includes('edit photo') ||
        label.includes('eliminar foto') ||
        label.includes('editar todo') ||
        label.includes('editar foto') ||
        label.includes('quitar') ||
        label === 'edit' ||
        label === 'editar'
      );
    });

    const uploadingProgress = Array.from(
      scope.querySelectorAll('[role="progressbar"], [aria-busy="true"]')
    ).some(isVisible);

    return {
      imgKeys: new Set(imgs.map((img) => img.getAttribute('src') || '')),
      imgCount: imgs.length,
      controlCount: editOrRemoveControls.length,
      uploadingProgress,
    };
  }

  function findBestComposerFileInput(scope) {
    const scopeInputs = Array.from(scope.querySelectorAll('input[type="file"]'));
    const allInputs =
      scopeInputs.length > 0
        ? scopeInputs
        : Array.from(document.querySelectorAll('[role="dialog"] input[type="file"], input[type="file"]'));

    if (allInputs.length === 0) return null;

    const preferred = allInputs.filter((inp) => {
      const accept = (inp.getAttribute('accept') || '').toLowerCase();
      return accept.includes('image') || inp.hasAttribute('multiple');
    });
    const pool = preferred.length > 0 ? preferred : allInputs;
    return pool[pool.length - 1];
  }

  function hasNewMediaAttached(scope, baseline) {
    const now = inspectComposerMedia(scope);
    if (now.controlCount > baseline.controlCount) return true;
    if (now.imgCount > baseline.imgCount) return true;
    for (const src of now.imgKeys) {
      if (src && !baseline.imgKeys.has(src)) return true;
    }
    return false;
  }

  async function buildImageDataTransfer(validImages) {
    const dt = new DataTransfer();
    for (let i = 0; i < validImages.length; i += 1) {
      const item = validImages[i];
      const res = await fetch(item.dataUrl);
      const blob = await res.blob();
      const mime = blob.type || 'image/jpeg';
      const fallbackExt = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
      const file = new File([blob], item.name || 'post-image-' + (i + 1) + '.' + fallbackExt, {
        type: mime,
      });
      dt.items.add(file);
    }
    return dt;
  }

  function assignFilesToInput(fileInput, fileList) {
    try {
      const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'files');
      if (descriptor && typeof descriptor.set === 'function') {
        descriptor.set.call(fileInput, fileList);
      } else {
        fileInput.files = fileList;
      }
    } catch {
      fileInput.files = fileList;
    }
    fileInput.dispatchEvent(new Event('input', { bubbles: true }));
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function attachImagesIfPresent(scope, editor, imagesList, isAborted) {
    const validImages = (Array.isArray(imagesList) ? imagesList : []).filter(
      (img) => img && typeof img.dataUrl === 'string' && img.dataUrl.startsWith('data:image/')
    );
    if (validImages.length === 0) return { ok: true, detail: 'No images requested' };
    if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };

    const baseline = inspectComposerMedia(scope);
    const dt = await buildImageDataTransfer(validImages);
    if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };

    // Step 1: Click Photo/Video button if dropzone / multi-file input is not yet open
    const dropzoneAlreadyVisible = /add photos\\/videos|agregar fotos|drag and drop|arrastra y suelta/i.test(
      scope.innerText || ''
    );
    let fileInput = findBestComposerFileInput(scope);

    if (!dropzoneAlreadyVisible || !fileInput) {
      const mediaButtons = Array.from(scope.querySelectorAll('[role="button"], button'));
      const photoBtn = mediaButtons.find((btn) => {
        if (!isVisible(btn)) return false;
        const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
        const txt = (btn.innerText || '').toLowerCase();
        const combined = aria + ' ' + txt;
        if (combined.includes('remove') || combined.includes('eliminar')) return false;
        return (
          combined.includes('photo/video') ||
          combined.includes('foto/video') ||
          combined.includes('foto/vídeo') ||
          combined.includes('photo/vidéo') ||
          combined.includes('add photos') ||
          combined.includes('agregar fotos') ||
          aria === 'photo' ||
          aria === 'foto'
        );
      });
      if (photoBtn) {
        photoBtn.scrollIntoView({ block: 'center' });
        await humanJitter(400, 750, isAborted);
        if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };
        photoBtn.click();
        await humanJitter(900, 1400, isAborted);
        if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };
        fileInput = await waitForCondition(() => findBestComposerFileInput(scope), 6000, 250, isAborted);
      }
    }

    if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };

    // Strategy A: Native file input injection
    if (fileInput) {
      assignFilesToInput(fileInput, dt.files);
      const previewAppeared = await waitForCondition(
        () => hasNewMediaAttached(scope, baseline),
        6500,
        300,
        isAborted
      );
      if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };
      if (previewAppeared) {
        await waitForCondition(
          () => !inspectComposerMedia(scope).uploadingProgress,
          18000,
          400,
          isAborted
        );
        await humanJitter(2500, 3800, isAborted);
        if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };
        return { ok: true, detail: 'Image uploaded via composer file input.' };
      }
    }

    // Strategy B: Drag & drop into composer dropzone (fallback if React ignored hidden file input)
    const dropTarget =
      Array.from(scope.querySelectorAll('[role="button"], div')).find((el) => {
        if (!isVisible(el)) return false;
        const txt = (el.innerText || '').toLowerCase();
        return txt.includes('add photos') || txt.includes('agregar fotos') || txt.includes('drag and drop');
      }) || scope;

    if (dropTarget) {
      for (const evtName of ['dragenter', 'dragover', 'drop']) {
        try {
          dropTarget.dispatchEvent(
            new DragEvent(evtName, {
              bubbles: true,
              cancelable: true,
              dataTransfer: dt,
            })
          );
        } catch {
          // Ignore synthetic DragEvent failure
        }
      }
      const dropPreview = await waitForCondition(
        () => hasNewMediaAttached(scope, baseline),
        5500,
        300,
        isAborted
      );
      if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };
      if (dropPreview) {
        await waitForCondition(
          () => !inspectComposerMedia(scope).uploadingProgress,
          18000,
          400,
          isAborted
        );
        await humanJitter(2500, 3800, isAborted);
        if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };
        return { ok: true, detail: 'Image uploaded via composer drag-and-drop.' };
      }
    }

    // Strategy C: Clipboard image paste directly into Lexical editor
    if (editor) {
      try {
        editor.focus();
        await humanJitter(300, 600, isAborted);
        if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };
        editor.dispatchEvent(
          new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt,
          })
        );
      } catch {
        // Ignore ClipboardEvent paste failure
      }
      const pastePreview = await waitForCondition(
        () => hasNewMediaAttached(scope, baseline),
        5500,
        300,
        isAborted
      );
      if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };
      if (pastePreview) {
        await waitForCondition(
          () => !inspectComposerMedia(scope).uploadingProgress,
          18000,
          400,
          isAborted
        );
        await humanJitter(2500, 3800, isAborted);
        if (isAborted && isAborted()) return { ok: false, aborted: true, detail: 'Stopped by user.' };
        return { ok: true, detail: 'Image uploaded via composer paste event.' };
      }
    }

    return {
      ok: false,
      detail: 'Image file was sent to Facebook composer, but no preview thumbnail appeared after waiting.',
    };
  }

  function findSubmitButton(scope) {
    const exactLabels = ['post', 'publicar', 'enviar', 'submit', 'publish', 'publier'];
    const candidates = Array.from(
      scope.querySelectorAll('[role="button"], button, input[type="submit"]')
    );
    return candidates.find((btn) => {
      if (!isVisible(btn)) return false;
      const ariaDisabled = btn.getAttribute('aria-disabled');
      if (ariaDisabled === 'true' || btn.disabled) return false;
      const label = (
        btn.getAttribute('aria-label') ||
        btn.innerText ||
        btn.value ||
        ''
      )
        .trim()
        .toLowerCase();
      return exactLabels.includes(label);
    });
  }

  function detectSubmissionResult() {
    const bodyText = (document.body.innerText || '').toLowerCase();
    const errorPhrases = [
      "you're temporarily blocked",
      'you cannot post right now',
      'no puedes publicar en este momento',
      'bloqueado temporalmente',
      "couldn't process your request",
    ];
    for (const phrase of errorPhrases) {
      if (bodyText.includes(phrase)) {
        return { outcome: 'failed', reason: 'Facebook blocked or rate-limited this post: ' + phrase };
      }
    }

    const pendingPhrases = [
      'pending admin approval',
      'submitted for approval',
      'pendiente de aprobación',
      'enviada para aprobación',
      'post has been submitted',
    ];
    for (const phrase of pendingPhrases) {
      if (bodyText.includes(phrase)) {
        return { outcome: 'pending', reason: 'Submitted — waiting for group admin approval.' };
      }
    }

    const current = findComposerEditor();
    if (!current || !current.isDialog) {
      return { outcome: 'posted', reason: 'Published to Facebook Group and confirmed composer closed.' };
    }
    return null;
  }

  const completedTabRunKeys = new Set();
  let executingPostInTab = false;

  async function wasRunKeyAlreadySubmitted(runKey) {
    if (!runKey) return false;
    if (completedTabRunKeys.has(runKey)) return true;
    try {
      if (window.sessionStorage && window.sessionStorage.getItem('fbgs_run_' + runKey)) {
        return true;
      }
    } catch {
      // ignore sessionStorage access errors
    }
    try {
      const data = await chrome.storage.local.get({ submittedRunKeys: {} });
      const ts = data.submittedRunKeys && data.submittedRunKeys[runKey];
      if (typeof ts === 'number' && Date.now() - ts < 5 * 60 * 1000) {
        return true;
      }
    } catch {
      // ignore storage access errors
    }
    return false;
  }

  async function recordRunKeySubmitted(runKey) {
    if (!runKey) return;
    completedTabRunKeys.add(runKey);
    try {
      if (window.sessionStorage) {
        window.sessionStorage.setItem('fbgs_run_' + runKey, String(Date.now()));
      }
    } catch {
      // ignore sessionStorage access errors
    }
    try {
      const data = await chrome.storage.local.get({ submittedRunKeys: {} });
      const now = Date.now();
      const pruned = {};
      for (const [k, ts] of Object.entries(data.submittedRunKeys || {})) {
        if (typeof ts === 'number' && now - ts < 10 * 60 * 1000) {
          pruned[k] = ts;
        }
      }
      pruned[runKey] = now;
      await chrome.storage.local.set({ submittedRunKeys: pruned });
    } catch {
      // ignore storage access errors
    }
  }

  async function executeGroupPost(payload) {
    const { messageText, linkUrl, images, imageDataUrl, imageName, autoSubmit, runKey } = payload || {};
    if (await wasRunKeyAlreadySubmitted(runKey)) {
      return {
        ok: true,
        submitted: true,
        deduplicated: true,
        detail: 'Skipped duplicate trigger (this post run was already submitted).',
      };
    }
    if (executingPostInTab) {
      return {
        ok: false,
        submitted: false,
        deduplicated: true,
        detail: 'Skipped duplicate trigger (a post submission is already active in this tab).',
      };
    }

    executingPostInTab = true;
    try {
      const myRunId = ++activePostRunId;
      const isAborted = () => abortedUpToRunId >= myRunId;

      window.scrollTo({ top: 0, behavior: 'instant' });
      await humanJitter(800, 1500, isAborted);
      if (isAborted()) return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };

      const readyState = await waitForCondition(() => {
        const blocker = detectBlockers();
        if (blocker) return { blocker };
        const editor = findComposerEditor();
        if (editor) return { editor };
        const trigger = findComposerTrigger();
        if (trigger) return { trigger };
        return null;
      }, 12000, 300, isAborted);

      if (isAborted()) {
        return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
      }

      if (!readyState) {
        return {
          ok: false,
          submitted: false,
          detail: 'Timed out waiting for Facebook Group composer ("Write something..." / "Escribe algo...").',
        };
      }

      if (readyState.blocker) {
        return { ok: false, submitted: false, detail: readyState.blocker };
      }

      let composer = readyState.editor || null;
      if (!composer && readyState.trigger) {
        readyState.trigger.scrollIntoView({ block: 'center' });
        await humanJitter(350, 750, isAborted);
        if (isAborted()) return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
        readyState.trigger.click();
        composer = await waitForCondition(findComposerEditor, 10000, 250, isAborted);
      }

      if (isAborted()) {
        return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
      }

      if (!composer) {
        return {
          ok: false,
          submitted: false,
          detail: 'Composer dialog did not open after clicking the group post trigger.',
        };
      }

      let { editor, scope } = composer;

      // Step 1: Upload images FIRST so Facebook renders media previews cleanly before typing text
      const allImages = Array.isArray(images) && images.length > 0
        ? images
        : imageDataUrl
          ? [{ dataUrl: imageDataUrl, name: imageName || 'post-image.jpg' }]
          : [];

      if (allImages.length > 0) {
        const attachResult = await attachImagesIfPresent(scope, editor, allImages, isAborted);
        if (!attachResult.ok) {
          return {
            ok: false,
            aborted: Boolean(attachResult.aborted),
            submitted: false,
            detail: attachResult.aborted
              ? 'Stopped by user.'
              : attachResult.detail + ' Stopped without inserting text or clicking Post.',
          };
        }
        // Re-query editor & scope because attaching photos can re-mount the Lexical DOM nodes
        const refreshedComposer = await waitForCondition(findComposerEditor, 5000, 250, isAborted);
        if (isAborted()) {
          return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
        }
        if (refreshedComposer) {
          editor = refreshedComposer.editor;
          scope = refreshedComposer.scope;
        }
        await humanJitter(650, 1100, isAborted);
        if (isAborted()) {
          return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
        }
      }

      // Step 2: Insert multi-line post copy AFTER image upload has settled
      await insertMessageText(editor, messageText, isAborted);
      if (isAborted()) {
        return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
      }

      if (linkUrl) {
        await waitForCondition(
          () => scope.querySelector('[role="button"][aria-label*="Remove link"], [aria-label*="Eliminar enlace"]'),
          3500,
          300,
          isAborted
        );
      }

      if (isAborted()) {
        return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
      }

      await humanJitter(900, 1600, isAborted);
      if (isAborted()) {
        return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
      }

      if (!autoSubmit) {
        return {
          ok: true,
          submitted: false,
          detail: 'Image & text filled cleanly. Review inside the Facebook tab and click Post.',
        };
      }

      const submitBtn = await waitForCondition(
        () => findSubmitButton(scope) || findSubmitButton(document),
        12000,
        350,
        isAborted
      );

      if (isAborted()) {
        return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user before clicking Post.' };
      }

      if (!submitBtn) {
        return {
          ok: false,
          submitted: false,
          detail: 'Message filled, but the Publish/Post button stayed disabled or was not found.',
        };
      }

      await humanJitter(900, 1700, isAborted);
      if (isAborted()) {
        return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user before clicking Post.' };
      }

      if (runKey) {
        if (await wasRunKeyAlreadySubmitted(runKey)) {
          return {
            ok: true,
            submitted: true,
            deduplicated: true,
            detail: 'Prevented duplicate Post button click for the same job.',
          };
        }
        await recordRunKeySubmitted(runKey);
      }

      submitBtn.click();

      const resultState = await waitForCondition(detectSubmissionResult, 15000, 400, isAborted);
      if (resultState && resultState.outcome === 'failed') {
        return { ok: false, submitted: false, detail: resultState.reason };
      }
      if (resultState && resultState.outcome === 'pending') {
        return { ok: true, submitted: true, pendingApproval: true, detail: resultState.reason };
      }

      return {
        ok: true,
        submitted: true,
        detail: resultState
          ? resultState.reason
          : 'Clicked Post button in Facebook Group (check group feed to confirm status).',
      };
    } finally {
      executingPostInTab = false;
    }
  }

  function extractCurrentGroupInfo() {
    const url = window.location.href;
    const match = url.match(/facebook\\.com\\/groups\\/([^/?#]+)/i);
    if (!match || !match[1]) {
      return { ok: false, error: 'Current tab is not a Facebook Group URL.' };
    }
    const slug = decodeURIComponent(match[1]);
    const h1 = document.querySelector('h1');
    const rawTitle = (h1 && h1.innerText ? h1.innerText : document.title || slug)
      .replace(/\\s*\\|\\s*Facebook$/i, '')
      .trim();
    return {
      ok: true,
      facebookGroupId: slug,
      name: rawTitle || slug,
      url: 'https://' + window.location.host + '/groups/' + encodeURIComponent(slug) + '/',
    };
  }

  async function scrapeJoinedGroups() {
    const ignoredSlugs = new Set([
      'feed',
      'discover',
      'joins',
      'create',
      'notifications',
      'search',
      'categories',
      'your_groups',
      'pending',
      'requests',
      'manage',
    ]);

    const seen = new Map();

    function collectVisibleGroupLinks() {
      const mainScope = document.querySelector('[role="main"]') || document;
      let links = Array.from(mainScope.querySelectorAll('a[href*="/groups/"]'));
      if (links.length === 0) {
        links = Array.from(document.querySelectorAll('a[href*="/groups/"]'));
      }

      for (const a of links) {
        const href = a.href || a.getAttribute('href') || '';
        const match = href.match(/\\/groups\\/([^/?#]+)/i);
        if (!match || !match[1]) continue;
        let slug = match[1];
        try {
          slug = decodeURIComponent(slug);
        } catch {
          // keep raw slug
        }
        slug = slug.replace(/\\/+$/, '');
        if (!slug || ignoredSlugs.has(slug.toLowerCase())) continue;

        const rawText = (a.innerText || a.getAttribute('aria-label') || '').trim();
        const firstLine = rawText
          .split(/\\r?\\n/)
          .map((l) => l.trim())
          .find(Boolean) || '';

        const isGenericButtonLabel =
          /^(view group|visit group|ver grupo|visitar grupo|leave group|salir del grupo|join group|joined)$/i.test(
            firstLine
          );

        const existing = seen.get(slug);
        const usableName =
          firstLine.length >= 2 && !isGenericButtonLabel ? firstLine : '';

        if (!existing) {
          seen.set(slug, {
            facebookGroupId: slug,
            name: usableName || (/^\\d+$/.test(slug) ? 'Group ' + slug : slug.replace(/[-_]+/g, ' ')),
            hasRealName: Boolean(usableName),
            url: 'https://www.facebook.com/groups/' + encodeURIComponent(slug) + '/',
          });
        } else if (!existing.hasRealName && usableName) {
          existing.name = usableName;
          existing.hasRealName = true;
        }
      }
      return seen.size;
    }

    // Wait for React to hydrate group links on https://www.facebook.com/groups/joins/?nav_source=tab
    await waitForCondition(() => collectVisibleGroupLinks() > 0, 10000, 350);
    await humanJitter(600, 1000);

    // Incrementally scroll down until all lazy-loaded joined groups appear (capped cleanly)
    let stagnantRounds = 0;
    let lastCount = seen.size;
    let lastHeight = document.documentElement.scrollHeight;

    for (let round = 0; round < 22; round += 1) {
      collectVisibleGroupLinks();
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: 'smooth',
      });
      await sleep(1100);
      const countAfter = collectVisibleGroupLinks();
      const heightAfter = document.documentElement.scrollHeight;

      if (countAfter === lastCount && heightAfter === lastHeight) {
        stagnantRounds += 1;
        if (stagnantRounds >= 3) break;
      } else {
        stagnantRounds = 0;
        lastCount = countAfter;
        lastHeight = heightAfter;
      }
    }

    const groups = Array.from(seen.values()).map(({ facebookGroupId, name, url }) => ({
      facebookGroupId,
      name,
      url,
    }));

    return { ok: true, groups };
  }

  chrome.storage.onChanged.addListener((changes) => {
    if (changes && changes.runner && changes.runner.newValue && changes.runner.newValue.stopRequested) {
      abortCurrentRun();
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'GR_PING') {
      sendResponse({ ok: true });
      return false;
    }
    if (msg && msg.type === 'GR_ABORT_POST') {
      abortCurrentRun();
      sendResponse({ ok: true });
      return false;
    }
    if (msg && msg.type === 'GR_EXECUTE_POST') {
      void executeGroupPost(msg.payload)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, submitted: false, detail: err.message }));
      return true;
    }
    if (msg && msg.type === 'GR_GET_GROUP_INFO') {
      sendResponse(extractCurrentGroupInfo());
      return false;
    }
    if (msg && msg.type === 'GR_SCRAPE_MY_GROUPS') {
      void scrapeJoinedGroups()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err.message, groups: [] }));
      return true;
    }
    return false;
  });
})();
`;

  const backgroundJs = `const DEFAULT_SERVER_URL = ${JSON.stringify(serverUrl)};
const ALARM_SCHEDULER = 'fb_group_share_local_scheduler';
const ALARM_CLOUD_POLL = 'fb_group_share_cloud_poll';

const DEFAULT_STATE = {
  groups: [
    {
      id: 'grp_default_mu',
      name: 'MU Online Internacional',
      facebookGroupId: 'posteatuservidordemuonlineinternacional',
      url: 'https://m.facebook.com/groups/posteatuservidordemuonlineinternacional/',
      category: 'Gaming',
      cooldownHours: 12,
      enabled: true,
      lastPostedAt: null,
    },
  ],
  posts: [],
  logs: [],
  settings: {
    autoSubmit: true,
    minDelaySeconds: 20,
    maxDelaySeconds: 45,
    closeTabAfterPost: false,
    serverUrl: DEFAULT_SERVER_URL,
    cloudSyncEnabled: false,
    schedulerPaused: false,
    notificationsEnabled: true,
  },
  recentDispatches: {},
  runner: {
    running: false,
    paused: false,
    stopRequested: false,
    currentPostTitle: '',
    currentGroupName: '',
    completedCount: 0,
    totalCount: 0,
    statusText: 'Idle',
    waitingUntil: null,
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let stopRequestedInMemory = false;
let activePostingTabId = null;
const abortWaiters = new Set();

function triggerAbortWaiters() {
  for (const fn of Array.from(abortWaiters)) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
  abortWaiters.clear();
}

function cancellableSleep(ms) {
  if (stopRequestedInMemory) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      abortWaiters.delete(finish);
      resolve();
    };
    const timer = setTimeout(finish, Math.max(0, ms));
    abortWaiters.add(finish);
  });
}

function renderTemplate(template, group, variantIdx = 0) {
  const now = new Date();
  let output = String(template || '')
    .replaceAll('{group_name}', group.name || 'Facebook Group')
    .replaceAll('{group_category}', group.category || 'Community')
    .replaceAll('{date}', now.toLocaleDateString())
    .replaceAll('{time}', now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

  // Resolve nested spintax recursively up to 4 passes
  for (let pass = 0; pass < 4; pass += 1) {
    const next = output.replace(/\\{([^{}|]+\\|[^{}]+)\\}/g, (_m, choicesRaw) => {
      const choices = choicesRaw
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      if (choices.length === 0) return '';
      return choices[Math.abs(variantIdx + pass) % choices.length];
    });
    if (next === output) break;
    output = next;
  }
  return output;
}

function canPostToGroup(group, nowMs = Date.now()) {
  if (!group.enabled) return { ok: false, reason: 'Group is paused' };
  if (!group.lastPostedAt || !group.cooldownHours) return { ok: true };
  const lastMs = Date.parse(group.lastPostedAt);
  if (Number.isNaN(lastMs)) return { ok: true };
  const elapsed = nowMs - lastMs;
  const required = Number(group.cooldownHours) * 3600 * 1000;
  if (elapsed >= required) return { ok: true };
  const minsLeft = Math.ceil((required - elapsed) / 60000);
  return { ok: false, reason: 'Cooldown active (' + minsLeft + 'm remaining)' };
}

function computeNextRunIso(currentIso, recurrence, customHours = 24) {
  if (!recurrence || recurrence === 'once') return null;
  const baseMs = Date.parse(currentIso) || Date.now();
  const hoursMap = {
    daily: 24,
    every_3_days: 72,
    weekly: 168,
    custom_hours: Math.max(1, Number(customHours) || 24),
  };
  const hours = hoursMap[recurrence] || 24;
  return new Date(baseMs + hours * 3600 * 1000).toISOString();
}

async function getState() {
  const stored = await chrome.storage.local.get(DEFAULT_STATE);
  return {
    groups: Array.isArray(stored.groups) ? stored.groups : DEFAULT_STATE.groups,
    posts: Array.isArray(stored.posts) ? stored.posts : [],
    logs: Array.isArray(stored.logs) ? stored.logs : [],
    settings: { ...DEFAULT_STATE.settings, ...(stored.settings || {}) },
    recentDispatches:
      stored.recentDispatches && typeof stored.recentDispatches === 'object'
        ? stored.recentDispatches
        : {},
    runner: { ...DEFAULT_STATE.runner, ...(stored.runner || {}) },
  };
}

async function isRecentlyDispatched(key, windowMs = 120000) {
  const state = await getState();
  const ts = state.recentDispatches[key];
  return typeof ts === 'number' && Date.now() - ts < windowMs;
}

async function markDispatched(key) {
  const state = await getState();
  const now = Date.now();
  const pruned = {};
  for (const [k, ts] of Object.entries(state.recentDispatches || {})) {
    if (typeof ts === 'number' && now - ts < 600000) {
      pruned[k] = ts;
    }
  }
  pruned[key] = now;
  await chrome.storage.local.set({ recentDispatches: pruned });
}

async function patchRunner(patch) {
  const state = await getState();
  const nextRunner = { ...state.runner, ...patch };
  await chrome.storage.local.set({ runner: nextRunner });
  return nextRunner;
}

async function appendLog(entry) {
  const state = await getState();
  const nextLogs = [
    {
      id: 'log_' + Date.now() + '_' + Math.random().toString(16).slice(2, 6),
      timestamp: new Date().toISOString(),
      ...entry,
    },
    ...state.logs,
  ].slice(0, 200);
  await chrome.storage.local.set({ logs: nextLogs });
}

function waitForTabComplete(tabId, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    if (stopRequestedInMemory) {
      reject(new Error('Stopped by user.'));
      return;
    }
    let settled = false;
    const cleanup = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      abortWaiters.delete(onAbort);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };

    const onAbort = () => {
      cleanup();
      reject(new Error('Stopped by user.'));
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Facebook page took too long to load.'));
    }, timeoutMs);

    function onUpdated(updatedId, info) {
      if (updatedId === tabId && info.status === 'complete') {
        cleanup();
        resolve();
      }
    }
    abortWaiters.add(onAbort);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function fetchRemoteImageAsDataUrl(imageUrl) {
  if (!imageUrl || !/^https?:\\/\\//i.test(imageUrl)) return null;
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);
    return {
      dataUrl: 'data:' + blob.type + ';base64,' + base64,
      name: 'remote-image.jpg',
    };
  } catch {
    return null;
  }
}

async function runPostInFacebookTab(group, messageText, post, settings) {
  const fullMessage = post.linkUrl
    ? messageText + '\\n\\n' + post.linkUrl
    : messageText;

  let imagesPayload = Array.isArray(post.images) ? [...post.images] : [];
  if (imagesPayload.length === 0 && post.imageDataUrl) {
    imagesPayload.push({ dataUrl: post.imageDataUrl, name: post.imageName || 'post-image.jpg' });
  }
  if (imagesPayload.length === 0 && post.imageUrl) {
    const remoteImg = await fetchRemoteImageAsDataUrl(post.imageUrl);
    if (remoteImg) imagesPayload.push(remoteImg);
  }

  // Always open active: true during posting so Chrome never throttles React/Lexical timers
  const tab = await chrome.tabs.create({
    url: group.url,
    active: true,
  });
  activePostingTabId = tab.id;

  try {
    await waitForTabComplete(tab.id);
    if (stopRequestedInMemory) {
      return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
    }
    await cancellableSleep(1400 + Math.floor(Math.random() * 900));
    if (stopRequestedInMemory) {
      return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
    }

    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js'],
      });
    } catch {
      // content.js already injected via manifest content_scripts
    }

    let pingOk = false;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      if (stopRequestedInMemory) {
        return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
      }
      try {
        const ping = await chrome.tabs.sendMessage(tab.id, { type: 'GR_PING' });
        if (ping && ping.ok) {
          pingOk = true;
          break;
        }
      } catch {
        // Content script not ready yet
      }
      await cancellableSleep(800);
    }

    if (!pingOk) {
      throw new Error('Could not connect to Facebook tab automation script.');
    }

    if (stopRequestedInMemory) {
      return { ok: false, aborted: true, submitted: false, detail: 'Stopped by user.' };
    }

    let response = null;
    const runKey =
      (post.id || 'job') + ':' + (group.id || group.url) + ':' + (post.scheduledAt || 'now');
    try {
      // Send GR_EXECUTE_POST strictly ONCE — never retry if the tab navigates/reloads after clicking Post
      response = await chrome.tabs.sendMessage(tab.id, {
        type: 'GR_EXECUTE_POST',
        payload: {
          runKey,
          messageText: fullMessage,
          linkUrl: post.linkUrl || '',
          images: imagesPayload,
          autoSubmit: Boolean(settings.autoSubmit),
        },
      });
    } catch (msgErr) {
      const check = await chrome.storage.local.get({ submittedRunKeys: {} });
      if (check.submittedRunKeys && check.submittedRunKeys[runKey]) {
        response = {
          ok: true,
          submitted: true,
          detail: 'Published to Facebook Group (tab navigated or reloaded right after clicking Post).',
        };
      } else {
        throw msgErr;
      }
    }

    if (settings.closeTabAfterPost && response && response.submitted && !stopRequestedInMemory) {
      await cancellableSleep(1200 + Math.floor(Math.random() * 800));
      try {
        await chrome.tabs.remove(tab.id);
      } catch {
        // user closed tab manually
      }
    }

    return response || { ok: false, submitted: false, detail: 'No response from Facebook tab.' };
  } catch (err) {
    return {
      ok: false,
      aborted: stopRequestedInMemory,
      submitted: false,
      detail: err instanceof Error ? err.message : 'Tab automation error',
    };
  } finally {
    if (activePostingTabId === tab.id) {
      activePostingTabId = null;
    }
  }
}

function notify(title, message, enabled) {
  if (!enabled || !chrome.notifications) return;
  try {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message,
    });
  } catch {
    // ignore notification errors
  }
}

let activeQueuePromise = null;
let activeCloudJobPromise = null;
let queueLaunchLock = false;
const activeBatchPostIds = new Set();

async function isStopRequested() {
  if (stopRequestedInMemory) return true;
  const current = await getState();
  return Boolean(current.runner && current.runner.stopRequested);
}

async function stopAllAutomationAndSchedules() {
  stopRequestedInMemory = true;
  triggerAbortWaiters();
  if (activePostingTabId != null) {
    try {
      chrome.tabs.sendMessage(activePostingTabId, { type: 'GR_ABORT_POST' }).catch(() => {});
    } catch {
      // ignore tab messaging error
    }
  }
  await chrome.alarms.clearAll();
  const state = await getState();
  const pausedPosts = (state.posts || []).map((p) =>
    p.status === 'scheduled' ? { ...p, status: 'paused' } : p
  );
  const nextSettings = {
    ...state.settings,
    schedulerPaused: true,
    cloudSyncEnabled: false,
  };

  if (!activeQueuePromise && !activeCloudJobPromise) {
    await chrome.storage.local.set({
      posts: pausedPosts,
      settings: nextSettings,
      runner: {
        ...state.runner,
        running: false,
        paused: false,
        stopRequested: false,
        currentPostTitle: '',
        currentGroupName: '',
        statusText: 'Stopped all queues & scheduled posts.',
        waitingUntil: null,
      },
    });
    return;
  }

  await chrome.storage.local.set({
    posts: pausedPosts,
    settings: nextSettings,
    runner: {
      ...state.runner,
      stopRequested: true,
      paused: false,
      statusText: 'Stopping queue & scheduled posts...',
      waitingUntil: null,
    },
  });
}

async function processLocalPostBatch(postIds, options = {}) {
  const forceRun = Boolean(options && options.forceRun);
  if (activeQueuePromise) return activeQueuePromise;

  const uniquePostIds = Array.from(new Set((postIds || []).filter(Boolean))).filter(
    (id) => !activeBatchPostIds.has(id)
  );
  if (uniquePostIds.length === 0) {
    queueLaunchLock = false;
    await patchRunner({ running: false, paused: false, stopRequested: false, statusText: 'Idle', waitingUntil: null });
    return;
  }

  stopRequestedInMemory = false;
  uniquePostIds.forEach((id) => activeBatchPostIds.add(id));
  let completed = 0;
  let totalCount = 0;
  let stoppedEarly = false;

  activeQueuePromise = (async () => {
    try {
      const initialState = await getState();
      const targetPosts = initialState.posts.filter((p) => {
        if (!uniquePostIds.includes(p.id)) return false;
        if (!forceRun && p.status !== 'scheduled') return false;
        return true;
      });
      if (targetPosts.length === 0) return;

      const tasks = [];
      const remainingTasksPerPost = new Map();
      const postHadSuccess = new Map();

      for (const post of targetPosts) {
        const doneGroupIds = forceRun ? [] : Array.isArray(post.completedGroupIds) ? post.completedGroupIds : [];
        const uniqueGroupIds = Array.from(new Set(post.targetGroupIds || []));
        let postTaskCount = 0;
        for (let i = 0; i < uniqueGroupIds.length; i += 1) {
          const gid = uniqueGroupIds[i];
          if (!forceRun && doneGroupIds.includes(gid)) continue;
          const group = initialState.groups.find((g) => g.id === gid);
          if (group) {
            tasks.push({ post, group, variantOffset: i });
            postTaskCount += 1;
          }
        }
        if (postTaskCount > 0) {
          remainingTasksPerPost.set(post.id, postTaskCount);
          postHadSuccess.set(post.id, false);
        }
      }

      if (tasks.length === 0) return;
      totalCount = tasks.length;

      await patchRunner({
        running: true,
        paused: false,
        stopRequested: false,
        completedCount: 0,
        totalCount: tasks.length,
        statusText: 'Starting queue (' + tasks.length + ' target group runs)...',
        waitingUntil: null,
      });

      for (let idx = 0; idx < tasks.length; idx += 1) {
        while (true) {
          if (await isStopRequested()) {
            stoppedEarly = true;
            return;
          }
          const current = await getState();
          if (!current.runner.paused) break;
          await cancellableSleep(500);
        }

        const freshState = await getState();
        const { post, group, variantOffset } = tasks[idx];
        const freshGroup = freshState.groups.find((g) => g.id === group.id) || group;
        const freshPost = freshState.posts.find((p) => p.id === post.id);
        if (!freshPost || (!forceRun && freshPost.status !== 'scheduled')) {
          completed += 1;
          await patchRunner({ completedCount: completed });
          continue;
        }
        const settings = freshState.settings;
        const dispatchKey = 'local:' + freshPost.id + ':' + freshGroup.id;

        const cooldownCheck = canPostToGroup(freshGroup);
        const alreadyDoneRecently = await isRecentlyDispatched(dispatchKey, 120000);
        const alreadyInPostCompleted =
          !forceRun &&
          Array.isArray(freshPost.completedGroupIds) &&
          freshPost.completedGroupIds.includes(freshGroup.id);

        const renderedMessage = renderTemplate(
          freshPost.message,
          freshGroup,
          (freshPost.runCount || 0) + variantOffset
        );

        if (alreadyDoneRecently || alreadyInPostCompleted) {
          await appendLog({
            postTitle: freshPost.title,
            groupName: freshGroup.name,
            groupUrl: freshGroup.url,
            renderedMessage,
            status: 'skipped',
            detail: 'Deduplicated: already published to this group recently.',
          });
          completed += 1;
          await patchRunner({ completedCount: completed });
          const left = (remainingTasksPerPost.get(freshPost.id) || 1) - 1;
          remainingTasksPerPost.set(freshPost.id, left);
          continue;
        }

        if (!forceRun && !cooldownCheck.ok) {
          await appendLog({
            postTitle: freshPost.title,
            groupName: freshGroup.name,
            groupUrl: freshGroup.url,
            renderedMessage,
            status: 'skipped',
            detail: cooldownCheck.reason,
          });
          completed += 1;
          await patchRunner({ completedCount: completed });
          const left = (remainingTasksPerPost.get(freshPost.id) || 1) - 1;
          remainingTasksPerPost.set(freshPost.id, left);
          continue;
        }

        await patchRunner({
          currentPostTitle: freshPost.title,
          currentGroupName: freshGroup.name,
          statusText: 'Posting to ' + freshGroup.name + '...',
          waitingUntil: null,
        });

        await markDispatched(dispatchKey);
        const outcome = await runPostInFacebookTab(
          freshGroup,
          renderedMessage,
          freshPost,
          settings
        );

        if (outcome.aborted || (await isStopRequested())) {
          await appendLog({
            postTitle: freshPost.title,
            groupName: freshGroup.name,
            groupUrl: freshGroup.url,
            renderedMessage,
            status: 'stopped',
            detail: 'Stopped by user.',
          });
          stoppedEarly = true;
          return;
        }

        await appendLog({
          postTitle: freshPost.title,
          groupName: freshGroup.name,
          groupUrl: freshGroup.url,
          renderedMessage,
          status: outcome.ok
            ? outcome.pendingApproval
              ? 'pending'
              : outcome.submitted
                ? 'posted'
                : 'filled'
            : 'failed',
          detail: outcome.detail,
        });

        const latestState = await getState();
        const nowIso = new Date().toISOString();
        let nextGroups = latestState.groups;
        let nextPosts = latestState.posts;

        if (outcome.ok && outcome.submitted) {
          postHadSuccess.set(freshPost.id, true);
          nextGroups = latestState.groups.map((g) =>
            g.id === freshGroup.id ? { ...g, lastPostedAt: nowIso } : g
          );
          nextPosts = latestState.posts.map((p) => {
            if (p.id !== freshPost.id) return p;
            const prevCompleted = Array.isArray(p.completedGroupIds) ? p.completedGroupIds : [];
            const updatedCompleted = prevCompleted.includes(freshGroup.id)
              ? prevCompleted
              : [...prevCompleted, freshGroup.id];
            return { ...p, completedGroupIds: updatedCompleted };
          });
        }

        const remainingForPost = (remainingTasksPerPost.get(freshPost.id) || 1) - 1;
        remainingTasksPerPost.set(freshPost.id, remainingForPost);

        if (remainingForPost <= 0) {
          nextPosts = nextPosts.map((p) => {
            if (p.id !== freshPost.id) return p;
            const nextRun = computeNextRunIso(
              p.scheduledAt || nowIso,
              p.recurrence,
              p.customIntervalHours
            );
            if (nextRun) {
              let candidate = nextRun;
              while (Date.parse(candidate) <= Date.now()) {
                const stepped = computeNextRunIso(candidate, p.recurrence, p.customIntervalHours);
                if (!stepped) break;
                candidate = stepped;
              }
              return {
                ...p,
                scheduledAt: candidate,
                status: 'scheduled',
                completedGroupIds: [],
                runCount: (p.runCount || 0) + 1,
                lastRunAt: nowIso,
              };
            }
            return {
              ...p,
              status: postHadSuccess.get(freshPost.id) ? 'published' : 'failed',
              completedGroupIds: [],
              runCount: (p.runCount || 0) + 1,
              lastRunAt: nowIso,
            };
          });
        }

        await chrome.storage.local.set({ groups: nextGroups, posts: nextPosts });

        completed += 1;
        await patchRunner({ completedCount: completed });

        if (idx < tasks.length - 1) {
          const minS = Math.max(5, Number(settings.minDelaySeconds) || 20);
          const maxS = Math.max(minS, Number(settings.maxDelaySeconds) || 45);
          const waitSeconds = Math.floor(minS + Math.random() * (maxS - minS + 1));
          const targetEnd = Date.now() + waitSeconds * 1000;
          await patchRunner({
            statusText: 'Waiting ' + waitSeconds + 's anti-spam delay before next group...',
            waitingUntil: new Date(targetEnd).toISOString(),
          });

          while (Date.now() < targetEnd) {
            if (await isStopRequested()) {
              stoppedEarly = true;
              return;
            }
            await cancellableSleep(500);
          }
        }
      }

      const postFinishState = await getState();
      notify(
        'FB Group Share Batch Complete',
        'Finished ' + completed + ' Facebook Group run(s).',
        postFinishState.settings.notificationsEnabled
      );
    } finally {
      uniquePostIds.forEach((id) => activeBatchPostIds.delete(id));
      activePostingTabId = null;
      const wasStopRequested = stoppedEarly || stopRequestedInMemory;
      stopRequestedInMemory = false;
      triggerAbortWaiters();

      if (wasStopRequested) {
        await chrome.alarms.clearAll();
        const s = await getState();
        await chrome.storage.local.set({
          posts: (s.posts || []).map((p) =>
            p.status === 'scheduled' ? { ...p, status: 'paused' } : p
          ),
          settings: {
            ...s.settings,
            schedulerPaused: true,
            cloudSyncEnabled: false,
          },
          runner: {
            ...s.runner,
            running: false,
            paused: false,
            stopRequested: false,
            currentPostTitle: '',
            currentGroupName: '',
            statusText: 'Stopped by user (' + completed + '/' + totalCount + ' processed). Scheduled queue paused.',
            waitingUntil: null,
          },
        });
      } else {
        await patchRunner({
          running: false,
          paused: false,
          stopRequested: false,
          currentPostTitle: '',
          currentGroupName: '',
          statusText:
            totalCount > 0
              ? 'Completed ' + completed + ' group post(s).'
              : 'Idle',
          waitingUntil: null,
        });
      }
    }
  })();

  try {
    await activeQueuePromise;
  } finally {
    activeQueuePromise = null;
    queueLaunchLock = false;
  }
}

async function importJoinedGroupsFromFacebook() {
  const joinsUrl = 'https://www.facebook.com/groups/joins/?nav_source=tab';
  await patchRunner({
    statusText: 'Opening facebook.com/groups/joins/?nav_source=tab to read all joined groups...',
  });

  const tab = await chrome.tabs.create({
    url: joinsUrl,
    active: true,
  });

  await waitForTabComplete(tab.id);
  await sleep(2200);

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js'],
    });
  } catch {
    // already loaded
  }

  let res = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      res = await chrome.tabs.sendMessage(tab.id, { type: 'GR_SCRAPE_MY_GROUPS' });
      break;
    } catch (err) {
      if (attempt === 1) throw err;
      await sleep(1200);
    }
  }

  const scraped = res && Array.isArray(res.groups) ? res.groups : [];
  const state = await getState();
  const existing = [...state.groups];
  const existingBySlug = new Map(
    existing.map((g) => [String(g.facebookGroupId || '').toLowerCase(), g])
  );
  let added = 0;

  for (const item of scraped) {
    const key = String(item.facebookGroupId || '').toLowerCase();
    if (!key) continue;
    const match = existingBySlug.get(key);
    if (!match) {
      const created = {
        id: 'grp_fb_' + Date.now() + '_' + added,
        name: item.name,
        facebookGroupId: item.facebookGroupId,
        url: item.url,
        category: 'Joined Group',
        cooldownHours: 12,
        enabled: true,
        lastPostedAt: null,
      };
      existing.push(created);
      existingBySlug.set(key, created);
      added += 1;
    } else if (item.name && (!match.name || match.name === match.facebookGroupId)) {
      match.name = item.name;
    }
  }

  await chrome.storage.local.set({ groups: existing });
  await patchRunner({
    statusText:
      scraped.length === 0
        ? 'No joined groups detected (ensure you are logged into Facebook).'
        : 'Read ' + scraped.length + ' joined group(s), imported ' + added + ' new.',
  });
  return { ok: true, found: scraped.length, added };
}

async function checkDueLocalPosts(options = {}) {
  if (queueLaunchLock || activeQueuePromise || activeCloudJobPromise || stopRequestedInMemory) return;
  const state = await getState();
  if (!options.force && state.settings.schedulerPaused) return;
  const nowMs = Date.now();
  const dueIds = state.posts
    .filter((p) => {
      if (p.status !== 'scheduled' || !p.scheduledAt) return false;
      const dueMs = Date.parse(p.scheduledAt);
      return !Number.isNaN(dueMs) && dueMs <= nowMs;
    })
    .map((p) => p.id);

  if (dueIds.length > 0) {
    await processLocalPostBatch(dueIds, { forceRun: false });
  }
}

async function pollCloudServerJobs(options = {}) {
  if (queueLaunchLock || activeQueuePromise || activeCloudJobPromise || stopRequestedInMemory) return;
  const state = await getState();
  if (!options.force && (!state.settings.cloudSyncEnabled || state.settings.schedulerPaused)) return;
  const server = (state.settings.serverUrl || DEFAULT_SERVER_URL).replace(/\\/+$/, '');

  activeCloudJobPromise = (async () => {
    try {
      const res = await fetch(server + '/api/runner/due?claim=1');
      if (!res.ok || stopRequestedInMemory) return;
      const data = await res.json();
      const jobs = Array.isArray(data.jobs) ? data.jobs : [];
      if (jobs.length === 0) return;

      const job = jobs[0];
      const cloudKey = 'cloud:' + job.postId + ':' + job.groupId + ':' + (job.scheduledAt || '');
      if (await isRecentlyDispatched(cloudKey, 120000)) {
        return;
      }
      await markDispatched(cloudKey);

      await patchRunner({
        running: true,
        paused: false,
        stopRequested: false,
        completedCount: 0,
        totalCount: 1,
        currentPostTitle: job.postTitle,
        currentGroupName: job.groupName,
        statusText: 'Running synced FB Group Share job for ' + job.groupName + '...',
      });

      const outcome = await runPostInFacebookTab(
        { id: job.groupId, url: job.groupUrl, name: job.groupName },
        job.renderedMessage,
        {
          id: job.postId,
          scheduledAt: job.scheduledAt,
          linkUrl: job.linkUrl || '',
          imageUrl: job.imageUrl || '',
        },
        state.settings
      );

      if (outcome.aborted || stopRequestedInMemory) {
        await appendLog({
          postTitle: job.postTitle + ' (FB Group Share Sync)',
          groupName: job.groupName,
          groupUrl: job.groupUrl,
          renderedMessage: job.renderedMessage,
          status: 'stopped',
          detail: 'Stopped by user.',
        });
        return;
      }

      await appendLog({
        postTitle: job.postTitle + ' (FB Group Share Sync)',
        groupName: job.groupName,
        groupUrl: job.groupUrl,
        renderedMessage: job.renderedMessage,
        status: outcome.ok ? (outcome.submitted ? 'posted' : 'filled') : 'failed',
        detail: outcome.detail,
      });

      if (outcome.ok && outcome.submitted) {
        await fetch(server + '/api/runner/ack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            postId: job.postId,
            groupId: job.groupId,
            scheduledAt: job.scheduledAt,
            ok: true,
            detail: outcome.detail,
          }),
        });
      }

      await patchRunner({
        running: false,
        currentPostTitle: '',
        currentGroupName: '',
        statusText: outcome.detail,
      });
    } catch (err) {
      console.error('FB Group Share cloud sync error:', err);
    } finally {
      activePostingTabId = null;
      await patchRunner({
        running: false,
        paused: false,
        stopRequested: false,
        currentPostTitle: '',
        currentGroupName: '',
        waitingUntil: null,
      });
    }
  })();

  try {
    await activeCloudJobPromise;
  } finally {
    activeCloudJobPromise = null;
  }
}

async function syncAlarms(unpauseScheduler = false) {
  await chrome.alarms.clearAll();
  const state = await getState();
  let nextSettings = state.settings;
  if (unpauseScheduler && state.settings.schedulerPaused) {
    nextSettings = { ...state.settings, schedulerPaused: false };
    await chrome.storage.local.set({ settings: nextSettings });
  }
  if (!nextSettings.schedulerPaused) {
    chrome.alarms.create(ALARM_SCHEDULER, { periodInMinutes: 1 });
    if (nextSettings.cloudSyncEnabled) {
      chrome.alarms.create(ALARM_CLOUD_POLL, { periodInMinutes: 1 });
    }
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void getState().then((state) => chrome.storage.local.set(state)).then(() => syncAlarms(false));
});

chrome.runtime.onStartup.addListener(() => {
  void syncAlarms(false);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_SCHEDULER) {
    void checkDueLocalPosts({ force: false });
  } else if (alarm.name === ALARM_CLOUD_POLL) {
    void pollCloudServerJobs({ force: false });
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === 'RUN_POSTS_NOW') {
    if (queueLaunchLock || activeQueuePromise || activeCloudJobPromise) {
      sendResponse({ ok: false, error: 'Queue is already running.' });
      return false;
    }
    queueLaunchLock = true;
    const ids = Array.isArray(msg.postIds) ? msg.postIds : [];
    void patchRunner({
      running: true,
      paused: false,
      stopRequested: false,
      statusText: 'Launching queue...',
    })
      .then(() => getState())
      .then((s) => chrome.storage.local.set({ settings: { ...s.settings, schedulerPaused: false } }))
      .then(() => syncAlarms(true))
      .then(() => {
        void processLocalPostBatch(ids, { forceRun: true });
        sendResponse({ ok: true });
      })
      .catch((err) => {
        queueLaunchLock = false;
        sendResponse({ ok: false, error: err && err.message ? err.message : 'Launch error' });
      });
    return true;
  }

  if (msg.type === 'RUN_DUE_NOW') {
    if (queueLaunchLock || activeQueuePromise || activeCloudJobPromise) {
      sendResponse({ ok: false, error: 'Queue is already running.' });
      return false;
    }
    queueLaunchLock = true;
    void syncAlarms(true)
      .then(() => {
        void checkDueLocalPosts({ force: true }).finally(() => {
          queueLaunchLock = false;
        });
        sendResponse({ ok: true });
      })
      .catch((err) => {
        queueLaunchLock = false;
        sendResponse({ ok: false, error: err && err.message ? err.message : 'Run due error' });
      });
    return true;
  }

  if (msg.type === 'IMPORT_JOINED_GROUPS') {
    void importJoinedGroupsFromFacebook()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'PAUSE_QUEUE') {
    void patchRunner({ paused: Boolean(msg.paused), statusText: msg.paused ? 'Paused' : 'Resuming...' })
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'STOP_QUEUE') {
    queueLaunchLock = false;
    void stopAllAutomationAndSchedules().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'SYNC_ALARMS') {
    void syncAlarms(Boolean(msg.unpause)).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'POLL_CLOUD_NOW') {
    void pollCloudServerJobs({ force: true }).then(() => sendResponse({ ok: true }));
    return true;
  }

  return false;
});
`;

  const popupCss = `* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background-color: #060b16;
  background-image: radial-gradient(ellipse 85% 45% at 50% -15%, rgba(37, 99, 235, 0.22), transparent 70%);
  color: #f1f5f9;
  font-size: 13px;
  line-height: 1.45;
}
button, input, select, textarea { font-family: inherit; }
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  border: 1px solid #253e6e;
  background: #111e38;
  color: #e2e8f0;
  cursor: pointer;
  white-space: nowrap;
}
.btn:hover { background: #162749; border-color: #3b82f6; }
.btn.primary {
  background: linear-gradient(180deg, #3b82f6 0%, #2563eb 100%);
  border-color: rgba(96, 165, 250, 0.55);
  color: #ffffff;
  box-shadow: 0 0 16px rgba(37, 99, 235, 0.28);
}
.btn.primary:hover { background: linear-gradient(180deg, #60a5fa 0%, #2563eb 100%); }
.btn.danger { color: #fda4af; border-color: rgba(244, 63, 94, 0.45); background: rgba(136, 19, 55, 0.35); }
.btn.danger:hover { background: rgba(159, 18, 57, 0.55); }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.card {
  background: #0d1629;
  border: 1px solid #1e345d;
  border-radius: 10px;
  padding: 14px;
  box-shadow: inset 0 1px 0 rgba(96, 165, 250, 0.08);
}
label.field-label {
  display: block;
  font-size: 11px;
  font-weight: 600;
  color: #cbd5e1;
  margin-bottom: 4px;
}
input[type="text"], input[type="url"], input[type="number"], input[type="datetime-local"], select, textarea {
  width: 100%;
  padding: 7px 10px;
  border: 1px solid #1e345d;
  border-radius: 7px;
  font-size: 12px;
  background: #081020;
  color: #f1f5f9;
}
input[type="text"]:focus, input[type="url"]:focus, input[type="number"]:focus, input[type="datetime-local"]:focus, select:focus, textarea:focus {
  outline: none;
  border-color: #3b82f6;
}
input::placeholder, textarea::placeholder { color: #64748b; }
input[type="file"] { color: #cbd5e1; font-size: 12px; }
textarea { resize: vertical; }
.muted { color: #94a3b8; font-size: 11px; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
`;

  const popupHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>FB Group Share</title>
    <link rel="stylesheet" href="popup.css" />
    <style>
      body { width: 420px; padding: 14px; }
      .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
      .header h1 { font-size: 15px; margin: 0; color: #ffffff; letter-spacing: -0.01em; }
      .field { margin-bottom: 10px; }
      .row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
      .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .status-box { background: #0d1629; border: 1px solid #1e345d; border-radius: 8px; padding: 9px 11px; margin-bottom: 10px; }
      .logs { margin-top: 10px; max-height: 110px; overflow-y: auto; background: #081020; border: 1px solid #1e345d; border-radius: 8px; padding: 8px; font-size: 11px; color: #cbd5e1; }
      .log-row { padding: 4px 0; border-bottom: 1px solid #162646; }
      .log-row:last-child { border-bottom: none; }
    </style>
  </head>
  <body>
    <div class="header">
      <div>
        <h1>FB Group Share</h1>
        <div class="muted">Active-tab Facebook Group automation</div>
      </div>
      <button id="openStudioBtn" class="btn" type="button">Full Studio</button>
    </div>

    <div class="status-box">
      <div class="row" style="justify-content:space-between;">
        <span class="muted">Live Status</span>
        <span id="groupBadge" style="color:#38bdf8;font-size:11px;font-weight:600;">0 groups</span>
      </div>
      <div id="runnerStatus" style="font-weight:600;margin-top:2px;color:#ffffff;">Idle</div>
    </div>

    <div class="card">
      <div class="field">
        <div class="row" style="justify-content:space-between;margin-bottom:4px;">
          <label class="field-label" style="margin:0;" for="quickUrls">Facebook Group URLs (one per line)</label>
          <div class="row">
            <button id="grabGroupBtn" class="btn" style="padding:3px 7px;font-size:11px;" type="button">+ Current Tab</button>
            <button id="discoverGroupsBtn" class="btn" style="padding:3px 7px;font-size:11px;" type="button">Import Joined</button>
          </div>
        </div>
        <textarea id="quickUrls" rows="3" placeholder="https://m.facebook.com/groups/posteatuservidordemuonlineinternacional/"></textarea>
      </div>

      <div class="field">
        <label class="field-label" for="quickMessage">Post Copy (Supports {group_name} &amp; {Hey|Hi} Spintax)</label>
        <textarea id="quickMessage" rows="3" placeholder="{Hey|Hello} {group_name} — check this out!"></textarea>
      </div>

      <div class="field">
        <label class="field-label" for="quickImage">Optional Photo Attachments (Multiple Allowed)</label>
        <input id="quickImage" type="file" accept="image/*" multiple />
        <div id="quickImageInfo" class="muted" style="margin-top:3px;"></div>
      </div>

      <div class="grid-2 field">
        <div>
          <label class="field-label" for="minDelay">Min Delay (sec)</label>
          <input id="minDelay" type="number" min="5" max="600" value="20" />
        </div>
        <div>
          <label class="field-label" for="maxDelay">Max Delay (sec)</label>
          <input id="maxDelay" type="number" min="5" max="600" value="45" />
        </div>
      </div>

      <label class="row field" style="cursor:pointer;font-size:12px;color:#cbd5e1;">
        <input id="autoSubmitToggle" type="checkbox" checked />
        <span>Auto-click Post button (uncheck to review first)</span>
      </label>

      <div class="row">
        <button id="startQuickBtn" class="btn primary" style="flex:1;" type="button">Start Auto-Posting</button>
        <button id="stopQueueBtn" class="btn danger" type="button" style="display:none;">Stop</button>
      </div>
    </div>

    <div id="quickLogs" class="logs"></div>
    <script src="popup.js"></script>
  </body>
</html>
`;

  const popupJs = `const openStudioBtn = document.getElementById('openStudioBtn');
const grabGroupBtn = document.getElementById('grabGroupBtn');
const discoverGroupsBtn = document.getElementById('discoverGroupsBtn');
const quickUrlsEl = document.getElementById('quickUrls');
const quickMessageEl = document.getElementById('quickMessage');
const quickImageEl = document.getElementById('quickImage');
const quickImageInfoEl = document.getElementById('quickImageInfo');
const minDelayEl = document.getElementById('minDelay');
const maxDelayEl = document.getElementById('maxDelay');
const autoSubmitEl = document.getElementById('autoSubmitToggle');
const startQuickBtn = document.getElementById('startQuickBtn');
const stopQueueBtn = document.getElementById('stopQueueBtn');
const runnerStatusEl = document.getElementById('runnerStatus');
const groupBadgeEl = document.getElementById('groupBadge');
const quickLogsEl = document.getElementById('quickLogs');

let quickImages = [];

function parseUrlToGroup(rawUrl, idx) {
  const clean = rawUrl.trim();
  const match = clean.match(/facebook\\.com\\/groups\\/([^/?#]+)/i);
  const slug = match && match[1] ? decodeURIComponent(match[1]) : clean;
  let host = 'www.facebook.com';
  try {
    host = new URL(clean).hostname || 'www.facebook.com';
  } catch {
    // ignore
  }
  const readable = /^\\d+$/.test(slug)
    ? 'Group ' + slug
    : slug.replace(/[-_]+/g, ' ').replace(/\\b\\w/g, (c) => c.toUpperCase());
  return {
    id: 'grp_quick_' + Date.now() + '_' + idx,
    name: readable,
    facebookGroupId: slug,
    url: 'https://' + host + '/groups/' + encodeURIComponent(slug) + '/',
    category: 'Community',
    cooldownHours: 0,
    enabled: true,
    lastPostedAt: null,
  };
}

async function refreshPopup() {
  const data = await chrome.storage.local.get({
    groups: [],
    posts: [],
    logs: [],
    settings: {},
    runner: {},
    quickDraft: { urls: '', message: '' },
  });

  const groups = data.groups || [];
  const posts = data.posts || [];
  const runner = data.runner || {};
  const settings = data.settings || {};
  const hasScheduled = posts.some((p) => p.status === 'scheduled');
  const canStop = Boolean(runner.running || hasScheduled || settings.cloudSyncEnabled);

  groupBadgeEl.textContent = groups.filter((g) => g.enabled).length + ' saved groups';
  runnerStatusEl.textContent = runner.statusText || 'Idle';
  stopQueueBtn.style.display = canStop ? 'inline-flex' : 'none';
  stopQueueBtn.textContent = runner.running ? 'Stop' : 'Stop Scheduled';
  startQuickBtn.disabled = Boolean(runner.running);

  if (document.activeElement !== quickUrlsEl && !quickUrlsEl.value) {
    quickUrlsEl.value =
      (data.quickDraft && data.quickDraft.urls) ||
      groups.map((g) => g.url).join('\\n');
  }
  if (document.activeElement !== quickMessageEl && !quickMessageEl.value && data.quickDraft && data.quickDraft.message) {
    quickMessageEl.value = data.quickDraft.message;
  }
  if (quickImages.length === 0 && data.quickDraft && Array.isArray(data.quickDraft.images) && data.quickDraft.images.length > 0) {
    quickImages = data.quickDraft.images;
    quickImageInfoEl.textContent = quickImages.length + ' photo(s) ready to attach.';
  }
  if (document.activeElement !== minDelayEl) {
    minDelayEl.value = String(settings.minDelaySeconds ?? 20);
  }
  if (document.activeElement !== maxDelayEl) {
    maxDelayEl.value = String(settings.maxDelaySeconds ?? 45);
  }
  autoSubmitEl.checked = settings.autoSubmit !== undefined ? Boolean(settings.autoSubmit) : true;

  quickLogsEl.innerHTML = '';
  const logs = (data.logs || []).slice(0, 8);
  if (logs.length === 0) {
    quickLogsEl.textContent = 'Execution logs will appear here.';
  } else {
    for (const log of logs) {
      const row = document.createElement('div');
      row.className = 'log-row';
      row.textContent = '[' + log.status.toUpperCase() + '] ' + log.groupName + ' — ' + log.detail;
      quickLogsEl.appendChild(row);
    }
  }
}

async function saveDraftAndSettings() {
  const data = await chrome.storage.local.get({ settings: {} });
  await chrome.storage.local.set({
    quickDraft: {
      urls: quickUrlsEl.value,
      message: quickMessageEl.value,
      images: quickImages,
    },
    settings: {
      ...(data.settings || {}),
      minDelaySeconds: Math.max(5, Number(minDelayEl.value) || 20),
      maxDelaySeconds: Math.max(5, Number(maxDelayEl.value) || 45),
      autoSubmit: autoSubmitEl.checked,
    },
  });
}

openStudioBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
});

grabGroupBtn.addEventListener('click', async () => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab || !tab.url || !/facebook\\.com\\/groups\\//i.test(tab.url)) {
    runnerStatusEl.textContent = 'Open a Facebook Group tab first.';
    return;
  }
  const cleanUrl = tab.url.split('?')[0];
  const existing = quickUrlsEl.value.split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean);
  if (!existing.includes(cleanUrl)) {
    existing.push(cleanUrl);
    quickUrlsEl.value = existing.join('\\n');
    await saveDraftAndSettings();
  }
  runnerStatusEl.textContent = 'Added current tab group URL.';
});

discoverGroupsBtn.addEventListener('click', async () => {
  runnerStatusEl.textContent = 'Opening facebook.com/groups/joins/?nav_source=tab...';
  const res = await chrome.runtime.sendMessage({ type: 'IMPORT_JOINED_GROUPS' });
  const fresh = await chrome.storage.local.get({ groups: [] });
  quickUrlsEl.value = (fresh.groups || []).map((g) => g.url).join('\\n');
  await saveDraftAndSettings();
  runnerStatusEl.textContent =
    res && res.ok
      ? 'Read ' + res.found + ' group(s), imported ' + res.added + ' new.'
      : 'Could not import joined groups.';
});

quickImageEl.addEventListener('change', async (e) => {
  const files = Array.from((e.target && e.target.files) || []);
  quickImages = [];
  if (files.length === 0) {
    quickImageInfoEl.textContent = '';
    await saveDraftAndSettings();
    return;
  }

  for (const file of files) {
    const dataUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
    if (dataUrl) quickImages.push({ dataUrl, name: file.name });
  }
  await saveDraftAndSettings();
  quickImageInfoEl.textContent = quickImages.length + ' photo(s) ready to attach.';
});

startQuickBtn.addEventListener('click', async () => {
  if (startQuickBtn.disabled) return;
  const urls = Array.from(
    new Set(quickUrlsEl.value.split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean))
  );
  const message = quickMessageEl.value.trim();
  if (urls.length === 0 || !message) {
    runnerStatusEl.textContent = 'Enter at least one Facebook Group URL and post message.';
    return;
  }

  startQuickBtn.disabled = true;
  try {
    const stateCheck = await chrome.storage.local.get({ runner: {} });
    if (stateCheck.runner && stateCheck.runner.running) {
      runnerStatusEl.textContent = 'Queue is already running.';
      return;
    }

    await saveDraftAndSettings();
    const data = await chrome.storage.local.get({ groups: [], posts: [] });
    const groups = [...(data.groups || [])];
    const targetGroupIds = [];

    urls.forEach((rawUrl, idx) => {
      const parsed = parseUrlToGroup(rawUrl, idx);
      let existing = groups.find((g) => g.facebookGroupId === parsed.facebookGroupId);
      if (!existing) {
        groups.unshift(parsed);
        existing = parsed;
      }
      if (!targetGroupIds.includes(existing.id)) {
        targetGroupIds.push(existing.id);
      }
    });

    const post = {
      id: 'ext_quick_' + Date.now(),
      title: 'Quick Popup Campaign',
      message,
      linkUrl: '',
      images: quickImages,
      targetGroupIds,
      scheduledAt: new Date().toISOString(),
      recurrence: 'once',
      customIntervalHours: 24,
      status: 'queued',
      runCount: 0,
      lastRunAt: null,
    };

    await chrome.storage.local.set({
      groups,
      posts: [post, ...(data.posts || [])],
    });

    await chrome.runtime.sendMessage({ type: 'RUN_POSTS_NOW', postIds: [post.id] });
    runnerStatusEl.textContent = 'Started queue for ' + targetGroupIds.length + ' group(s)...';
  } finally {
    await refreshPopup();
  }
});

stopQueueBtn.addEventListener('click', async () => {
  runnerStatusEl.textContent = 'Stopping...';
  stopQueueBtn.disabled = true;
  try {
    await chrome.runtime.sendMessage({ type: 'STOP_QUEUE' });
  } finally {
    stopQueueBtn.disabled = false;
    await refreshPopup();
  }
});

[quickUrlsEl, quickMessageEl, minDelayEl, maxDelayEl, autoSubmitEl].forEach((el) => {
  el.addEventListener('change', () => {
    void saveDraftAndSettings();
  });
});

chrome.storage.onChanged.addListener(() => {
  void refreshPopup();
});

document.addEventListener('DOMContentLoaded', () => {
  void refreshPopup();
});
`;

  const dashboardHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>FB Group Share Extension Studio</title>
    <link rel="stylesheet" href="popup.css" />
    <style>
      .shell { max-width: 1120px; margin: 0 auto; padding: 24px; }
      .topbar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 20px; }
      .brand h1 { margin: 0; font-size: 20px; color: #ffffff; }
      .tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 18px; }
      .tab { padding: 8px 14px; border-radius: 8px; border: 1px solid #1e345d; background: #0d1629; font-weight: 600; font-size: 12px; cursor: pointer; color: #94a3b8; }
      .tab:hover { color: #f1f5f9; border-color: #3b82f6; }
      .tab.active { background: linear-gradient(180deg, #3b82f6 0%, #2563eb 100%); border-color: rgba(96, 165, 250, 0.55); color: #ffffff; }
      .runner-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; background: #0d1a33; border: 1px solid rgba(59, 130, 246, 0.4); border-radius: 10px; padding: 12px 16px; margin-bottom: 18px; color: #f1f5f9; }
      .grid-2 { display: grid; grid-template-columns: 1.2fr 1fr; gap: 18px; align-items: start; }
      @media (max-width: 860px) { .grid-2 { grid-template-columns: 1fr; } }
      .field { margin-bottom: 12px; }
      .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .group-checks { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; max-height: 220px; overflow-y: auto; }
      .group-check-item { display: flex; align-items: flex-start; gap: 8px; padding: 8px; border: 1px solid #1e345d; border-radius: 8px; cursor: pointer; background: #081020; color: #f1f5f9; }
      .list { display: flex; flex-direction: column; gap: 10px; }
      .list-item { border: 1px solid #1e345d; border-radius: 10px; padding: 14px; background: #081020; color: #f1f5f9; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; align-items: center; }
      .token-btn { padding: 3px 8px; font-size: 11px; border: 1px solid #253e6e; border-radius: 5px; background: #132240; color: #7dd3fc; cursor: pointer; }
      .token-btn:hover { background: #1a2f56; }
      table { width: 100%; border-collapse: collapse; font-size: 12px; }
      th, td { text-align: left; padding: 10px; border-bottom: 1px solid #182b4d; vertical-align: top; color: #e2e8f0; }
      th { color: #94a3b8; font-weight: 600; background: #081020; }
      .panel { display: none; }
      .panel.active { display: block; }
    </style>
  </head>
  <body>
    <div class="shell">
      <div class="topbar">
        <div class="brand">
          <h1>FB Group Share Chrome Extension Studio</h1>
          <div class="muted">Runs inside your logged-in Chrome browser on Windows / Mac / Linux</div>
        </div>
        <div class="row">
          <button id="runDueTopBtn" class="btn primary" type="button">Run Due Posts</button>
          <button id="syncCloudTopBtn" class="btn" type="button">Sync FB Group Share Now</button>
        </div>
      </div>

      <div id="runnerBar" class="runner-bar">
        <div>
          <strong id="runnerHeadline">Runner Idle</strong>
          <div id="runnerSub" class="muted">Ready to automate Facebook Group posting in Chrome tabs.</div>
        </div>
        <div class="row">
          <button id="pauseBtn" class="btn" type="button" style="display:none;">Pause</button>
          <button id="stopBtn" class="btn danger" type="button" style="display:none;">Stop Queue</button>
        </div>
      </div>

      <div class="tabs">
        <button class="tab active" data-tab="campaigns" type="button">Compose &amp; Queue</button>
        <button class="tab" data-tab="groups" type="button">Facebook Groups</button>
        <button class="tab" data-tab="logs" type="button">Posting Logs</button>
        <button class="tab" data-tab="settings" type="button">Pacing &amp; FB Group Share Sync</button>
      </div>

      <section id="panel-campaigns" class="panel active">
        <div class="grid-2">
          <form id="postForm" class="card">
            <h2 style="margin:0 0 12px;font-size:16px;">Create Scheduled or Immediate Post</h2>
            <div class="field">
              <label class="field-label" for="postTitle">Campaign Name</label>
              <input id="postTitle" type="text" placeholder="e.g. MU Online Server Promo" required />
            </div>

            <div class="field">
              <div class="row" style="justify-content:space-between;margin-bottom:5px;">
                <label class="field-label" style="margin:0;" for="postMessage">Post Copy</label>
                <div class="row">
                  <button class="token-btn" type="button" data-token="{group_name}">+{group_name}</button>
                  <button class="token-btn" type="button" data-token="{Hey|Hello|Buenas}">+Spintax</button>
                  <button class="token-btn" type="button" data-token="{date}">+{date}</button>
                </div>
              </div>
              <textarea id="postMessage" rows="5" placeholder="Write your message. Use {group_name} and {Hello|Hi|Buenas} spintax..." required></textarea>
            </div>

            <div class="field">
              <label class="field-label" for="postLink">Optional Link URL</label>
              <input id="postLink" type="url" placeholder="https://your-site.com" />
            </div>

            <div class="field">
              <label class="field-label" for="postImageFile">Optional Image Attachments (PC Files)</label>
              <input id="postImageFile" type="file" accept="image/*" multiple />
              <div id="imageInfo" class="muted" style="margin-top:4px;"></div>
            </div>

            <div class="field">
              <div class="row" style="justify-content:space-between;margin-bottom:6px;">
                <span class="field-label" style="margin:0;">Target Facebook Groups</span>
                <button id="selectAllGroupsBtn" class="token-btn" type="button">Select All Active</button>
              </div>
              <div id="postGroupCheckboxes" class="group-checks"></div>
            </div>

            <div class="grid-2" style="gap:10px;">
              <div class="field">
                <label class="field-label" for="postScheduleAt">Schedule Date &amp; Time</label>
                <input id="postScheduleAt" type="datetime-local" required />
              </div>
              <div class="field">
                <label class="field-label" for="postRecurrence">Repeat Cadence</label>
                <select id="postRecurrence">
                  <option value="once">One-time</option>
                  <option value="daily">Daily (24h)</option>
                  <option value="every_3_days">Every 3 days</option>
                  <option value="weekly">Weekly</option>
                  <option value="custom_hours">Custom hours</option>
                </select>
              </div>
            </div>

            <div id="customHoursWrap" class="field" style="display:none;">
              <label class="field-label" for="postCustomHours">Custom Interval (Hours)</label>
              <input id="postCustomHours" type="number" min="1" max="720" value="12" />
            </div>

            <div class="row" style="justify-content:flex-end;">
              <button id="saveAndRunBtn" class="btn" type="button">Save &amp; Post Now</button>
              <button class="btn primary" type="submit">Add to Schedule</button>
            </div>
          </form>

          <div class="card">
            <h2 style="margin:0 0 12px;font-size:16px;">Extension Queue</h2>
            <div id="postsList" class="list"></div>
          </div>
        </div>
      </section>

      <section id="panel-groups" class="panel">
        <div class="grid-2">
          <form id="groupForm" class="card">
            <h2 style="margin:0 0 12px;font-size:16px;">Add or Discover Facebook Groups</h2>
            <div class="field">
              <button id="discoverAllGroupsBtn" class="btn primary" style="width:100%;" type="button">
                Import All My Joined Facebook Groups
              </button>
              <div id="discoverStatus" class="muted" style="margin-top:5px;">
                Opens facebook.com/groups/joins/?nav_source=tab in Chrome and reads every group link.
              </div>
            </div>
            <hr style="border:none;border-top:1px solid #1e345d;margin:14px 0;" />
            <div class="field">
              <label class="field-label" for="groupUrl">Or Paste Facebook Group URL</label>
              <input id="groupUrl" type="url" placeholder="https://m.facebook.com/groups/posteatuservidordemuonlineinternacional/" required />
            </div>
            <div class="field">
              <label class="field-label" for="groupName">Group Name</label>
              <input id="groupName" type="text" placeholder="MU Online Internacional" required />
            </div>
            <div class="grid-2" style="gap:10px;">
              <div class="field">
                <label class="field-label" for="groupCategory">Category</label>
                <input id="groupCategory" type="text" value="Community" />
              </div>
              <div class="field">
                <label class="field-label" for="groupCooldown">Cooldown (Hours)</label>
                <input id="groupCooldown" type="number" min="0" max="168" value="12" />
              </div>
            </div>
            <button class="btn primary" type="submit">Save Facebook Group</button>
          </form>

          <div class="card">
            <h2 style="margin:0 0 12px;font-size:16px;">Saved Target Groups</h2>
            <div id="groupsList" class="list"></div>
          </div>
        </div>
      </section>

      <section id="panel-logs" class="panel">
        <div class="card">
          <div class="row" style="justify-content:space-between;margin-bottom:12px;">
            <h2 style="margin:0;font-size:16px;">Automation Execution History</h2>
            <button id="clearLogsBtn" class="btn" type="button">Clear Logs</button>
          </div>
          <div style="overflow-x:auto;">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Group</th>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody id="logsTableBody"></tbody>
            </table>
          </div>
        </div>
      </section>

      <section id="panel-settings" class="panel">
        <form id="settingsForm" class="card" style="max-width:680px;">
          <h2 style="margin:0 0 12px;font-size:16px;">Safety Pacing, Backups &amp; FB Group Share Sync</h2>

          <div class="field">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
              <input id="settingAutoSubmit" type="checkbox" />
              <span><strong>Auto-click Post button</strong> (turn OFF to fill the box and click Post yourself)</span>
            </label>
          </div>

          <div class="field">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
              <input id="settingCloseTab" type="checkbox" />
              <span>Automatically close Facebook tab after publishing</span>
            </label>
          </div>

          <div class="grid-2" style="gap:10px;">
            <div class="field">
              <label class="field-label" for="settingMinDelay">Min Delay Between Groups (sec)</label>
              <input id="settingMinDelay" type="number" min="5" max="600" />
            </div>
            <div class="field">
              <label class="field-label" for="settingMaxDelay">Max Delay Between Groups (sec)</label>
              <input id="settingMaxDelay" type="number" min="5" max="600" />
            </div>
          </div>

          <hr style="border:none;border-top:1px solid #1e345d;margin:16px 0;" />

          <div class="field">
            <label class="field-label" for="settingServerUrl">FB Group Share Cloud URL (Optional Sync)</label>
            <input id="settingServerUrl" type="url" />
          </div>

          <div class="field">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
              <input id="settingCloudSync" type="checkbox" />
              <span>Auto-poll FB Group Share <code class="mono">/api/runner/due</code> every 1 minute</span>
            </label>
          </div>

          <div class="row" style="justify-content:space-between;">
            <div class="row">
              <button id="importGroupsBtn" class="btn" type="button">Import from FB Group Share</button>
              <button id="exportBackupBtn" class="btn" type="button">Export JSON</button>
              <label class="btn" style="margin:0;cursor:pointer;">
                Import JSON
                <input id="importBackupInput" type="file" accept="application/json" style="display:none;" />
              </label>
            </div>
            <button class="btn primary" type="submit">Save Settings</button>
          </div>
          <div id="settingsStatus" class="muted" style="margin-top:10px;"></div>
        </form>
      </section>
    </div>

    <script src="dashboard.js"></script>
  </body>
</html>
`;

  const dashboardJs = `const DEFAULT_SERVER_URL = ${JSON.stringify(serverUrl)};
let pendingImages = [];

function parseGroupUrlInput(rawUrl) {
  const cleaned = String(rawUrl || '').trim();
  const match = cleaned.match(/facebook\\.com\\/groups\\/([^/?#]+)/i);
  const slug = match && match[1] ? decodeURIComponent(match[1]) : cleaned;
  let host = 'www.facebook.com';
  try {
    host = new URL(cleaned).hostname || 'www.facebook.com';
  } catch {
    // ignore
  }
  return {
    facebookGroupId: slug,
    url: 'https://' + host + '/groups/' + encodeURIComponent(slug) + '/',
    suggestedName: /^\\d+$/.test(slug)
      ? ''
      : slug.replace(/[-_]+/g, ' ').replace(/\\b\\w/g, (c) => c.toUpperCase()),
  };
}

function defaultScheduleInput() {
  const d = new Date(Date.now() + 5 * 60000);
  const pad = (n) => String(n).padStart(2, '0');
  return (
    d.getFullYear() +
    '-' +
    pad(d.getMonth() + 1) +
    '-' +
    pad(d.getDate()) +
    'T' +
    pad(d.getHours()) +
    ':' +
    pad(d.getMinutes())
  );
}

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    const panel = document.getElementById('panel-' + btn.dataset.tab);
    if (panel) panel.classList.add('active');
  });
});

document.querySelectorAll('[data-token]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const textarea = document.getElementById('postMessage');
    const tok = btn.getAttribute('data-token');
    textarea.value = textarea.value ? textarea.value + ' ' + tok : tok;
  });
});

document.getElementById('postRecurrence').addEventListener('change', (e) => {
  document.getElementById('customHoursWrap').style.display =
    e.target.value === 'custom_hours' ? 'block' : 'none';
});

document.getElementById('postImageFile').addEventListener('change', async (e) => {
  const files = Array.from((e.target && e.target.files) || []);
  const infoEl = document.getElementById('imageInfo');
  pendingImages = [];
  if (files.length === 0) {
    infoEl.textContent = '';
    return;
  }
  for (const file of files) {
    const dataUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
    if (dataUrl) pendingImages.push({ dataUrl, name: file.name });
  }
  infoEl.textContent = pendingImages.length + ' photo(s) attached.';
});

document.getElementById('groupUrl').addEventListener('input', (e) => {
  const parsed = parseGroupUrlInput(e.target.value);
  const nameInput = document.getElementById('groupName');
  if (!nameInput.value && parsed.suggestedName) {
    nameInput.value = parsed.suggestedName;
  }
});

document.getElementById('selectAllGroupsBtn').addEventListener('click', () => {
  document.querySelectorAll('#postGroupCheckboxes input[type="checkbox"]').forEach((cb) => {
    if (!cb.disabled) cb.checked = true;
  });
});

document.getElementById('discoverAllGroupsBtn').addEventListener('click', async () => {
  const statusEl = document.getElementById('discoverStatus');
  statusEl.textContent = 'Scanning your joined Facebook Groups...';
  const res = await chrome.runtime.sendMessage({ type: 'IMPORT_JOINED_GROUPS' });
  statusEl.textContent =
    res && res.ok
      ? 'Discovered ' + res.found + ' group(s), imported ' + res.added + ' new!'
      : 'Discovery failed: ' + ((res && res.error) || 'Open Facebook and log in first.');
  await renderAll();
});

async function savePostFromForm(runImmediately) {
  const title = document.getElementById('postTitle').value.trim();
  const message = document.getElementById('postMessage').value.trim();
  const linkUrl = document.getElementById('postLink').value.trim();
  const scheduledRaw = document.getElementById('postScheduleAt').value;
  const recurrence = document.getElementById('postRecurrence').value;
  const customIntervalHours = Number(document.getElementById('postCustomHours').value) || 24;
  const targetGroupIds = Array.from(
    new Set(
      Array.from(
        document.querySelectorAll('#postGroupCheckboxes input[type="checkbox"]:checked')
      ).map((cb) => cb.value)
    )
  );

  if (!title || !message || targetGroupIds.length === 0) {
    document.getElementById('runnerSub').textContent =
      'Enter a campaign name, message copy, and select at least one Facebook Group.';
    return;
  }

  const newPost = {
    id: 'ext_post_' + Date.now(),
    title,
    message,
    linkUrl,
    images: pendingImages,
    targetGroupIds,
    scheduledAt: scheduledRaw ? new Date(scheduledRaw).toISOString() : new Date().toISOString(),
    recurrence: runImmediately ? 'once' : recurrence,
    customIntervalHours,
    status: runImmediately ? 'queued' : 'scheduled',
    runCount: 0,
    lastRunAt: null,
  };

  const stored = await chrome.storage.local.get({ posts: [], settings: {} });
  const posts = [newPost, ...(stored.posts || [])];
  await chrome.storage.local.set({
    posts,
    settings: { ...(stored.settings || {}), schedulerPaused: false },
  });

  document.getElementById('postForm').reset();
  document.getElementById('postScheduleAt').value = defaultScheduleInput();
  pendingImages = [];
  document.getElementById('imageInfo').textContent = '';

  if (runImmediately) {
    await chrome.runtime.sendMessage({ type: 'RUN_POSTS_NOW', postIds: [newPost.id] });
  } else {
    await chrome.runtime.sendMessage({ type: 'SYNC_ALARMS', unpause: true });
  }
  await renderAll();
}

document.getElementById('postForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await savePostFromForm(false);
});

document.getElementById('saveAndRunBtn').addEventListener('click', async () => {
  await savePostFromForm(true);
});

document.getElementById('groupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawUrl = document.getElementById('groupUrl').value.trim();
  const parsed = parseGroupUrlInput(rawUrl);
  const name = document.getElementById('groupName').value.trim() || parsed.suggestedName || parsed.facebookGroupId;
  const category = document.getElementById('groupCategory').value.trim() || 'Community';
  const cooldownHours = Number(document.getElementById('groupCooldown').value) || 0;

  const stored = await chrome.storage.local.get({ groups: [] });
  const groups = [
    {
      id: 'grp_' + Date.now(),
      name,
      facebookGroupId: parsed.facebookGroupId,
      url: parsed.url,
      category,
      cooldownHours,
      enabled: true,
      lastPostedAt: null,
    },
    ...(stored.groups || []),
  ];
  await chrome.storage.local.set({ groups });
  document.getElementById('groupForm').reset();
  document.getElementById('groupCategory').value = 'Community';
  document.getElementById('groupCooldown').value = '12';
  await renderAll();
});

document.getElementById('clearLogsBtn').addEventListener('click', async () => {
  await chrome.storage.local.set({ logs: [] });
  await renderAll();
});

document.getElementById('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const prev = await chrome.storage.local.get({ settings: {} });
  const settings = {
    ...(prev.settings || {}),
    autoSubmit: document.getElementById('settingAutoSubmit').checked,
    closeTabAfterPost: document.getElementById('settingCloseTab').checked,
    minDelaySeconds: Math.max(5, Number(document.getElementById('settingMinDelay').value) || 20),
    maxDelaySeconds: Math.max(5, Number(document.getElementById('settingMaxDelay').value) || 45),
    serverUrl: document.getElementById('settingServerUrl').value.trim().replace(/\\/+$/, '') || DEFAULT_SERVER_URL,
    cloudSyncEnabled: document.getElementById('settingCloudSync').checked,
    schedulerPaused: false,
    notificationsEnabled: true,
  };
  await chrome.storage.local.set({ settings });
  await chrome.runtime.sendMessage({ type: 'SYNC_ALARMS', unpause: true });
  document.getElementById('settingsStatus').textContent = 'Settings saved and scheduler updated.';
});

document.getElementById('importGroupsBtn').addEventListener('click', async () => {
  const statusEl = document.getElementById('settingsStatus');
  const server = (document.getElementById('settingServerUrl').value.trim() || DEFAULT_SERVER_URL).replace(/\\/+$/, '');
  statusEl.textContent = 'Fetching groups from FB Group Share...';
  try {
    const res = await fetch(server + '/api/workspace');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const remoteGroups = Array.isArray(data.groups) ? data.groups : [];
    const stored = await chrome.storage.local.get({ groups: [] });
    const existing = stored.groups || [];
    const existingIds = new Set(existing.map((g) => g.facebookGroupId));
    let added = 0;
    for (const rg of remoteGroups) {
      if (!existingIds.has(rg.facebookGroupId)) {
        existing.push({
          id: rg.id,
          name: rg.name,
          facebookGroupId: rg.facebookGroupId,
          url: rg.url,
          category: rg.category || 'Community',
          cooldownHours: rg.cooldownHours || 12,
          enabled: Boolean(rg.enabled),
          lastPostedAt: rg.lastPostedAt || null,
        });
        added += 1;
      }
    }
    await chrome.storage.local.set({ groups: existing });
    statusEl.textContent = 'Imported ' + added + ' new group(s) from FB Group Share.';
    await renderAll();
  } catch (err) {
    statusEl.textContent = 'Import failed: ' + err.message;
  }
});

document.getElementById('exportBackupBtn').addEventListener('click', async () => {
  const data = await chrome.storage.local.get({ groups: [], posts: [], settings: {} });
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'fb-group-share-extension-backup.json';
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('importBackupInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const update = {};
    if (Array.isArray(parsed.groups)) update.groups = parsed.groups;
    if (Array.isArray(parsed.posts)) update.posts = parsed.posts;
    if (parsed.settings) update.settings = parsed.settings;
    await chrome.storage.local.set(update);
    document.getElementById('settingsStatus').textContent = 'Backup imported successfully.';
    await renderAll();
  } catch (err) {
    document.getElementById('settingsStatus').textContent = 'Invalid JSON backup: ' + err.message;
  }
});

document.getElementById('runDueTopBtn').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'RUN_DUE_NOW' });
});

document.getElementById('syncCloudTopBtn').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'POLL_CLOUD_NOW' });
});

document.getElementById('pauseBtn').addEventListener('click', async () => {
  const stored = await chrome.storage.local.get({ runner: {} });
  const paused = !(stored.runner && stored.runner.paused);
  await chrome.runtime.sendMessage({ type: 'PAUSE_QUEUE', paused });
});

document.getElementById('stopBtn').addEventListener('click', async () => {
  const stopBtn = document.getElementById('stopBtn');
  document.getElementById('runnerSub').textContent = 'Stopping...';
  stopBtn.disabled = true;
  try {
    await chrome.runtime.sendMessage({ type: 'STOP_QUEUE' });
  } finally {
    stopBtn.disabled = false;
    await renderAll();
  }
});

async function renderAll() {
  const data = await chrome.storage.local.get({
    groups: [],
    posts: [],
    logs: [],
    settings: {},
    runner: {},
  });

  const groups = data.groups || [];
  const posts = data.posts || [];
  const logs = data.logs || [];
  const settings = data.settings || {};
  const runner = data.runner || {};

  const scheduledCount = posts.filter((p) => p.status === 'scheduled').length;
  const canStopAny = Boolean(runner.running || scheduledCount > 0 || settings.cloudSyncEnabled);
  document.getElementById('runnerHeadline').textContent = runner.running
    ? 'Active: ' + (runner.currentGroupName || 'Queue Running')
    : settings.schedulerPaused
      ? 'Scheduler Stopped / Paused'
      : 'Runner Idle';
  document.getElementById('runnerSub').textContent =
    (runner.statusText || 'Ready.') +
    (runner.running ? ' (' + (runner.completedCount || 0) + '/' + (runner.totalCount || 0) + ')' : '');
  document.getElementById('pauseBtn').style.display = runner.running ? 'inline-flex' : 'none';
  document.getElementById('pauseBtn').textContent = runner.paused ? 'Resume' : 'Pause';
  const stopBtnEl = document.getElementById('stopBtn');
  stopBtnEl.style.display = canStopAny ? 'inline-flex' : 'none';
  stopBtnEl.textContent = runner.running ? 'Stop Queue' : 'Stop Scheduled';

  const cbWrap = document.getElementById('postGroupCheckboxes');
  const prevChecked = new Set(
    Array.from(cbWrap.querySelectorAll('input:checked')).map((c) => c.value)
  );
  cbWrap.innerHTML = '';
  for (const g of groups) {
    const label = document.createElement('label');
    label.className = 'group-check-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = g.id;
    cb.disabled = !g.enabled;
    cb.checked = prevChecked.has(g.id);
    const info = document.createElement('div');
    const nameEl = document.createElement('div');
    nameEl.style.fontWeight = '600';
    nameEl.textContent = g.name;
    const metaEl = document.createElement('div');
    metaEl.className = 'muted';
    metaEl.textContent = g.enabled ? g.cooldownHours + 'h cooldown' : 'Disabled';
    info.appendChild(nameEl);
    info.appendChild(metaEl);
    label.appendChild(cb);
    label.appendChild(info);
    cbWrap.appendChild(label);
  }

  const postsList = document.getElementById('postsList');
  postsList.innerHTML = '';
  if (posts.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.textContent = 'No posts scheduled in the extension yet.';
    postsList.appendChild(empty);
  } else {
    for (const p of posts) {
      const card = document.createElement('div');
      card.className = 'list-item';
      const left = document.createElement('div');
      left.style.flex = '1';
      const title = document.createElement('div');
      title.style.fontWeight = '600';
      title.textContent = p.title + ' — ' + p.status;
      const msg = document.createElement('div');
      msg.className = 'muted';
      msg.textContent = p.message.slice(0, 120);
      const meta = document.createElement('div');
      meta.className = 'muted';
      meta.textContent =
        'Next: ' +
        new Date(p.scheduledAt).toLocaleString() +
        ' · ' +
        (p.targetGroupIds || []).length +
        ' group(s) · ' +
        (p.recurrence || 'once');
      left.appendChild(title);
      left.appendChild(msg);
      left.appendChild(meta);

      const right = document.createElement('div');
      right.className = 'row';
      const toggleScheduleBtn = document.createElement('button');
      toggleScheduleBtn.type = 'button';
      toggleScheduleBtn.className = 'btn';
      const isPausedPost = p.status === 'paused';
      toggleScheduleBtn.textContent = isPausedPost ? 'Resume' : 'Pause';
      toggleScheduleBtn.style.display =
        p.status === 'scheduled' || p.status === 'paused' ? 'inline-flex' : 'none';
      toggleScheduleBtn.addEventListener('click', async () => {
        const s = await chrome.storage.local.get({ posts: [], settings: {} });
        const nextStatus = isPausedPost ? 'scheduled' : 'paused';
        await chrome.storage.local.set({
          posts: (s.posts || []).map((item) =>
            item.id === p.id ? { ...item, status: nextStatus } : item
          ),
          settings: isPausedPost
            ? { ...(s.settings || {}), schedulerPaused: false }
            : s.settings || {},
        });
        if (isPausedPost) {
          await chrome.runtime.sendMessage({ type: 'SYNC_ALARMS', unpause: true });
        }
        await renderAll();
      });

      const runBtn = document.createElement('button');
      runBtn.type = 'button';
      runBtn.className = 'btn primary';
      runBtn.textContent = 'Post Now';
      runBtn.disabled = Boolean(runner.running);
      runBtn.addEventListener('click', async () => {
        if (runBtn.disabled) return;
        runBtn.disabled = true;
        try {
          await chrome.runtime.sendMessage({ type: 'RUN_POSTS_NOW', postIds: [p.id] });
        } finally {
          await renderAll();
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn danger';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        const s = await chrome.storage.local.get({ posts: [] });
        await chrome.storage.local.set({
          posts: (s.posts || []).filter((item) => item.id !== p.id),
        });
        await renderAll();
      });

      right.appendChild(toggleScheduleBtn);
      right.appendChild(runBtn);
      right.appendChild(delBtn);
      card.appendChild(left);
      card.appendChild(right);
      postsList.appendChild(card);
    }
  }

  const groupsList = document.getElementById('groupsList');
  groupsList.innerHTML = '';
  for (const g of groups) {
    const card = document.createElement('div');
    card.className = 'list-item';
    const left = document.createElement('div');
    left.style.flex = '1';
    const nameEl = document.createElement('div');
    nameEl.style.fontWeight = '600';
    nameEl.textContent = g.name + (g.enabled ? '' : ' (Paused)');
    const urlEl = document.createElement('div');
    urlEl.className = 'muted mono';
    urlEl.textContent = g.url;
    left.appendChild(nameEl);
    left.appendChild(urlEl);

    const right = document.createElement('div');
    right.className = 'row';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'btn';
    toggleBtn.textContent = g.enabled ? 'Disable' : 'Enable';
    toggleBtn.addEventListener('click', async () => {
      const s = await chrome.storage.local.get({ groups: [] });
      await chrome.storage.local.set({
        groups: (s.groups || []).map((item) =>
          item.id === g.id ? { ...item, enabled: !item.enabled } : item
        ),
      });
      await renderAll();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn danger';
    delBtn.textContent = 'Remove';
    delBtn.addEventListener('click', async () => {
      const s = await chrome.storage.local.get({ groups: [] });
      await chrome.storage.local.set({
        groups: (s.groups || []).filter((item) => item.id !== g.id),
      });
      await renderAll();
    });

    right.appendChild(toggleBtn);
    right.appendChild(delBtn);
    card.appendChild(left);
    card.appendChild(right);
    groupsList.appendChild(card);
  }

  const logsBody = document.getElementById('logsTableBody');
  logsBody.innerHTML = '';
  for (const log of logs) {
    const tr = document.createElement('tr');
    const tdTime = document.createElement('td');
    tdTime.textContent = new Date(log.timestamp).toLocaleString();
    const tdGroup = document.createElement('td');
    tdGroup.textContent = log.groupName;
    const tdPost = document.createElement('td');
    tdPost.textContent = log.postTitle;
    const tdStatus = document.createElement('td');
    tdStatus.style.fontWeight = '600';
    tdStatus.textContent = log.status;
    const tdDetail = document.createElement('td');
    tdDetail.textContent = log.detail;
    tr.appendChild(tdTime);
    tr.appendChild(tdGroup);
    tr.appendChild(tdPost);
    tr.appendChild(tdStatus);
    tr.appendChild(tdDetail);
    logsBody.appendChild(tr);
  }

  if (document.activeElement.tagName !== 'INPUT') {
    document.getElementById('settingAutoSubmit').checked = Boolean(settings.autoSubmit ?? true);
    document.getElementById('settingCloseTab').checked = Boolean(settings.closeTabAfterPost);
    document.getElementById('settingMinDelay').value = String(settings.minDelaySeconds ?? 20);
    document.getElementById('settingMaxDelay').value = String(settings.maxDelaySeconds ?? 45);
    document.getElementById('settingServerUrl').value = settings.serverUrl || DEFAULT_SERVER_URL;
    document.getElementById('settingCloudSync').checked = Boolean(settings.cloudSyncEnabled);
  }
}

chrome.storage.onChanged.addListener(() => {
  void renderAll();
});

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('postScheduleAt').value = defaultScheduleInput();
  void renderAll();
});
`;

  const readmeTxt = `FB Group Share — Complete PC Facebook Group Auto-Poster (Chrome Extension MV3)
==============================================================================

INSTALL IN CHROME (PC):
1. Extract this ZIP archive into a permanent folder (for example: C:\\FB-Group-Share-Extension).
2. Open Chrome and go to: chrome://extensions
3. Turn ON "Developer mode" (switch in the top-right corner).
4. Click "Load unpacked" and pick the extracted folder containing manifest.json.

HOW TO USE:
- Make sure you are logged into Facebook in this Chrome profile.
- Click the FB Group Share extension icon:
  * Quick Popup: Paste Group URLs or click "Import Joined" to auto-discover all groups you joined, write multi-line & spintax copy, attach multiple photos, set delays, and click "Start Auto-Posting".
  * Full Studio: Schedule recurring campaigns, export/import JSON backups, and sync with your FB Group Share dashboard.
- Tabs automatically open active during posting so Facebook's React/Lexical editor renders reliably, preserves line breaks & blank lines, attaches photos, waits for confirmation, and lets you Stop immediately anytime.
`;

  return [
    { name: 'manifest.json', content: JSON.stringify(manifest, null, 2) },
    { name: 'background.js', content: backgroundJs },
    { name: 'content.js', content: contentJs },
    { name: 'popup.css', content: popupCss },
    { name: 'popup.html', content: popupHtml },
    { name: 'popup.js', content: popupJs },
    { name: 'dashboard.html', content: dashboardHtml },
    { name: 'dashboard.js', content: dashboardJs },
    { name: 'README.txt', content: readmeTxt },
    { name: 'icons/icon16.png', content: icons.icon16 },
    { name: 'icons/icon48.png', content: icons.icon48 },
    { name: 'icons/icon128.png', content: icons.icon128 },
  ];
}
