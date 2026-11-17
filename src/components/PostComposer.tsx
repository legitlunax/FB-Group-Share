import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  ExternalLink,
  Image as ImageIcon,
  Send,
  Shuffle,
} from 'lucide-react';
import {
  evaluateCooldownStatus,
  renderPostTemplate,
  validatePostDraft,
} from '../lib/automation';
import type {
  FacebookGroup,
  PostDraftInput,
  RecurrenceCadence,
  ScheduledPost,
} from '../types';

interface PostComposerProps {
  groups: FacebookGroup[];
  editingPost: ScheduledPost | null;
  saving: boolean;
  onSavePost: (draft: PostDraftInput, editingId?: string) => Promise<void>;
  onCancelEdit: () => void;
  onGoToGroups: () => void;
}

const PRESET_IMAGES = [
  {
    label: 'None',
    url: '',
  },
  {
    label: 'Workspace Desk',
    url: '/src/assets/images/sample_product_launch_1794544521162.jpg',
  },
  {
    label: 'Community Workshop',
    url: '/src/assets/images/sample_community_workshop_1794544521500.jpg',
  },
];

function toLocalDatetimeInputValue(iso?: string): string {
  const date = iso ? new Date(iso) : new Date(Date.now() + 2 * 3600 * 1000);
  if (Number.isNaN(date.getTime())) {
    return toLocalDatetimeInputValue();
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

const INPUT_CLASS =
  'w-full px-3.5 py-2 text-sm bg-[#081020] border border-[#1E345D] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500';

export function PostComposer({
  groups,
  editingPost,
  saving,
  onSavePost,
  onCancelEdit,
  onGoToGroups,
}: PostComposerProps) {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [targetGroupIds, setTargetGroupIds] = useState<string[]>([]);
  const [scheduleMode, setScheduleMode] = useState<'schedule' | 'now'>('schedule');
  const [scheduledLocal, setScheduledLocal] = useState(() =>
    toLocalDatetimeInputValue()
  );
  const [recurrence, setRecurrence] = useState<RecurrenceCadence>('once');
  const [customIntervalHours, setCustomIntervalHours] = useState(24);
  const [previewVariantIdx, setPreviewVariantIdx] = useState(0);
  const [previewImgFailed, setPreviewImgFailed] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);

  useEffect(() => {
    if (editingPost) {
      setTitle(editingPost.title);
      setMessage(editingPost.message);
      setLinkUrl(editingPost.linkUrl);
      setImageUrl(editingPost.imageUrl);
      setTargetGroupIds(editingPost.targetGroupIds);
      setScheduleMode('schedule');
      setScheduledLocal(toLocalDatetimeInputValue(editingPost.scheduledAt));
      setRecurrence(editingPost.recurrence);
      setCustomIntervalHours(editingPost.customIntervalHours || 24);
      setFormErrors([]);
    } else {
      setTitle('');
      setMessage('');
      setLinkUrl('');
      setImageUrl('');
      setTargetGroupIds(groups.filter((g) => g.enabled).slice(0, 1).map((g) => g.id));
      setScheduleMode('schedule');
      setScheduledLocal(toLocalDatetimeInputValue());
      setRecurrence('once');
      setCustomIntervalHours(24);
      setFormErrors([]);
    }
  }, [editingPost, groups]);

  useEffect(() => {
    setPreviewImgFailed(false);
  }, [imageUrl]);

  const toggleGroup = (id: string) => {
    setTargetGroupIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectAllActive = () => {
    const enabledIds = groups.filter((g) => g.enabled).map((g) => g.id);
    setTargetGroupIds(enabledIds);
  };

  const insertToken = (token: string) => {
    setMessage((prev) => (prev ? `${prev} ${token}` : token));
  };

  const previewGroup = useMemo(() => {
    return (
      groups.find((g) => targetGroupIds.includes(g.id)) ||
      groups[0] || {
        name: 'Your Facebook Group',
        category: 'Community',
        memberCount: 1200,
      }
    );
  }, [groups, targetGroupIds]);

  const renderedPreview = useMemo(() => {
    if (!message.trim()) {
      return 'Write your post copy on the left to preview how {group_name} and spintax variations render for members.';
    }
    return renderPostTemplate(message, previewGroup, previewVariantIdx);
  }, [message, previewGroup, previewVariantIdx]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const isoSchedule = scheduledLocal ? new Date(scheduledLocal).toISOString() : '';
    const draft: PostDraftInput = {
      title: title.trim(),
      message,
      linkUrl,
      imageUrl,
      targetGroupIds,
      scheduledAt: isoSchedule,
      recurrence: scheduleMode === 'now' ? 'once' : recurrence,
      customIntervalHours,
      publishImmediately: scheduleMode === 'now',
    };

    const errors = validatePostDraft(draft);
    if (errors.length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors([]);
    await onSavePost(draft, editingPost?.id);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Post form */}
      <form
        onSubmit={handleSubmit}
        className="xl:col-span-7 gaming-card rounded-xl p-6 space-y-6"
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#182B4D]">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              {editingPost ? `Edit Post: ${editingPost.title}` : 'Compose Group Post'}
            </h2>
            <p className="text-sm text-slate-400">
              Personalize each group automatically with template tokens and cadence rules.
            </p>
          </div>
          {editingPost && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#162749] whitespace-nowrap shrink-0"
            >
              Cancel Edit
            </button>
          )}
        </div>

        {formErrors.length > 0 && (
          <div
            role="alert"
            className="p-4 bg-rose-950/50 border border-rose-500/40 rounded-lg space-y-1"
          >
            {formErrors.map((err) => (
              <p key={err} className="text-xs font-medium text-rose-300 flex items-center gap-2">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>{err}</span>
              </p>
            ))}
          </div>
        )}

        {/* Title */}
        <div>
          <label htmlFor="post-title" className="block text-xs font-medium text-slate-300 mb-1.5">
            Campaign Label (internal)
          </label>
          <input
            id="post-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Weekly Founder Showcase Thread"
            className={INPUT_CLASS}
          />
        </div>

        {/* Target Groups */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-slate-300">
              Target Facebook Groups ({targetGroupIds.length} selected)
            </span>
            <div className="flex items-center gap-3">
              {groups.length > 0 && (
                <button
                  type="button"
                  onClick={selectAllActive}
                  className="text-xs font-medium text-sky-400 hover:text-sky-300 hover:underline whitespace-nowrap"
                >
                  Select all enabled
                </button>
              )}
              <button
                type="button"
                onClick={onGoToGroups}
                className="text-xs font-medium text-slate-400 hover:text-white whitespace-nowrap"
              >
                Manage groups
              </button>
            </div>
          </div>

          {groups.length === 0 ? (
            <div className="p-4 border border-[#1E345D] rounded-lg bg-[#081020] text-sm text-slate-300">
              No Facebook Groups added yet.{' '}
              <button
                type="button"
                onClick={onGoToGroups}
                className="text-sky-400 font-medium hover:underline"
              >
                Add your first group
              </button>
              .
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {groups.map((group) => {
                const selected = targetGroupIds.includes(group.id);
                const cooldown = evaluateCooldownStatus(group);
                return (
                  <label
                    key={group.id}
                    className={`flex items-start gap-2.5 p-3 border rounded-lg cursor-pointer transition-colors ${
                      selected
                        ? 'border-blue-500 bg-blue-600/15'
                        : 'border-[#1E345D] bg-[#081020] hover:border-[#2C4A84]'
                    } ${!group.enabled ? 'opacity-55' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      disabled={!group.enabled}
                      onChange={() => toggleGroup(group.id)}
                      className="mt-0.5 h-4 w-4 rounded border-[#2E4B80] bg-[#060B16] text-blue-500 focus:ring-blue-500"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-slate-100 truncate">
                        {group.name}
                      </span>
                      <span className="block text-xs text-slate-400 truncate">
                        {group.deliveryMode === 'webhook'
                          ? 'Webhook Bridge'
                          : group.deliveryMode === 'graph_api'
                            ? 'Meta Graph API'
                            : group.deliveryMode === 'pull_runner'
                              ? 'Local PC Runner'
                              : 'Sandbox'}
                        {' · '}
                        <span className="tabular-nums">
                          {group.memberCount.toLocaleString()} members
                        </span>
                      </span>
                      {!cooldown.canPostNow && (
                        <span className="block text-xs text-amber-400 mt-0.5">
                          Cooldown active ({cooldown.remainingMinutes}m left)
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Message body */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <label htmlFor="post-message" className="text-xs font-medium text-slate-300">
              Post Copy
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => insertToken('{group_name}')}
                className="px-2 py-1 text-xs font-mono text-sky-300 bg-[#132240] border border-[#253E6E] hover:bg-[#192D54] rounded transition-colors whitespace-nowrap"
              >
                +{'{group_name}'}
              </button>
              <button
                type="button"
                onClick={() => insertToken('{group_category}')}
                className="px-2 py-1 text-xs font-mono text-sky-300 bg-[#132240] border border-[#253E6E] hover:bg-[#192D54] rounded transition-colors whitespace-nowrap"
              >
                +{'{group_category}'}
              </button>
              <button
                type="button"
                onClick={() => insertToken('{Hey|Hello|Good morning}')}
                className="px-2 py-1 text-xs font-mono text-sky-300 bg-[#132240] border border-[#253E6E] hover:bg-[#192D54] rounded transition-colors whitespace-nowrap"
              >
                +Spintax
              </button>
            </div>
          </div>
          <textarea
            id="post-message"
            rows={5}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write your Facebook Group post. Use {group_name} or {Hi|Hello|Hey} to vary copy automatically across groups..."
            className="w-full px-3.5 py-2.5 text-sm bg-[#081020] border border-[#1E345D] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          />
          <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
            <span>Supports multi-line formatting, spintax rotation &amp; per-group variables</span>
            <span className="font-mono tabular-nums text-sky-400">{message.length} chars</span>
          </div>
        </div>

        {/* Link & Image */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="post-link" className="block text-xs font-medium text-slate-300 mb-1.5">
              Attachment Link URL (optional)
            </label>
            <input
              id="post-link"
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://yoursite.com/resource"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor="post-image" className="block text-xs font-medium text-slate-300 mb-1.5">
              Media Image URL or Preset
            </label>
            <input
              id="post-image"
              type="text"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="/src/assets/images/... or https://..."
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400">Sample Media:</span>
          {PRESET_IMAGES.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => setImageUrl(preset.url)}
              className={`px-2.5 py-1 text-xs rounded border transition-colors whitespace-nowrap shrink-0 ${
                imageUrl === preset.url
                  ? 'border-blue-500 bg-blue-600/20 text-sky-300 font-medium'
                  : 'border-[#1E345D] bg-[#081020] text-slate-300 hover:bg-[#111E38]'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Scheduling & Recurrence */}
        <div className="pt-4 border-t border-[#182B4D] space-y-4">
          <div className="flex items-center gap-1 p-1 bg-[#081020] border border-[#1E345D] rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setScheduleMode('schedule')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                scheduleMode === 'schedule'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Schedule Automation
            </button>
            {!editingPost && (
              <button
                type="button"
                onClick={() => setScheduleMode('now')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  scheduleMode === 'now'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Publish Immediately
              </button>
            )}
          </div>

          {scheduleMode === 'schedule' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="scheduled-at"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Next Run Date &amp; Time
                </label>
                <input
                  id="scheduled-at"
                  type="datetime-local"
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#081020] border border-[#1E345D] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              <div>
                <label
                  htmlFor="recurrence-rule"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Repeat Cadence
                </label>
                <select
                  id="recurrence-rule"
                  value={recurrence}
                  onChange={(e) => setRecurrence(e.target.value as RecurrenceCadence)}
                  className="w-full px-3 py-2 text-sm bg-[#081020] border border-[#1E345D] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                >
                  <option value="once">One-time post</option>
                  <option value="daily">Every 24 hours</option>
                  <option value="every_3_days">Every 3 days</option>
                  <option value="weekly">Weekly</option>
                  <option value="custom_hours">Custom interval (hours)</option>
                </select>
              </div>

              {recurrence === 'custom_hours' && (
                <div>
                  <label
                    htmlFor="custom-hours"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Interval (Hours)
                  </label>
                  <input
                    id="custom-hours"
                    type="number"
                    min={1}
                    max={720}
                    value={customIntervalHours}
                    onChange={(e) => setCustomIntervalHours(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#081020] border border-[#1E345D] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="pt-2 flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={saving}
            className="gaming-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white rounded-lg disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {scheduleMode === 'now' ? (
              <>
                <Send className="h-4 w-4" />
                <span>{saving ? 'Dispatching…' : 'Dispatch to Selected Groups'}</span>
              </>
            ) : (
              <>
                {editingPost ? <Check className="h-4 w-4" /> : <Calendar className="h-4 w-4" />}
                <span>
                  {saving
                    ? 'Saving…'
                    : editingPost
                      ? 'Save Schedule Changes'
                      : 'Schedule Group Post'}
                </span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Right: Live Facebook Group Card Preview */}
      <aside className="xl:col-span-5 gaming-card rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#182B4D]">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Live Facebook Group Preview
            </h3>
            <p className="text-xs text-slate-400">
              Previewing for {previewGroup.name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPreviewVariantIdx((v) => v + 1)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#162749] whitespace-nowrap shrink-0"
          >
            <Shuffle className="h-3.5 w-3.5 text-sky-400" />
            <span>Cycle Spintax</span>
          </button>
        </div>

        {/* Simulated Facebook post surface */}
        <div className="border border-[#1E345D] rounded-lg bg-[#081020] overflow-hidden">
          <div className="p-4 flex items-center gap-3">
            <img
              src="/src/assets/images/avatar_community_manager_1794544520488.jpg"
              alt="Post author avatar"
              referrerPolicy="no-referrer"
              className="h-10 w-10 rounded-full object-cover border border-[#253E6E] shrink-0"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">
                Operations Desk
              </p>
              <p className="text-xs text-slate-400 truncate">
                {previewGroup.name} · Scheduled Post
              </p>
            </div>
          </div>

          <div className="px-4 pb-3">
            <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
              {renderedPreview}
            </p>
          </div>

          {imageUrl && (
            <div className="border-t border-[#1E345D] bg-[#050A14]">
              {!previewImgFailed ? (
                <img
                  src={imageUrl}
                  alt="Post attachment preview"
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewImgFailed(true)}
                  className="w-full h-52 object-cover"
                />
              ) : (
                <div className="h-40 flex flex-col items-center justify-center text-slate-400 gap-2 p-4">
                  <ImageIcon className="h-6 w-6 text-slate-500" />
                  <p className="text-xs text-center">
                    Image preview unavailable for this URL. Webhook/Graph payload will still include it.
                  </p>
                </div>
              )}
            </div>
          )}

          {linkUrl.trim() && (
            <div className="p-3 bg-[#0D1629] border-t border-[#1E345D] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-sky-400 truncate">
                  {(() => {
                    try {
                      return new URL(linkUrl.trim()).hostname;
                    } catch {
                      return 'Attached Link';
                    }
                  })()}
                </p>
                <p className="text-xs font-medium text-slate-200 truncate">
                  {linkUrl.trim()}
                </p>
              </div>
              <ExternalLink className="h-4 w-4 text-slate-400 shrink-0" />
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
