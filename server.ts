import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import {
  buildPullRunnerJobs,
  computeNextRunAt,
  evaluateCooldownStatus,
  findDuePosts,
  parseFacebookGroupInput,
  renderPostTemplate,
  validatePostDraft,
} from './src/lib/automation.ts';
import {
  buildZipArchive,
  generateChromeExtensionFiles,
  generatePngIcon,
  generatePromoPng440x280,
  generateXamppPhpFile,
} from './src/lib/extensions.ts';
import type {
  DeliveryLog,
  DeliveryMode,
  FacebookGroup,
  MetaAuthStatus,
  PostDraftInput,
  ScheduledPost,
  WorkspacePayload,
  WorkspaceSettings,
} from './src/types.ts';

dotenv.config();

interface OAuthSessionRecord {
  accessToken: string;
  expiresAt: string | null;
  user: {
    id: string;
    name: string;
    pictureUrl: string;
  };
}

interface PersistedStore {
  groups: FacebookGroup[];
  posts: ScheduledPost[];
  logs: DeliveryLog[];
  settings: WorkspaceSettings;
  oauthSession: OAuthSessionRecord | null;
}

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

const oauthStates = new Map<string, number>();

function createInitialStore(): PersistedStore {
  const now = Date.now();
  const plusHours = (hours: number) => new Date(now + hours * 3600 * 1000).toISOString();
  const minusHours = (hours: number) => new Date(now - hours * 3600 * 1000).toISOString();

  return {
    groups: [
      {
        id: 'grp_makers_hub',
        name: 'Indie Product Builders & Founders',
        facebookGroupId: '84920174211904',
        url: 'https://www.facebook.com/groups/84920174211904',
        category: 'SaaS & Founders',
        memberCount: 18420,
        deliveryMode: 'sandbox',
        webhookUrl: '',
        graphAccessToken: '',
        cooldownHours: 12,
        enabled: true,
        lastPostedAt: minusHours(16),
        createdAt: minusHours(120),
      },
      {
        id: 'grp_local_studio',
        name: 'Creative Studio & Design Operations',
        facebookGroupId: '51903827164509',
        url: 'https://www.facebook.com/groups/51903827164509',
        category: 'Design & Creative',
        memberCount: 9640,
        deliveryMode: 'sandbox',
        webhookUrl: '',
        graphAccessToken: '',
        cooldownHours: 24,
        enabled: true,
        lastPostedAt: minusHours(30),
        createdAt: minusHours(96),
      },
      {
        id: 'grp_growth_automation',
        name: 'B2B Community Growth Network',
        facebookGroupId: '30948172655120',
        url: 'https://www.facebook.com/groups/30948172655120',
        category: 'Marketing & Growth',
        memberCount: 24150,
        deliveryMode: 'sandbox',
        webhookUrl: '',
        graphAccessToken: '',
        cooldownHours: 24,
        enabled: true,
        lastPostedAt: null,
        createdAt: minusHours(72),
      },
    ],
    posts: [
      {
        id: 'post_weekly_checkin',
        title: 'Weekly Maker Progress Thread',
        message:
          '{Hey|Hello|Good morning} {group_name} — what are you shipping this week? Drop a screenshot or link below so the {group_category} crew can give feedback.',
        linkUrl: 'https://fbgroupshare.example.com/weekly-thread',
        imageUrl: '/src/assets/images/sample_community_workshop_1794544521500.jpg',
        targetGroupIds: ['grp_makers_hub', 'grp_local_studio'],
        scheduledAt: plusHours(3),
        recurrence: 'weekly',
        customIntervalHours: 168,
        status: 'scheduled',
        runCount: 4,
        lastRunAt: minusHours(165),
        lastError: null,
        createdAt: minusHours(240),
      },
      {
        id: 'post_workspace_desk',
        title: 'Q4 Automation Playbook Release',
        message:
          '{Quick heads-up|Sharing a fresh resource} for {group_name}: we compiled our checklist for keeping multi-group publishing consistent without hitting spam limits.',
        linkUrl: 'https://fbgroupshare.example.com/playbook',
        imageUrl: '/src/assets/images/sample_product_launch_1794544521162.jpg',
        targetGroupIds: ['grp_growth_automation'],
        scheduledAt: plusHours(8),
        recurrence: 'every_3_days',
        customIntervalHours: 72,
        status: 'scheduled',
        runCount: 1,
        lastRunAt: minusHours(64),
        lastError: null,
        createdAt: minusHours(70),
      },
      {
        id: 'post_past_office_hours',
        title: 'Community Office Hours Recap',
        message:
          'Thanks to everyone from {group_name} who joined yesterday’s teardown session. Notes and action items are live now.',
        linkUrl: '',
        imageUrl: '',
        targetGroupIds: ['grp_makers_hub'],
        scheduledAt: minusHours(16),
        recurrence: 'once',
        customIntervalHours: 24,
        status: 'published',
        runCount: 1,
        lastRunAt: minusHours(16),
        lastError: null,
        createdAt: minusHours(36),
      },
    ],
    logs: [
      {
        id: 'log_seed_1',
        postId: 'post_past_office_hours',
        postTitle: 'Community Office Hours Recap',
        groupId: 'grp_makers_hub',
        groupName: 'Indie Product Builders & Founders',
        deliveryMode: 'sandbox',
        renderedMessage:
          'Thanks to everyone from Indie Product Builders & Founders who joined yesterday’s teardown session. Notes and action items are live now.',
        status: 'sandbox_ok',
        httpStatus: 200,
        responseSummary: 'Sandbox dispatch completed (dry-run verified)',
        dispatchedAt: minusHours(16),
      },
      {
        id: 'log_seed_2',
        postId: 'post_workspace_desk',
        postTitle: 'Q4 Automation Playbook Release',
        groupId: 'grp_growth_automation',
        groupName: 'B2B Community Growth Network',
        deliveryMode: 'sandbox',
        renderedMessage:
          'Quick heads-up for B2B Community Growth Network: we compiled our checklist for keeping multi-group publishing consistent without hitting spam limits.',
        status: 'sandbox_ok',
        httpStatus: 200,
        responseSummary: 'Sandbox dispatch completed (dry-run verified)',
        dispatchedAt: minusHours(64),
      },
    ],
    settings: {
      defaultWebhookUrl: '',
      defaultCooldownHours: 12,
      timezoneLabel: 'Local Browser / UTC',
      autoSchedulerEnabled: true,
    },
    oauthSession: null,
  };
}

function readStore(): PersistedStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as PersistedStore;
    return {
      groups: parsed.groups ?? [],
      posts: parsed.posts ?? [],
      logs: parsed.logs ?? [],
      settings: parsed.settings ?? createInitialStore().settings,
      oauthSession: parsed.oauthSession ?? null,
    };
  } catch {
    const fallback = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(fallback, null, 2), 'utf-8');
    return fallback;
  }
}

function writeStore(store: PersistedStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function getCallbackUrls(): MetaAuthStatus['callbackUrls'] {
  const configuredBase = (process.env.APP_URL || '').replace(/\/+$/, '');
  const devBase = configuredBase || `http://localhost:${PORT}`;
  return {
    configuredAppUrl: configuredBase ? `${configuredBase}/auth/facebook/callback` : '',
    devCallbackUrl: `${devBase}/auth/facebook/callback`,
  };
}

function buildAuthStatus(store: PersistedStore): MetaAuthStatus {
  const configured = Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET);
  return {
    configured,
    connected: Boolean(store.oauthSession?.accessToken),
    user: store.oauthSession?.user ?? null,
    callbackUrls: getCallbackUrls(),
  };
}

function toWorkspacePayload(store: PersistedStore): WorkspacePayload {
  return {
    groups: store.groups,
    posts: store.posts,
    logs: store.logs,
    settings: store.settings,
    authStatus: buildAuthStatus(store),
  };
}

async function dispatchToGroup(
  store: PersistedStore,
  post: ScheduledPost,
  group: FacebookGroup,
  renderedMessage: string
): Promise<{
  status: DeliveryLog['status'];
  httpStatus: number | null;
  responseSummary: string;
}> {
  const mode: DeliveryMode = group.deliveryMode;

  if (mode === 'sandbox') {
    return {
      status: 'sandbox_ok',
      httpStatus: 200,
      responseSummary: 'Sandbox dispatch completed (dry-run verified)',
    };
  }

  if (mode === 'pull_runner') {
    return {
      status: 'sandbox_ok',
      httpStatus: 202,
      responseSummary: 'Queued for Local PC Runner (/api/runner/due) or Assist Post.',
    };
  }

  if (mode === 'webhook') {
    const targetUrl = (group.webhookUrl || store.settings.defaultWebhookUrl || '').trim();
    if (!targetUrl) {
      return {
        status: 'failed',
        httpStatus: null,
        responseSummary: 'Missing webhook URL on group and workspace default settings.',
      };
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          event: 'facebook_group.post_dispatch',
          postId: post.id,
          postTitle: post.title,
          dispatchedAt: new Date().toISOString(),
          group: {
            id: group.id,
            name: group.name,
            facebookGroupId: group.facebookGroupId,
            url: group.url,
          },
          content: {
            message: renderedMessage,
            linkUrl: post.linkUrl || null,
            imageUrl: post.imageUrl || null,
          },
        }),
      });
      clearTimeout(timeout);
      const bodyText = await response.text();
      if (!response.ok) {
        return {
          status: 'failed',
          httpStatus: response.status,
          responseSummary: `Webhook HTTP ${response.status}: ${bodyText.slice(0, 140) || 'Error response'}`,
        };
      }
      return {
        status: 'delivered',
        httpStatus: response.status,
        responseSummary: `Webhook HTTP ${response.status} accepted`,
      };
    } catch (err) {
      return {
        status: 'failed',
        httpStatus: null,
        responseSummary: `Webhook request failed: ${err instanceof Error ? err.message : 'Network error'}`,
      };
    }
  }

  // mode === 'graph_api'
  const token = (group.graphAccessToken || store.oauthSession?.accessToken || '').trim();
  if (!token) {
    return {
      status: 'failed',
      httpStatus: 401,
      responseSummary: 'No Meta Graph API token connected. Connect Facebook OAuth or add a group token.',
    };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const params = new URLSearchParams({
      message: renderedMessage,
      access_token: token,
    });
    if (post.linkUrl) {
      params.set('link', post.linkUrl);
    }

    const response = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(group.facebookGroupId)}/feed`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
        signal: controller.signal,
      }
    );
    clearTimeout(timeout);
    const data = (await response.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string; code?: number };
    };

    if (!response.ok || data.error) {
      return {
        status: 'failed',
        httpStatus: response.status,
        responseSummary:
          data.error?.message ||
          `Graph API returned HTTP ${response.status}. Verify permissions or switch group to Webhook Bridge.`,
      };
    }

    return {
      status: 'delivered',
      httpStatus: response.status,
      responseSummary: `Published to Meta Graph API (Post ID: ${data.id || 'ok'})`,
    };
  } catch (err) {
    return {
      status: 'failed',
      httpStatus: null,
      responseSummary: `Graph API request failed: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}

const inFlightDispatchPostIds = new Set<string>();
const claimedRunnerJobs = new Map<string, number>();
const recentlyAckedRunnerKeys = new Map<string, number>();
const RUNNER_CLAIM_TTL_MS = 5 * 60 * 1000;

function cleanupRunnerClaims(nowMs = Date.now()) {
  for (const [k, exp] of claimedRunnerJobs.entries()) {
    if (exp <= nowMs) claimedRunnerJobs.delete(k);
  }
  for (const [k, exp] of recentlyAckedRunnerKeys.entries()) {
    if (exp <= nowMs) recentlyAckedRunnerKeys.delete(k);
  }
}

async function executePostDispatch(
  postId: string,
  options: { bypassCooldown?: boolean } = {}
): Promise<{ store: PersistedStore; postLogs: DeliveryLog[] }> {
  if (inFlightDispatchPostIds.has(postId)) {
    return { store: readStore(), postLogs: [] };
  }
  inFlightDispatchPostIds.add(postId);
  try {
    const store = readStore();
    const postIndex = store.posts.findIndex((p) => p.id === postId);
    if (postIndex === -1) {
      throw new Error('Post not found.');
    }

  const post = store.posts[postIndex];
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const postLogs: DeliveryLog[] = [];
  let anyDelivered = false;
  let anyFailed = false;

  for (let i = 0; i < post.targetGroupIds.length; i += 1) {
    const groupId = post.targetGroupIds[i];
    const groupIndex = store.groups.findIndex((g) => g.id === groupId);
    if (groupIndex === -1) continue;

    const group = store.groups[groupIndex];
    if (!group.enabled) continue;

    const renderedMessage = renderPostTemplate(
      post.message,
      group,
      post.runCount + i
    );

    const cooldown = evaluateCooldownStatus(group, nowMs);
    if (!options.bypassCooldown && !cooldown.canPostNow) {
      const deferredLog: DeliveryLog = {
        id: `log_${crypto.randomUUID().slice(0, 8)}`,
        postId: post.id,
        postTitle: post.title || 'Untitled Post',
        groupId: group.id,
        groupName: group.name,
        deliveryMode: group.deliveryMode,
        renderedMessage,
        status: 'deferred_cooldown',
        httpStatus: null,
        responseSummary: `Skipped due to ${group.cooldownHours}h cooldown (${cooldown.remainingMinutes}m remaining).`,
        dispatchedAt: nowIso,
      };
      postLogs.push(deferredLog);
      store.logs.unshift(deferredLog);
      continue;
    }

    const result = await dispatchToGroup(store, post, group, renderedMessage);
    if (result.status === 'delivered' || result.status === 'sandbox_ok') {
      anyDelivered = true;
      store.groups[groupIndex] = {
        ...group,
        lastPostedAt: nowIso,
      };
    } else {
      anyFailed = true;
    }

    const entry: DeliveryLog = {
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      postId: post.id,
      postTitle: post.title || 'Untitled Post',
      groupId: group.id,
      groupName: group.name,
      deliveryMode: group.deliveryMode,
      renderedMessage,
      status: result.status,
      httpStatus: result.httpStatus,
      responseSummary: result.responseSummary,
      dispatchedAt: nowIso,
    };
    postLogs.push(entry);
    store.logs.unshift(entry);
  }

  // Keep audit logs bounded to latest 200 entries
  store.logs = store.logs.slice(0, 200);

  const nextRun = computeNextRunAt(
    post.scheduledAt || nowIso,
    post.recurrence,
    post.customIntervalHours
  );

  let nextStatus = post.status;
  let nextScheduledAt = post.scheduledAt;

  if (post.recurrence !== 'once' && nextRun) {
    // Advance recurring schedule until it is in the future
    let candidate = nextRun;
    while (Date.parse(candidate) <= nowMs) {
      const stepped = computeNextRunAt(candidate, post.recurrence, post.customIntervalHours);
      if (!stepped) break;
      candidate = stepped;
    }
    nextScheduledAt = candidate;
    nextStatus = 'scheduled';
  } else {
    nextStatus = anyFailed && !anyDelivered ? 'failed' : 'published';
  }

  const lastFailedLog = postLogs.find((l) => l.status === 'failed');

  store.posts[postIndex] = {
    ...post,
    scheduledAt: nextScheduledAt,
    status: nextStatus,
    runCount: post.runCount + (anyDelivered || anyFailed ? 1 : 0),
    lastRunAt: nowIso,
    lastError: lastFailedLog ? lastFailedLog.responseSummary : null,
  };

    writeStore(store);
    return { store, postLogs };
  } finally {
    inFlightDispatchPostIds.delete(postId);
  }
}

let schedulerRunning = false;

async function processDueScheduledPosts(): Promise<number> {
  if (schedulerRunning) return 0;
  schedulerRunning = true;
  let processed = 0;

  try {
    const store = readStore();
    if (!store.settings.autoSchedulerEnabled) {
      return 0;
    }
    const duePosts = findDuePosts(store.posts, Date.now());
    for (const duePost of duePosts) {
      const targetGroups = duePost.targetGroupIds
        .map((id) => store.groups.find((g) => g.id === id))
        .filter((g): g is FacebookGroup => Boolean(g && g.enabled));
      const allPullRunner =
        targetGroups.length > 0 &&
        targetGroups.every((g) => g.deliveryMode === 'pull_runner');
      if (allPullRunner) {
        // Leave due pull_runner posts scheduled until polled and acknowledged by local PC runner
        continue;
      }
      await executePostDispatch(duePost.id, { bypassCooldown: false });
      processed += 1;
    }
  } catch (err) {
    console.error('Scheduler tick error:', err);
  } finally {
    schedulerRunning = false;
  }

  return processed;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Workspace bootstrap endpoint (CORS enabled for optional Chrome Extension import)
  app.options('/api/workspace', (_req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
  });

  app.get('/api/workspace', (_req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const store = readStore();
    res.json(toWorkspacePayload(store));
  });

  // Groups CRUD
  app.post('/api/groups', (req: Request, res: Response) => {
    const body = req.body as Partial<FacebookGroup>;
    const name = (body.name || '').trim();
    const rawIdOrUrl = (body.facebookGroupId || body.url || '').trim();
    const parsedInput = parseFacebookGroupInput(body.url || rawIdOrUrl);
    const facebookGroupId = parsedInput.facebookGroupId;
    if (!name || !facebookGroupId) {
      res.status(400).json({ error: 'Group name and Facebook Group URL or ID are required.' });
      return;
    }

    const store = readStore();
    const newGroup: FacebookGroup = {
      id: `grp_${crypto.randomUUID().slice(0, 8)}`,
      name,
      facebookGroupId,
      url: (body.url || '').trim() || parsedInput.url,
      category: (body.category || 'Community').trim(),
      memberCount: Math.max(1, Number(body.memberCount) || 100),
      deliveryMode: body.deliveryMode || 'sandbox',
      webhookUrl: (body.webhookUrl || '').trim(),
      graphAccessToken: (body.graphAccessToken || '').trim(),
      cooldownHours: Math.max(0, Math.min(168, Number(body.cooldownHours ?? 12))),
      enabled: body.enabled ?? true,
      lastPostedAt: null,
      createdAt: new Date().toISOString(),
    };

    store.groups.unshift(newGroup);
    writeStore(store);
    res.status(201).json({ group: newGroup, workspace: toWorkspacePayload(store) });
  });

  app.patch('/api/groups/:id', (req: Request, res: Response) => {
    const store = readStore();
    const idx = store.groups.findIndex((g) => g.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }

    const current = store.groups[idx];
    const body = req.body as Partial<FacebookGroup>;
    const updated: FacebookGroup = {
      ...current,
      name: body.name !== undefined ? body.name.trim() : current.name,
      facebookGroupId:
        body.facebookGroupId !== undefined
          ? body.facebookGroupId.trim()
          : current.facebookGroupId,
      url: body.url !== undefined ? body.url.trim() : current.url,
      category: body.category !== undefined ? body.category.trim() : current.category,
      memberCount:
        body.memberCount !== undefined
          ? Math.max(1, Number(body.memberCount) || current.memberCount)
          : current.memberCount,
      deliveryMode: body.deliveryMode ?? current.deliveryMode,
      webhookUrl: body.webhookUrl !== undefined ? body.webhookUrl.trim() : current.webhookUrl,
      graphAccessToken:
        body.graphAccessToken !== undefined
          ? body.graphAccessToken.trim()
          : current.graphAccessToken,
      cooldownHours:
        body.cooldownHours !== undefined
          ? Math.max(0, Math.min(168, Number(body.cooldownHours)))
          : current.cooldownHours,
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : current.enabled,
    };

    store.groups[idx] = updated;
    writeStore(store);
    res.json({ group: updated, workspace: toWorkspacePayload(store) });
  });

  app.delete('/api/groups/:id', (req: Request, res: Response) => {
    const store = readStore();
    const exists = store.groups.some((g) => g.id === req.params.id);
    if (!exists) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }

    store.groups = store.groups.filter((g) => g.id !== req.params.id);
    store.posts = store.posts.map((post) => ({
      ...post,
      targetGroupIds: post.targetGroupIds.filter((gid) => gid !== req.params.id),
    }));
    writeStore(store);
    res.json({ workspace: toWorkspacePayload(store) });
  });

  app.post('/api/groups/:id/test-dispatch', async (req: Request, res: Response) => {
    const store = readStore();
    const group = store.groups.find((g) => g.id === req.params.id);
    if (!group) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }

    const dummyPost: ScheduledPost = {
      id: `test_${crypto.randomUUID().slice(0, 6)}`,
      title: 'Connection Test Dispatch',
      message: `Connection verification ping for {group_name}.`,
      linkUrl: '',
      imageUrl: '',
      targetGroupIds: [group.id],
      scheduledAt: new Date().toISOString(),
      recurrence: 'once',
      customIntervalHours: 24,
      status: 'published',
      runCount: 1,
      lastRunAt: new Date().toISOString(),
      lastError: null,
      createdAt: new Date().toISOString(),
    };

    const rendered = renderPostTemplate(dummyPost.message, group, 0);
    const result = await dispatchToGroup(store, dummyPost, group, rendered);
    const entry: DeliveryLog = {
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      postId: dummyPost.id,
      postTitle: dummyPost.title,
      groupId: group.id,
      groupName: group.name,
      deliveryMode: group.deliveryMode,
      renderedMessage: rendered,
      status: result.status,
      httpStatus: result.httpStatus,
      responseSummary: result.responseSummary,
      dispatchedAt: new Date().toISOString(),
    };

    store.logs.unshift(entry);
    store.logs = store.logs.slice(0, 200);
    writeStore(store);
    res.json({ result: entry, workspace: toWorkspacePayload(store) });
  });

  // Posts CRUD & Publishing
  app.post('/api/posts', async (req: Request, res: Response) => {
    const draft = req.body as PostDraftInput;
    const errors = validatePostDraft(draft);
    if (errors.length > 0) {
      res.status(400).json({ error: errors[0], errors });
      return;
    }

    const store = readStore();
    const nowIso = new Date().toISOString();
    const newPost: ScheduledPost = {
      id: `post_${crypto.randomUUID().slice(0, 8)}`,
      title: (draft.title || '').trim() || draft.message.trim().slice(0, 48),
      message: draft.message.trim(),
      linkUrl: (draft.linkUrl || '').trim(),
      imageUrl: (draft.imageUrl || '').trim(),
      targetGroupIds: draft.targetGroupIds,
      scheduledAt: draft.publishImmediately
        ? nowIso
        : new Date(draft.scheduledAt).toISOString(),
      recurrence: draft.recurrence || 'once',
      customIntervalHours: Math.max(1, Number(draft.customIntervalHours) || 24),
      status: 'scheduled',
      runCount: 0,
      lastRunAt: null,
      lastError: null,
      createdAt: nowIso,
    };

    store.posts.unshift(newPost);
    writeStore(store);

    if (draft.publishImmediately) {
      const outcome = await executePostDispatch(newPost.id, { bypassCooldown: true });
      res.status(201).json({
        postId: newPost.id,
        logs: outcome.postLogs,
        workspace: toWorkspacePayload(outcome.store),
      });
      return;
    }

    res.status(201).json({ post: newPost, workspace: toWorkspacePayload(store) });
  });

  app.patch('/api/posts/:id', (req: Request, res: Response) => {
    const store = readStore();
    const idx = store.posts.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Scheduled post not found.' });
      return;
    }

    const current = store.posts[idx];
    const body = req.body as Partial<ScheduledPost>;
    const updated: ScheduledPost = {
      ...current,
      title: body.title !== undefined ? body.title.trim() : current.title,
      message: body.message !== undefined ? body.message.trim() : current.message,
      linkUrl: body.linkUrl !== undefined ? body.linkUrl.trim() : current.linkUrl,
      imageUrl: body.imageUrl !== undefined ? body.imageUrl.trim() : current.imageUrl,
      targetGroupIds: body.targetGroupIds ?? current.targetGroupIds,
      scheduledAt: body.scheduledAt
        ? new Date(body.scheduledAt).toISOString()
        : current.scheduledAt,
      recurrence: body.recurrence ?? current.recurrence,
      customIntervalHours: body.customIntervalHours ?? current.customIntervalHours,
      status: body.status ?? current.status,
    };

    store.posts[idx] = updated;
    writeStore(store);
    res.json({ post: updated, workspace: toWorkspacePayload(store) });
  });

  app.delete('/api/posts/:id', (req: Request, res: Response) => {
    const store = readStore();
    const exists = store.posts.some((p) => p.id === req.params.id);
    if (!exists) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    store.posts = store.posts.filter((p) => p.id !== req.params.id);
    writeStore(store);
    res.json({ workspace: toWorkspacePayload(store) });
  });

  app.post('/api/posts/:id/publish-now', async (req: Request, res: Response) => {
    try {
      const outcome = await executePostDispatch(req.params.id, { bypassCooldown: true });
      res.json({
        logs: outcome.postLogs,
        workspace: toWorkspacePayload(outcome.store),
      });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Unable to publish post.',
      });
    }
  });

  // Allow Chrome Extension & local scripts to poll runner APIs cross-origin
  app.use('/api/runner', (req: Request, res: Response, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Pull-Mode Local Runner endpoints (no webhook URL or tunnel required)
  app.get('/api/runner/due', (req: Request, res: Response) => {
    const nowMs = Date.now();
    cleanupRunnerClaims(nowMs);
    const store = readStore();
    const shouldClaim = req.query.claim === '1' || req.query.claim === 'true';

    const allJobs = buildPullRunnerJobs(store.groups, store.posts, nowMs);
    const availableJobs = allJobs.filter((job) => {
      const key = `${job.postId}:${job.groupId}:${job.scheduledAt}`;
      return !claimedRunnerJobs.has(key) && !recentlyAckedRunnerKeys.has(key);
    });

    if (shouldClaim && availableJobs.length > 0) {
      const claimed = availableJobs[0];
      const key = `${claimed.postId}:${claimed.groupId}:${claimed.scheduledAt}`;
      claimedRunnerJobs.set(key, nowMs + RUNNER_CLAIM_TTL_MS);
      res.json({ jobs: [claimed] });
      return;
    }

    res.json({ jobs: availableJobs });
  });

  app.post('/api/runner/ack', (req: Request, res: Response) => {
    const { postId, groupId, ok = true, detail = '', scheduledAt } = req.body as {
      postId?: string;
      groupId?: string;
      ok?: boolean;
      detail?: string;
      scheduledAt?: string;
    };

    if (!postId || !groupId) {
      res.status(400).json({ error: 'postId and groupId are required.' });
      return;
    }

    const nowMs = Date.now();
    cleanupRunnerClaims(nowMs);

    const store = readStore();
    const postIdx = store.posts.findIndex((p) => p.id === postId);
    const groupIdx = store.groups.findIndex((g) => g.id === groupId);
    if (postIdx === -1 || groupIdx === -1) {
      res.status(404).json({ error: 'Post or group not found.' });
      return;
    }

    const post = store.posts[postIdx];
    const group = store.groups[groupIdx];
    const claimKey = `${postId}:${groupId}:${scheduledAt || post.scheduledAt}`;
    claimedRunnerJobs.delete(claimKey);

    if (ok && recentlyAckedRunnerKeys.has(claimKey)) {
      res.json({ ok: true, deduplicated: true, workspace: toWorkspacePayload(store) });
      return;
    }
    if (ok) {
      recentlyAckedRunnerKeys.set(claimKey, nowMs + 2 * 60 * 1000);
    }

    const nowIso = new Date().toISOString();
    const renderedMessage = renderPostTemplate(post.message, group, post.runCount);

    if (ok) {
      store.groups[groupIdx] = {
        ...group,
        lastPostedAt: nowIso,
      };
    }

    const logEntry: DeliveryLog = {
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      postId: post.id,
      postTitle: post.title || 'Untitled Post',
      groupId: group.id,
      groupName: group.name,
      deliveryMode: group.deliveryMode,
      renderedMessage,
      status: ok ? 'delivered' : 'failed',
      httpStatus: ok ? 200 : 500,
      responseSummary:
        detail.trim() ||
        (ok ? 'Confirmed published to Facebook Group' : 'Publish reported as failed'),
      dispatchedAt: nowIso,
    };
    store.logs.unshift(logEntry);
    store.logs = store.logs.slice(0, 200);

    let nextScheduledAt = post.scheduledAt;
    let nextStatus = post.status;
    if (ok) {
      const nextRun = computeNextRunAt(
        post.scheduledAt || nowIso,
        post.recurrence,
        post.customIntervalHours
      );
      if (post.recurrence !== 'once' && nextRun) {
        let candidate = nextRun;
        while (Date.parse(candidate) <= nowMs) {
          const stepped = computeNextRunAt(candidate, post.recurrence, post.customIntervalHours);
          if (!stepped) break;
          candidate = stepped;
        }
        nextScheduledAt = candidate;
        nextStatus = 'scheduled';
      } else {
        nextStatus = 'published';
      }
    } else {
      nextStatus = 'failed';
    }

    store.posts[postIdx] = {
      ...post,
      scheduledAt: nextScheduledAt,
      status: nextStatus,
      runCount: ok ? post.runCount + 1 : post.runCount,
      lastRunAt: nowIso,
      lastError: ok ? null : logEntry.responseSummary,
    };

    writeStore(store);
    res.json({ ok: true, log: logEntry, workspace: toWorkspacePayload(store) });
  });

  // Downloadable Chrome Extension (.zip) and XAMPP Local Bridge (index.php)
  const resolveOriginFromRequest = (req: Request): string => {
    const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (envUrl) return envUrl;
    const protoHeader = req.headers['x-forwarded-proto'];
    const proto =
      typeof protoHeader === 'string' && protoHeader.length > 0
        ? protoHeader.split(',')[0].trim()
        : req.protocol || 'http';
    const hostHeader = req.headers['x-forwarded-host'] || req.get('host');
    const host =
      typeof hostHeader === 'string' && hostHeader.length > 0
        ? hostHeader.split(',')[0].trim()
        : `localhost:${PORT}`;
    return `${proto}://${host}`;
  };

  app.get('/api/downloads/chrome-extension.zip', (req: Request, res: Response) => {
    const origin = resolveOriginFromRequest(req);
    const files = generateChromeExtensionFiles(origin);
    const zipBuffer = buildZipArchive(files);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="fb-group-share-chrome-extension.zip"'
    );
    res.send(zipBuffer);
  });

  app.get('/api/downloads/chrome-extension-files', (req: Request, res: Response) => {
    const origin = resolveOriginFromRequest(req);
    const files = generateChromeExtensionFiles(origin)
      .filter((f): f is { name: string; content: string } => typeof f.content === 'string')
      .map((f) => ({
        name: f.name,
        content: f.content,
        bytes: Buffer.byteLength(f.content, 'utf8'),
        lines: f.content.split('\n').length,
      }));
    res.json({ serverUrl: origin, files });
  });

  app.get('/api/downloads/xampp-php', (req: Request, res: Response) => {
    const origin = resolveOriginFromRequest(req);
    const phpSource = generateXamppPhpFile(origin);
    res.setHeader('Content-Type', 'application/x-httpd-php; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="index.php"');
    res.send(phpSource);
  });

  app.get('/api/downloads/store-icon-128.png', (_req: Request, res: Response) => {
    const png = generatePngIcon(128);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', 'attachment; filename="fb-group-share-icon-128.png"');
    res.send(Buffer.from(png));
  });

  app.get('/api/downloads/store-promo-440x280.png', (_req: Request, res: Response) => {
    const png = generatePromoPng440x280();
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', 'attachment; filename="fb-group-share-promo-440x280.png"');
    res.send(Buffer.from(png));
  });

  app.get('/privacy-policy', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Privacy Policy — FB Group Share Chrome Extension</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #060b16; color: #e2e8f0; margin: 0; padding: 32px 20px; line-height: 1.6; }
      main { max-width: 760px; margin: 0 auto; background: #0d1629; border: 1px solid #1e345d; border-radius: 12px; padding: 28px; }
      h1 { margin: 0 0 8px; color: #ffffff; font-size: 24px; }
      h2 { margin: 22px 0 8px; color: #60a5fa; font-size: 16px; }
      p, li { color: #cbd5e1; font-size: 14px; }
      .meta { color: #94a3b8; font-size: 13px; margin-bottom: 20px; }
      a { color: #38bdf8; }
    </style>
  </head>
  <body>
    <main>
      <h1>Privacy Policy — FB Group Share</h1>
      <p class="meta">Effective Date: November 13, 2026 · Manifest V3 Chrome Extension</p>
      <h2>1. Overview &amp; Single Purpose</h2>
      <p>FB Group Share is a productivity Chrome Extension designed to help users schedule, organize, and publish posts into Facebook Groups they manage or participate in using their own active Chrome session.</p>
      <h2>2. Data Stored Locally</h2>
      <p>All target Facebook Group URLs, post templates, schedules, attached images, pacing delays, and execution logs are stored exclusively on your device via Chrome's built-in <code>chrome.storage.local</code> API. FB Group Share does not collect, sell, rent, or transmit your personal data to advertising networks or third-party data brokers.</p>
      <h2>3. Facebook Session Access</h2>
      <p>FB Group Share executes DOM automation scripts strictly on <code>https://*.facebook.com/*</code> only when explicitly initiated by the user via the extension popup, Studio scheduler, or joined-groups import action. It does not read Facebook passwords or access websites outside <code>facebook.com</code>.</p>
      <h2>4. Optional Workspace Sync</h2>
      <p>If you explicitly enable optional cloud sync and provide a server URL in Settings, the extension communicates solely with that user-configured server URL to fetch scheduled jobs and record delivery confirmations.</p>
      <h2>5. Contact &amp; Deletion</h2>
      <p>You can delete all locally stored extension data at any time by clearing extension storage or uninstalling FB Group Share from <code>chrome://extensions</code>.</p>
      <p><a href="/">Return to FB Group Share</a></p>
    </main>
  </body>
</html>`);
  });

  // Scheduler & Settings
  app.post('/api/scheduler/run-due', async (_req: Request, res: Response) => {
    const processedCount = await processDueScheduledPosts();
    const store = readStore();
    res.json({ processedCount, workspace: toWorkspacePayload(store) });
  });

  app.patch('/api/settings', (req: Request, res: Response) => {
    const store = readStore();
    const body = req.body as Partial<WorkspaceSettings>;
    store.settings = {
      defaultWebhookUrl:
        body.defaultWebhookUrl !== undefined
          ? body.defaultWebhookUrl.trim()
          : store.settings.defaultWebhookUrl,
      defaultCooldownHours:
        body.defaultCooldownHours !== undefined
          ? Math.max(0, Math.min(168, Number(body.defaultCooldownHours)))
          : store.settings.defaultCooldownHours,
      timezoneLabel:
        body.timezoneLabel !== undefined
          ? body.timezoneLabel.trim()
          : store.settings.timezoneLabel,
      autoSchedulerEnabled:
        body.autoSchedulerEnabled !== undefined
          ? Boolean(body.autoSchedulerEnabled)
          : store.settings.autoSchedulerEnabled,
    };
    writeStore(store);
    res.json({ workspace: toWorkspacePayload(store) });
  });

  app.delete('/api/logs', (_req: Request, res: Response) => {
    const store = readStore();
    store.logs = [];
    writeStore(store);
    res.json({ workspace: toWorkspacePayload(store) });
  });

  // Meta / Facebook 3P OAuth Routes (following AI Studio iframe OAuth guidelines)
  app.get('/api/auth/facebook/status', (_req: Request, res: Response) => {
    const store = readStore();
    res.json(buildAuthStatus(store));
  });

  app.get('/api/auth/facebook/url', (_req: Request, res: Response) => {
    const clientId = process.env.META_APP_ID;
    const clientSecret = process.env.META_APP_SECRET;
    if (!clientId || !clientSecret) {
      res.status(400).json({
        error:
          'Meta App credentials (META_APP_ID and META_APP_SECRET) are not configured in environment secrets yet.',
        callbackUrls: getCallbackUrls(),
      });
      return;
    }

    const baseUrl = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
    const redirectUri = `${baseUrl}/auth/facebook/callback`;
    const state = crypto.randomBytes(16).toString('hex');
    oauthStates.set(state, Date.now());

    // Prune stale states older than 15 minutes
    for (const [key, created] of oauthStates.entries()) {
      if (Date.now() - created > 15 * 60 * 1000) {
        oauthStates.delete(key);
      }
    }

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      response_type: 'code',
      scope: 'public_profile,pages_show_list,pages_manage_posts',
    });

    res.json({ url: `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}` });
  });

  const handleFacebookCallback = async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const errorMsg =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';

    if (errorMsg || !code) {
      res.status(400).send(`
        <html>
          <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
            <h3>Facebook Authorization Cancelled</h3>
            <p>${errorMsg || 'Authorization code missing from callback.'}</p>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'OAUTH_AUTH_ERROR', message: ${JSON.stringify(errorMsg || 'Authorization cancelled')} }, '*');
                setTimeout(() => window.close(), 1200);
              }
            </script>
          </body>
        </html>
      `);
      return;
    }

    if (!state || !oauthStates.has(state)) {
      res.status(400).send('Invalid or expired OAuth state parameter.');
      return;
    }
    oauthStates.delete(state);

    try {
      const clientId = process.env.META_APP_ID!;
      const clientSecret = process.env.META_APP_SECRET!;
      const baseUrl = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
      const redirectUri = `${baseUrl}/auth/facebook/callback`;

      const tokenParams = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        client_secret: clientSecret,
        code,
      });

      const tokenRes = await fetch(
        `https://graph.facebook.com/v21.0/oauth/access_token?${tokenParams.toString()}`
      );
      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        expires_in?: number;
        error?: { message?: string };
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        throw new Error(tokenJson.error?.message || 'Failed to exchange OAuth code.');
      }

      const meRes = await fetch(
        `https://graph.facebook.com/v21.0/me?fields=id,name,picture&access_token=${encodeURIComponent(
          tokenJson.access_token
        )}`
      );
      const meJson = (await meRes.json()) as {
        id?: string;
        name?: string;
        picture?: { data?: { url?: string } };
      };

      const store = readStore();
      store.oauthSession = {
        accessToken: tokenJson.access_token,
        expiresAt: tokenJson.expires_in
          ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
          : null,
        user: {
          id: meJson.id || 'unknown',
          name: meJson.name || 'Facebook User',
          pictureUrl: meJson.picture?.data?.url || '',
        },
      };
      writeStore(store);

      // Required iframe-compatible cookie flags
      res.cookie('grouprelay_meta_connected', '1', {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });

      res.send(`
        <html>
          <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
            <p>Facebook connected successfully. Closing window…</p>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS' }, '*');
                window.close();
              } else {
                window.location.href = '/';
              }
            </script>
          </body>
        </html>
      `);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OAuth token exchange failed.';
      res.status(500).send(`
        <html>
          <body style="font-family: system-ui, sans-serif; padding: 24px; color: #b91c1c;">
            <h3>Connection Failed</h3>
            <p>${msg}</p>
          </body>
        </html>
      `);
    }
  };

  app.get(['/auth/facebook/callback', '/auth/facebook/callback/'], handleFacebookCallback);

  app.post('/api/auth/facebook/disconnect', (_req: Request, res: Response) => {
    const store = readStore();
    store.oauthSession = null;
    writeStore(store);
    res.clearCookie('grouprelay_meta_connected', {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
    });
    res.json({ workspace: toWorkspacePayload(store) });
  });

  // Mount Vite dev middleware or serve production dist
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Background automated scheduler tick (every 10 seconds)
  setInterval(() => {
    void processDueScheduledPosts();
  }, 10000);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FB Group Share server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FB Group Share server:', err);
  process.exit(1);
});
