export type DeliveryMode = 'webhook' | 'graph_api' | 'pull_runner' | 'sandbox';

export type RecurrenceCadence =
  | 'once'
  | 'daily'
  | 'every_3_days'
  | 'weekly'
  | 'custom_hours';

export type PostStatus = 'scheduled' | 'paused' | 'published' | 'failed';

export type LogStatus = 'delivered' | 'sandbox_ok' | 'failed' | 'deferred_cooldown';

export interface FacebookGroup {
  id: string;
  name: string;
  facebookGroupId: string;
  url: string;
  category: string;
  memberCount: number;
  deliveryMode: DeliveryMode;
  webhookUrl: string;
  graphAccessToken: string;
  cooldownHours: number;
  enabled: boolean;
  lastPostedAt: string | null;
  createdAt: string;
}

export interface ScheduledPost {
  id: string;
  title: string;
  message: string;
  linkUrl: string;
  imageUrl: string;
  targetGroupIds: string[];
  scheduledAt: string;
  recurrence: RecurrenceCadence;
  customIntervalHours: number;
  status: PostStatus;
  runCount: number;
  lastRunAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface DeliveryLog {
  id: string;
  postId: string;
  postTitle: string;
  groupId: string;
  groupName: string;
  deliveryMode: DeliveryMode;
  renderedMessage: string;
  status: LogStatus;
  httpStatus: number | null;
  responseSummary: string;
  dispatchedAt: string;
}

export interface WorkspaceSettings {
  defaultWebhookUrl: string;
  defaultCooldownHours: number;
  timezoneLabel: string;
  autoSchedulerEnabled: boolean;
}

export interface MetaAuthStatus {
  configured: boolean;
  connected: boolean;
  user: {
    id: string;
    name: string;
    pictureUrl: string;
  } | null;
  callbackUrls: {
    configuredAppUrl: string;
    devCallbackUrl: string;
  };
}

export interface WorkspacePayload {
  groups: FacebookGroup[];
  posts: ScheduledPost[];
  logs: DeliveryLog[];
  settings: WorkspaceSettings;
  authStatus: MetaAuthStatus;
}

export interface PostDraftInput {
  title: string;
  message: string;
  linkUrl: string;
  imageUrl: string;
  targetGroupIds: string[];
  scheduledAt: string;
  recurrence: RecurrenceCadence;
  customIntervalHours: number;
  publishImmediately?: boolean;
}

export interface WorkspaceMetrics {
  activeGroupsCount: number;
  totalGroupsCount: number;
  scheduledCount: number;
  recurringCount: number;
  publishedDispatchesCount: number;
  successRatePercent: number;
}
