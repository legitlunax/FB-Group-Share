import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  PauseCircle,
  Play,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import {
  calculateWorkspaceMetrics,
  formatRecurrenceLabel,
} from '../lib/automation';
import type {
  DeliveryLog,
  FacebookGroup,
  PostStatus,
  ScheduledPost,
} from '../types';

interface OverviewQueueProps {
  groups: FacebookGroup[];
  posts: ScheduledPost[];
  logs: DeliveryLog[];
  busyPostId: string | null;
  runningDue: boolean;
  onPublishNow: (postId: string) => void;
  onAssistPost: (post: ScheduledPost) => void;
  onTogglePause: (post: ScheduledPost) => void;
  onDeletePost: (postId: string) => void;
  onEditPost: (post: ScheduledPost) => void;
  onRunDueNow: () => void;
  onGoCompose: () => void;
}

type QueueFilter = 'all' | 'scheduled' | 'recurring' | 'published' | 'failed';

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function StatusLabel({ status }: { status: PostStatus }) {
  switch (status) {
    case 'scheduled':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>Scheduled</span>
        </span>
      );
    case 'paused':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
          <PauseCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Paused</span>
        </span>
      );
    case 'published':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>Published</span>
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Needs Attention</span>
        </span>
      );
  }
}

export function OverviewQueue({
  groups,
  posts,
  logs,
  busyPostId,
  runningDue,
  onPublishNow,
  onAssistPost,
  onTogglePause,
  onDeletePost,
  onEditPost,
  onRunDueNow,
  onGoCompose,
}: OverviewQueueProps) {
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const metrics = useMemo(
    () => calculateWorkspaceMetrics(groups, posts, logs),
    [groups, posts, logs]
  );

  const groupMap = useMemo(() => {
    const map = new Map<string, FacebookGroup>();
    for (const g of groups) {
      map.set(g.id, g);
    }
    return map;
  }, [groups]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((post) => {
      if (filter === 'scheduled' && post.status !== 'scheduled') return false;
      if (filter === 'recurring' && post.recurrence === 'once') return false;
      if (filter === 'published' && post.status !== 'published') return false;
      if (filter === 'failed' && post.status !== 'failed') return false;

      if (!q) return true;
      const groupNames = post.targetGroupIds
        .map((id) => groupMap.get(id)?.name || '')
        .join(' ')
        .toLowerCase();
      return (
        post.title.toLowerCase().includes(q) ||
        post.message.toLowerCase().includes(q) ||
        groupNames.includes(q)
      );
    });
  }, [posts, filter, searchQuery, groupMap]);

  return (
    <div className="space-y-8">
      {/* Summary KPI strip */}
      <section aria-label="Workspace metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="gaming-card rounded-xl p-5 hover:border-[#2C4B84] transition-colors">
          <p className="text-xs font-medium text-slate-400">Active Groups</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
            {metrics.activeGroupsCount}
            <span className="text-sm font-normal text-sky-400/80">
              {' '}
              / {metrics.totalGroupsCount}
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-400">Enabled for automation</p>
        </div>

        <div className="gaming-card rounded-xl p-5 hover:border-[#2C4B84] transition-colors">
          <p className="text-xs font-medium text-slate-400">Queued Posts</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
            {metrics.scheduledCount}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {metrics.recurringCount} recurring rules active
          </p>
        </div>

        <div className="gaming-card rounded-xl p-5 hover:border-[#2C4B84] transition-colors">
          <p className="text-xs font-medium text-slate-400">Dispatches Sent</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
            {metrics.publishedDispatchesCount}
          </p>
          <p className="mt-1 text-xs text-slate-400">Recorded across all groups</p>
        </div>

        <div className="gaming-card rounded-xl p-5 hover:border-[#2C4B84] transition-colors">
          <p className="text-xs font-medium text-slate-400">Delivery Rate</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-sky-400">
            {metrics.successRatePercent}%
          </p>
          <p className="mt-1 text-xs text-slate-400">Completed without HTTP errors</p>
        </div>
      </section>

      {/* Queue controls */}
      <section className="gaming-card rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#1E345D] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-[#081020] border border-[#1E345D] rounded-lg max-w-full overflow-x-auto">
            {(
              [
                ['all', 'All'],
                ['scheduled', 'Scheduled'],
                ['recurring', 'Recurring'],
                ['published', 'Published'],
                ['failed', 'Failed'],
              ] as Array<[QueueFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === key
                    ? 'bg-blue-600 text-white shadow-[0_0_14px_rgba(37,99,235,0.35)]'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <label htmlFor="queue-search" className="sr-only">
                Search scheduled posts
              </label>
              <input
                id="queue-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search posts or groups..."
                className="w-full sm:w-64 pl-9 pr-3 py-2 text-sm bg-[#081020] border border-[#1E345D] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </div>

            <button
              type="button"
              onClick={onRunDueNow}
              disabled={runningDue}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#17284A] hover:border-blue-500/60 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-sky-400 ${runningDue ? 'animate-spin' : ''}`} />
              <span>Run Due Posts</span>
            </button>
          </div>
        </div>

        {/* Queue list */}
        {filteredPosts.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <p className="text-sm font-medium text-white">No posts match this view</p>
            <p className="mt-1 text-sm text-slate-400">
              Create a new scheduled or recurring post to start automating your Facebook Groups.
            </p>
            <button
              type="button"
              onClick={onGoCompose}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white gaming-btn-primary rounded-lg whitespace-nowrap"
            >
              <Send className="h-4 w-4" />
              <span>Compose Post</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#182B4D]">
            {filteredPosts.map((post) => {
              const targetNames = post.targetGroupIds
                .map((id) => groupMap.get(id)?.name)
                .filter(Boolean) as string[];
              const isBusy = busyPostId === post.id;

              return (
                <article
                  key={post.id}
                  className="p-5 hover:bg-[#111D35]/70 transition-colors flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h3 className="font-display text-base font-semibold text-white truncate">
                        {post.title}
                      </h3>
                      <StatusLabel status={post.status} />
                    </div>

                    <p className="text-sm text-slate-300 line-clamp-2 max-w-3xl">
                      {post.message}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                      <span className="font-mono tabular-nums text-sky-300">
                        Next: {formatDateTime(post.scheduledAt)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {formatRecurrenceLabel(post.recurrence, post.customIntervalHours)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {targetNames.length}{' '}
                        {targetNames.length === 1 ? 'group' : 'groups'}
                        {targetNames.length > 0 ? ` (${targetNames.join(', ')})` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {post.runCount} {post.runCount === 1 ? 'run' : 'runs'}
                      </span>
                    </div>

                    {post.lastError && (
                      <p className="text-xs text-rose-400">
                        Last delivery note: {post.lastError}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAssistPost(post)}
                      aria-label={`Assist posting '${post.title}'`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] hover:bg-[#17284A] hover:border-blue-500/60 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Assist</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onPublishNow(post.id)}
                      disabled={isBusy}
                      aria-label={`Publish '${post.title}' now`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white gaming-btn-primary rounded-lg disabled:opacity-60 whitespace-nowrap shrink-0 transition-all"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{isBusy ? 'Sending…' : 'Publish Now'}</span>
                    </button>

                    {post.status !== 'published' && (
                      <button
                        type="button"
                        onClick={() => onTogglePause(post)}
                        aria-label={
                          post.status === 'paused'
                            ? `Resume '${post.title}'`
                            : `Pause '${post.title}'`
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] hover:bg-[#17284A] rounded-lg whitespace-nowrap shrink-0 transition-colors"
                      >
                        {post.status === 'paused' ? (
                          <>
                            <Play className="h-3.5 w-3.5" />
                            <span>Resume</span>
                          </>
                        ) : (
                          <>
                            <PauseCircle className="h-3.5 w-3.5" />
                            <span>Pause</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onEditPost(post)}
                      aria-label={`Edit '${post.title}'`}
                      className="px-3 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] hover:bg-[#17284A] rounded-lg whitespace-nowrap shrink-0 transition-colors"
                    >
                      Edit
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeletePost(post.id)}
                      aria-label={`Delete '${post.title}'`}
                      className="p-2 text-slate-400 hover:text-rose-400 bg-[#111E38] border border-[#253E6E] hover:border-rose-500/50 rounded-lg shrink-0 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
