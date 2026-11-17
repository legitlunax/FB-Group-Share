import type {
  DeliveryLog,
  FacebookGroup,
  PostDraftInput,
  RecurrenceCadence,
  ScheduledPost,
  WorkspaceMetrics,
} from '../types';

/**
 * Resolves variable tokens ({group_name}, {group_category}, {member_count})
 * and spintax expressions ({Hi|Hello|Hey}) cleanly.
 * When variantIndex is supplied, spintax picks deterministically by modulo.
 */
export function renderPostTemplate(
  template: string,
  group: Pick<FacebookGroup, 'name' | 'category' | 'memberCount'>,
  variantIndex?: number
): string {
  const withTokens = template
    .replaceAll('{group_name}', group.name)
    .replaceAll('{group_category}', group.category || 'Community')
    .replaceAll('{member_count}', group.memberCount.toLocaleString('en-US'));

  // Resolve spintax blocks like {Hello|Hi there|Hey folks} while ignoring unknown single tokens
  return withTokens.replace(/\{([^{}|]+\|[^{}]+)\}/g, (_match, choicesRaw: string) => {
    const choices = choicesRaw
      .split('|')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (choices.length === 0) return '';
    const idx =
      typeof variantIndex === 'number'
        ? Math.abs(Math.floor(variantIndex)) % choices.length
        : Math.floor(Math.random() * choices.length);
    return choices[idx];
  });
}

/**
 * Computes the next scheduled ISO timestamp for recurring posts.
 * Returns null for one-time posts ('once').
 */
export function computeNextRunAt(
  currentIso: string,
  recurrence: RecurrenceCadence,
  customIntervalHours = 24
): string | null {
  if (recurrence === 'once') {
    return null;
  }

  const baseMs = Date.parse(currentIso);
  if (Number.isNaN(baseMs)) {
    return null;
  }

  let intervalHours = 24;
  switch (recurrence) {
    case 'daily':
      intervalHours = 24;
      break;
    case 'every_3_days':
      intervalHours = 72;
      break;
    case 'weekly':
      intervalHours = 168;
      break;
    case 'custom_hours':
      intervalHours = Math.max(1, Math.min(720, Math.round(customIntervalHours || 24)));
      break;
  }

  const nextMs = baseMs + intervalHours * 60 * 60 * 1000;
  return new Date(nextMs).toISOString();
}

/**
 * Checks whether a group is outside its minimum anti-spam cooldown window.
 */
export function evaluateCooldownStatus(
  group: Pick<FacebookGroup, 'cooldownHours' | 'lastPostedAt'>,
  nowMs: number = Date.now()
): { canPostNow: boolean; remainingMinutes: number } {
  if (!group.lastPostedAt || group.cooldownHours <= 0) {
    return { canPostNow: true, remainingMinutes: 0 };
  }

  const lastMs = Date.parse(group.lastPostedAt);
  if (Number.isNaN(lastMs)) {
    return { canPostNow: true, remainingMinutes: 0 };
  }

  const cooldownMs = group.cooldownHours * 60 * 60 * 1000;
  const elapsedMs = nowMs - lastMs;
  if (elapsedMs >= cooldownMs) {
    return { canPostNow: true, remainingMinutes: 0 };
  }

  const remainingMinutes = Math.ceil((cooldownMs - elapsedMs) / 60000);
  return { canPostNow: false, remainingMinutes };
}

/**
 * Returns scheduled posts whose scheduledAt timestamp is <= nowMs, sorted oldest-due first.
 */
export function findDuePosts(
  posts: ScheduledPost[],
  nowMs: number = Date.now()
): ScheduledPost[] {
  return posts
    .filter((post) => {
      if (post.status !== 'scheduled') return false;
      const dueMs = Date.parse(post.scheduledAt);
      return !Number.isNaN(dueMs) && dueMs <= nowMs;
    })
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
}

/**
 * Validates a post draft before scheduling or immediate publish.
 */
export function validatePostDraft(draft: PostDraftInput): string[] {
  const errors: string[] = [];

  if (!draft.message || draft.message.trim().length < 3) {
    errors.push('Post message must be at least 3 characters.');
  }

  if (!Array.isArray(draft.targetGroupIds) || draft.targetGroupIds.length === 0) {
    errors.push('Select at least one target Facebook Group.');
  }

  if (!draft.publishImmediately) {
    const parsed = Date.parse(draft.scheduledAt);
    if (!draft.scheduledAt || Number.isNaN(parsed)) {
      errors.push('Provide a valid scheduled date and time.');
    }
  }

  if (draft.linkUrl && draft.linkUrl.trim().length > 0) {
    try {
      const url = new URL(draft.linkUrl.trim());
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        errors.push('Attachment link URL must start with http:// or https://.');
      }
    } catch {
      errors.push('Attachment link URL is not a valid URL.');
    }
  }

  if (draft.recurrence === 'custom_hours') {
    if (!Number.isFinite(draft.customIntervalHours) || draft.customIntervalHours < 1) {
      errors.push('Custom repeat interval must be at least 1 hour.');
    }
  }

  return errors;
}

/**
 * Computes workspace summary KPIs for the Overview header.
 */
export function calculateWorkspaceMetrics(
  groups: FacebookGroup[],
  posts: ScheduledPost[],
  logs: DeliveryLog[]
): WorkspaceMetrics {
  const activeGroupsCount = groups.filter((g) => g.enabled).length;
  const scheduledCount = posts.filter((p) => p.status === 'scheduled').length;
  const recurringCount = posts.filter(
    (p) => p.status === 'scheduled' && p.recurrence !== 'once'
  ).length;

  const attemptedLogs = logs.filter((l) => l.status !== 'deferred_cooldown');
  const successfulLogs = attemptedLogs.filter(
    (l) => l.status === 'delivered' || l.status === 'sandbox_ok'
  );
  const successRatePercent =
    attemptedLogs.length === 0
      ? 100
      : Math.round((successfulLogs.length / attemptedLogs.length) * 100);

  return {
    activeGroupsCount,
    totalGroupsCount: groups.length,
    scheduledCount,
    recurringCount,
    publishedDispatchesCount: successfulLogs.length,
    successRatePercent,
  };
}

/**
 * Formats a human-readable recurrence label.
 */
export function formatRecurrenceLabel(
  recurrence: RecurrenceCadence,
  customIntervalHours: number
): string {
  switch (recurrence) {
    case 'once':
      return 'One-time';
    case 'daily':
      return 'Every 24h';
    case 'every_3_days':
      return 'Every 3 days';
    case 'weekly':
      return 'Weekly';
    case 'custom_hours':
      return `Every ${customIntervalHours}h`;
  }
}

export interface ParsedFacebookGroupInput {
  facebookGroupId: string;
  url: string;
  isNumericId: boolean;
  suggestedName: string;
}

/**
 * Extracts the Facebook Group ID or slug and a clean URL from mobile, mbasic,
 * desktop Facebook URLs (e.g. https://m.facebook.com/groups/posteatuservidordemuonlineinternacional/),
 * or raw group IDs/slugs.
 */
export function parseFacebookGroupInput(rawInput: string): ParsedFacebookGroupInput {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      facebookGroupId: '',
      url: '',
      isNumericId: false,
      suggestedName: '',
    };
  }

  let candidateUrl = trimmed;
  if (!/^https?:\/\//i.test(candidateUrl) && /facebook\.com\//i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  let facebookGroupId = trimmed;
  let cleanUrl = '';

  try {
    const parsed = new URL(candidateUrl);
    const match = parsed.pathname.match(/\/groups\/([^/?#]+)/i);
    if (match && match[1]) {
      facebookGroupId = decodeURIComponent(match[1]).replace(/\/+$/, '');
      const host = parsed.hostname || 'www.facebook.com';
      cleanUrl = `https://${host}/groups/${encodeURIComponent(facebookGroupId)}/`;
    }
  } catch {
    // Raw slug or numeric ID supplied directly
    facebookGroupId = trimmed.replace(/^\/+|\/+$/g, '');
    cleanUrl = `https://www.facebook.com/groups/${encodeURIComponent(facebookGroupId)}/`;
  }

  if (!cleanUrl) {
    cleanUrl = `https://www.facebook.com/groups/${encodeURIComponent(facebookGroupId)}/`;
  }

  const isNumericId = /^\d+$/.test(facebookGroupId);
  const suggestedName = isNumericId
    ? ''
    : facebookGroupId
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());

  return {
    facebookGroupId,
    url: cleanUrl,
    isNumericId,
    suggestedName,
  };
}

export interface PullRunnerJob {
  postId: string;
  postTitle: string;
  groupId: string;
  groupName: string;
  facebookGroupId: string;
  groupUrl: string;
  renderedMessage: string;
  linkUrl: string;
  imageUrl: string;
  scheduledAt: string;
}

/**
 * Returns due scheduled jobs targeting enabled pull_runner groups whose cooldown allows posting.
 */
export function buildPullRunnerJobs(
  groups: FacebookGroup[],
  posts: ScheduledPost[],
  nowMs: number = Date.now()
): PullRunnerJob[] {
  const groupMap = new Map<string, FacebookGroup>();
  for (const g of groups) {
    groupMap.set(g.id, g);
  }

  const duePosts = findDuePosts(posts, nowMs);
  const jobs: PullRunnerJob[] = [];

  for (const post of duePosts) {
    for (let i = 0; i < post.targetGroupIds.length; i += 1) {
      const group = groupMap.get(post.targetGroupIds[i]);
      if (!group || !group.enabled || group.deliveryMode !== 'pull_runner') {
        continue;
      }
      const cooldown = evaluateCooldownStatus(group, nowMs);
      if (!cooldown.canPostNow) {
        continue;
      }
      jobs.push({
        postId: post.id,
        postTitle: post.title,
        groupId: group.id,
        groupName: group.name,
        facebookGroupId: group.facebookGroupId,
        groupUrl: group.url,
        renderedMessage: renderPostTemplate(post.message, group, post.runCount + i),
        linkUrl: post.linkUrl,
        imageUrl: post.imageUrl,
        scheduledAt: post.scheduledAt,
      });
    }
  }

  return jobs;
}


