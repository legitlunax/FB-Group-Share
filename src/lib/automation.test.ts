import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPullRunnerJobs,
  calculateWorkspaceMetrics,
  computeNextRunAt,
  evaluateCooldownStatus,
  findDuePosts,
  parseFacebookGroupInput,
  renderPostTemplate,
  validatePostDraft,
} from './automation';
import type { DeliveryLog, FacebookGroup, ScheduledPost } from '../types';

test('parseFacebookGroupInput extracts slug and clean URL from m.facebook.com group links', () => {
  const mobile = parseFacebookGroupInput(
    'https://m.facebook.com/groups/posteatuservidordemuonlineinternacional/?ref=share'
  );
  assert.equal(mobile.facebookGroupId, 'posteatuservidordemuonlineinternacional');
  assert.equal(
    mobile.url,
    'https://m.facebook.com/groups/posteatuservidordemuonlineinternacional/'
  );
  assert.equal(mobile.isNumericId, false);

  const numeric = parseFacebookGroupInput('https://www.facebook.com/groups/84920174211904/permalink/999/');
  assert.equal(numeric.facebookGroupId, '84920174211904');
  assert.equal(numeric.url, 'https://www.facebook.com/groups/84920174211904/');
  assert.equal(numeric.isNumericId, true);
});

test('renderPostTemplate replaces tokens and resolves spintax deterministically', () => {
  const group = {
    name: 'Indie Makers Club',
    category: 'SaaS & Startups',
    memberCount: 14200,
  };

  const rendered = renderPostTemplate(
    '{Hey|Hello|Hi} {group_name} ({member_count} members in {group_category})!',
    group,
    1
  );

  assert.equal(rendered, 'Hello Indie Makers Club (14,200 members in SaaS & Startups)!');
});

test('computeNextRunAt advances ISO timestamps accurately for recurring schedules', () => {
  const start = '2026-11-12T10:00:00.000Z';

  assert.equal(computeNextRunAt(start, 'once'), null);
  assert.equal(computeNextRunAt(start, 'daily'), '2026-11-13T10:00:00.000Z');
  assert.equal(computeNextRunAt(start, 'every_3_days'), '2026-11-15T10:00:00.000Z');
  assert.equal(computeNextRunAt(start, 'weekly'), '2026-11-19T10:00:00.000Z');
  assert.equal(computeNextRunAt(start, 'custom_hours', 6), '2026-11-12T16:00:00.000Z');
});

test('evaluateCooldownStatus blocks posts inside cooldown window and unlocks afterward', () => {
  const baseMs = Date.parse('2026-11-12T12:00:00.000Z');
  const recentGroup = {
    cooldownHours: 4,
    lastPostedAt: '2026-11-12T10:30:00.000Z',
  };

  const blocked = evaluateCooldownStatus(recentGroup, baseMs);
  assert.equal(blocked.canPostNow, false);
  assert.equal(blocked.remainingMinutes, 150);

  const unlocked = evaluateCooldownStatus(
    recentGroup,
    Date.parse('2026-11-12T14:31:00.000Z')
  );
  assert.equal(unlocked.canPostNow, true);
  assert.equal(unlocked.remainingMinutes, 0);
});

test('findDuePosts returns only scheduled posts whose scheduledAt is <= now, sorted oldest first', () => {
  const nowMs = Date.parse('2026-11-12T12:00:00.000Z');
  const posts: ScheduledPost[] = [
    {
      id: 'p1',
      title: 'Later due',
      message: 'Msg 1',
      linkUrl: '',
      imageUrl: '',
      targetGroupIds: ['g1'],
      scheduledAt: '2026-11-12T11:30:00.000Z',
      recurrence: 'once',
      customIntervalHours: 24,
      status: 'scheduled',
      runCount: 0,
      lastRunAt: null,
      lastError: null,
      createdAt: '2026-11-12T08:00:00.000Z',
    },
    {
      id: 'p2',
      title: 'Earliest due',
      message: 'Msg 2',
      linkUrl: '',
      imageUrl: '',
      targetGroupIds: ['g1'],
      scheduledAt: '2026-11-12T09:00:00.000Z',
      recurrence: 'daily',
      customIntervalHours: 24,
      status: 'scheduled',
      runCount: 0,
      lastRunAt: null,
      lastError: null,
      createdAt: '2026-11-12T08:00:00.000Z',
    },
    {
      id: 'p3',
      title: 'Future',
      message: 'Msg 3',
      linkUrl: '',
      imageUrl: '',
      targetGroupIds: ['g1'],
      scheduledAt: '2026-11-12T15:00:00.000Z',
      recurrence: 'once',
      customIntervalHours: 24,
      status: 'scheduled',
      runCount: 0,
      lastRunAt: null,
      lastError: null,
      createdAt: '2026-11-12T08:00:00.000Z',
    },
    {
      id: 'p4',
      title: 'Paused due',
      message: 'Msg 4',
      linkUrl: '',
      imageUrl: '',
      targetGroupIds: ['g1'],
      scheduledAt: '2026-11-12T08:30:00.000Z',
      recurrence: 'once',
      customIntervalHours: 24,
      status: 'paused',
      runCount: 0,
      lastRunAt: null,
      lastError: null,
      createdAt: '2026-11-12T08:00:00.000Z',
    },
  ];

  const due = findDuePosts(posts, nowMs);
  assert.deepEqual(
    due.map((p) => p.id),
    ['p2', 'p1']
  );
});

test('validatePostDraft catches empty messages, missing groups, and malformed URLs', () => {
  const errors = validatePostDraft({
    title: '',
    message: 'Hi',
    linkUrl: 'not-a-url',
    imageUrl: '',
    targetGroupIds: [],
    scheduledAt: '',
    recurrence: 'once',
    customIntervalHours: 24,
    publishImmediately: false,
  });

  assert.equal(errors.length, 4);

  const validErrors = validatePostDraft({
    title: 'Weekly Update',
    message: 'Sharing our latest community notes with {group_name}.',
    linkUrl: 'https://example.com/notes',
    imageUrl: '',
    targetGroupIds: ['g1'],
    scheduledAt: '2026-11-13T10:00:00.000Z',
    recurrence: 'weekly',
    customIntervalHours: 24,
    publishImmediately: false,
  });

  assert.deepEqual(validErrors, []);
});

test('calculateWorkspaceMetrics computes counts and delivery rate accurately', () => {
  const groups: FacebookGroup[] = [
    {
      id: 'g1',
      name: 'Group One',
      facebookGroupId: '1001',
      url: 'https://facebook.com/groups/1001',
      category: 'Tech',
      memberCount: 1200,
      deliveryMode: 'sandbox',
      webhookUrl: '',
      graphAccessToken: '',
      cooldownHours: 12,
      enabled: true,
      lastPostedAt: null,
      createdAt: '2026-11-10T00:00:00.000Z',
    },
    {
      id: 'g2',
      name: 'Group Two',
      facebookGroupId: '1002',
      url: 'https://facebook.com/groups/1002',
      category: 'Design',
      memberCount: 800,
      deliveryMode: 'webhook',
      webhookUrl: 'https://hook.example.com',
      graphAccessToken: '',
      cooldownHours: 24,
      enabled: false,
      lastPostedAt: null,
      createdAt: '2026-11-10T00:00:00.000Z',
    },
  ];

  const posts: ScheduledPost[] = [
    {
      id: 'p1',
      title: 'Daily tip',
      message: 'Tip',
      linkUrl: '',
      imageUrl: '',
      targetGroupIds: ['g1'],
      scheduledAt: '2026-11-13T09:00:00.000Z',
      recurrence: 'daily',
      customIntervalHours: 24,
      status: 'scheduled',
      runCount: 2,
      lastRunAt: null,
      lastError: null,
      createdAt: '2026-11-10T00:00:00.000Z',
    },
  ];

  const logs: DeliveryLog[] = [
    {
      id: 'l1',
      postId: 'p1',
      postTitle: 'Daily tip',
      groupId: 'g1',
      groupName: 'Group One',
      deliveryMode: 'sandbox',
      renderedMessage: 'Tip',
      status: 'sandbox_ok',
      httpStatus: 200,
      responseSummary: 'Sandbox OK',
      dispatchedAt: '2026-11-12T09:00:00.000Z',
    },
    {
      id: 'l2',
      postId: 'p1',
      postTitle: 'Daily tip',
      groupId: 'g2',
      groupName: 'Group Two',
      deliveryMode: 'webhook',
      renderedMessage: 'Tip',
      status: 'failed',
      httpStatus: 500,
      responseSummary: 'Error',
      dispatchedAt: '2026-11-12T09:05:00.000Z',
    },
  ];

  const metrics = calculateWorkspaceMetrics(groups, posts, logs);
  assert.equal(metrics.activeGroupsCount, 1);
  assert.equal(metrics.totalGroupsCount, 2);
  assert.equal(metrics.scheduledCount, 1);
  assert.equal(metrics.recurringCount, 1);
  assert.equal(metrics.publishedDispatchesCount, 1);
  assert.equal(metrics.successRatePercent, 50);
});

test('buildPullRunnerJobs returns only due posts targeting enabled pull_runner groups outside cooldown', () => {
  const nowMs = Date.parse('2026-11-12T12:00:00.000Z');
  const groups: FacebookGroup[] = [
    {
      id: 'g_pull',
      name: 'MU Online Internacional',
      facebookGroupId: 'posteatuservidordemuonlineinternacional',
      url: 'https://m.facebook.com/groups/posteatuservidordemuonlineinternacional/',
      category: 'Gaming',
      memberCount: 1500,
      deliveryMode: 'pull_runner',
      webhookUrl: '',
      graphAccessToken: '',
      cooldownHours: 12,
      enabled: true,
      lastPostedAt: null,
      createdAt: '2026-11-10T00:00:00.000Z',
    },
    {
      id: 'g_sandbox',
      name: 'Sandbox Group',
      facebookGroupId: '1234',
      url: 'https://www.facebook.com/groups/1234/',
      category: 'Test',
      memberCount: 100,
      deliveryMode: 'sandbox',
      webhookUrl: '',
      graphAccessToken: '',
      cooldownHours: 12,
      enabled: true,
      lastPostedAt: null,
      createdAt: '2026-11-10T00:00:00.000Z',
    },
  ];

  const posts: ScheduledPost[] = [
    {
      id: 'p_due',
      title: 'Server Opening',
      message: 'Welcome to {group_name}!',
      linkUrl: '',
      imageUrl: '',
      targetGroupIds: ['g_pull', 'g_sandbox'],
      scheduledAt: '2026-11-12T11:00:00.000Z',
      recurrence: 'daily',
      customIntervalHours: 24,
      status: 'scheduled',
      runCount: 0,
      lastRunAt: null,
      lastError: null,
      createdAt: '2026-11-12T08:00:00.000Z',
    },
  ];

  const jobs = buildPullRunnerJobs(groups, posts, nowMs);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].groupId, 'g_pull');
  assert.equal(jobs[0].renderedMessage, 'Welcome to MU Online Internacional!');
});

test('generateChromeExtensionFiles and buildZipArchive produce complete valid MV3 ZIP package', async () => {
  const vm = await import('node:vm');
  const {
    buildZipArchive,
    generateChromeExtensionFiles,
    generatePromoPng440x280,
    generateXamppPhpFile,
  } = await import('./extensions');

  const files = generateChromeExtensionFiles('https://fbgroupshare.example.run.app/');
  const names = files.map((f) => f.name);
  assert.deepEqual(names, [
    'manifest.json',
    'background.js',
    'content.js',
    'popup.css',
    'popup.html',
    'popup.js',
    'dashboard.html',
    'dashboard.js',
    'README.txt',
    'icons/icon16.png',
    'icons/icon48.png',
    'icons/icon128.png',
  ]);

  const manifestFile = files.find((f) => f.name === 'manifest.json');
  const manifest = JSON.parse(String(manifestFile?.content));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'FB Group Share');
  assert.equal(manifest.short_name, 'FB Group Share');
  assert.equal(manifest.version, '2.3.0');
  assert.ok(String(manifest.description).length <= 132, 'CWS manifest description must be <= 132 chars');
  assert.equal(manifest.minimum_chrome_version, '116');
  assert.equal(manifest.homepage_url, 'https://fbgroupshare.example.run.app/privacy-policy');
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.content_scripts[0].js[0], 'content.js');
  assert.deepEqual(manifest.host_permissions, ['https://*.facebook.com/*']);
  assert.equal(manifest.permissions.includes('tabs'), false, 'CWS least-privilege must not include broad tabs permission');
  assert.ok(manifest.permissions.includes('activeTab'));
  assert.ok(manifest.permissions.includes('unlimitedStorage'));
  assert.equal(
    manifest.content_security_policy.extension_pages,
    "script-src 'self'; object-src 'self';"
  );

  // Verify every generated JS file parses with valid syntax
  for (const jsName of ['background.js', 'content.js', 'popup.js', 'dashboard.js']) {
    const file = files.find((f) => f.name === jsName);
    assert.ok(file, `Missing ${jsName}`);
    new vm.Script(String(file.content), { filename: jsName });
  }

  // Verify resilient selectors, multi-line preservation, image-before-text order, immediate Stop abort, multi-image attachment, deduplication, scraped groups, & active tab behavior
  const contentCode = String(files.find((f) => f.name === 'content.js')?.content);
  assert.ok(contentCode.includes('MutationObserver'));
  assert.ok(contentCode.includes('contenteditable="true"'));
  assert.ok(contentCode.includes('GR_SCRAPE_MY_GROUPS'));
  assert.ok(contentCode.includes('GR_ABORT_POST'));
  assert.ok(contentCode.includes('abortCurrentRun'));
  assert.ok(contentCode.includes('insertParagraph'));
  assert.ok(contentCode.includes('inspectEditorLines'));
  assert.ok(contentCode.includes('attachImagesIfPresent'));
  assert.ok(contentCode.includes('inspectComposerMedia'));
  assert.ok(contentCode.includes('hasNewMediaAttached'));
  assert.ok(contentCode.includes('detectSubmissionResult'));
  assert.ok(contentCode.includes('completedTabRunKeys'));
  assert.ok(contentCode.includes('executingPostInTab'));
  assert.ok(contentCode.includes('wasRunKeyAlreadySubmitted'));
  assert.ok(contentCode.includes('recordRunKeySubmitted'));
  assert.ok(contentCode.includes('GR_PING'));
  assert.ok(contentCode.includes('pending'));
  assert.equal(contentCode.includes('x1i10hfl'), false);

  const execStart = contentCode.indexOf('async function executeGroupPost');
  const execEnd = contentCode.indexOf('function extractCurrentGroupInfo');
  assert.ok(execStart > 0 && execEnd > execStart);
  const execBody = contentCode.slice(execStart, execEnd);
  const attachCallIdx = execBody.indexOf('attachImagesIfPresent(');
  const insertCallIdx = execBody.indexOf('insertMessageText(');
  const refreshIdx = execBody.indexOf('waitForCondition(findComposerEditor', attachCallIdx);
  assert.ok(attachCallIdx > 0 && insertCallIdx > attachCallIdx, 'Images must upload before text insertion');
  assert.ok(refreshIdx > attachCallIdx && refreshIdx < insertCallIdx, 'Editor must refresh after image upload before inserting text');

  const bgCode = String(files.find((f) => f.name === 'background.js')?.content);
  assert.ok(bgCode.includes('active: true'));
  assert.ok(bgCode.includes('IMPORT_JOINED_GROUPS'));
  assert.ok(bgCode.includes('https://www.facebook.com/groups/joins/?nav_source=tab'));
  assert.ok(bgCode.includes('fetchRemoteImageAsDataUrl'));
  assert.ok(bgCode.includes('stopRequestedInMemory'));
  assert.ok(bgCode.includes('triggerAbortWaiters'));
  assert.ok(bgCode.includes('GR_ABORT_POST'));
  assert.ok(bgCode.includes('GR_PING'));
  assert.ok(bgCode.includes('submittedRunKeys'));
  assert.ok(bgCode.includes('queueLaunchLock'));
  assert.ok(bgCode.includes('stopAllAutomationAndSchedules'));
  assert.ok(bgCode.includes('schedulerPaused'));
  assert.ok(bgCode.includes('recentDispatches'));
  assert.ok(bgCode.includes('completedGroupIds'));
  assert.ok(bgCode.includes('activeBatchPostIds'));
  assert.ok(bgCode.includes('/api/runner/due?claim=1'));

  const popupCode = String(files.find((f) => f.name === 'popup.js')?.content);
  assert.ok(popupCode.includes('Stop Scheduled'));
  assert.ok(popupCode.includes('hasScheduled'));
  assert.ok(popupCode.includes("status: 'queued'"));

  const dashCode = String(files.find((f) => f.name === 'dashboard.js')?.content);
  assert.ok(dashCode.includes('Stop Scheduled'));
  assert.ok(dashCode.includes('Pause'));
  assert.ok(dashCode.includes('Resume'));

  // Verify MV3 Content Security Policy compliance (no inline <script> code or onclick handlers)
  for (const htmlName of ['popup.html', 'dashboard.html']) {
    const htmlCode = String(files.find((f) => f.name === htmlName)?.content);
    assert.ok(htmlCode.includes('FB Group Share'), `${htmlName} should include FB Group Share branding`);
    assert.equal(/\bonclick=/i.test(htmlCode), false, `${htmlName} must not contain inline onclick`);
    assert.equal(/<script(?![^>]*\bsrc=)/i.test(htmlCode), false, `${htmlName} must not contain inline <script>`);
  }

  // Verify generated PNG icons have valid PNG header signature
  for (const iconName of ['icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png']) {
    const icon = files.find((f) => f.name === iconName);
    assert.ok(icon && icon.content instanceof Uint8Array);
    assert.deepEqual(Array.from((icon.content as Uint8Array).slice(0, 8)), [
      137, 80, 78, 71, 13, 10, 26, 10,
    ]);
  }

  // Verify 440x280 Chrome Web Store promo tile PNG signature and IHDR dimensions
  const promoPng = generatePromoPng440x280();
  assert.deepEqual(Array.from(promoPng.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  const promoView = new DataView(promoPng.buffer, promoPng.byteOffset, promoPng.byteLength);
  assert.equal(promoView.getUint32(16, false), 440);
  assert.equal(promoView.getUint32(20, false), 280);

  const zip = buildZipArchive(files);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.ok(zip.includes(Buffer.from('content.js', 'utf8')));
  assert.ok(zip.includes(Buffer.from('dashboard.html', 'utf8')));

  const php = generateXamppPhpFile('https://fbgroupshare.example.run.app/');
  assert.ok(php.startsWith('<?php'));
  assert.ok(php.includes('https://fbgroupshare.example.run.app'));
  assert.ok(php.includes('FB Group Share'));
  assert.ok(php.includes('/api/runner/due'));
  assert.ok(php.includes('/api/runner/ack'));
});


