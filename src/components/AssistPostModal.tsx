import { useState } from 'react';
import { Check, CheckCircle2, Copy, ExternalLink, X } from 'lucide-react';
import { renderPostTemplate } from '../lib/automation';
import type { FacebookGroup, ScheduledPost } from '../types';

interface AssistPostModalProps {
  post: ScheduledPost | null;
  groups: FacebookGroup[];
  onClose: () => void;
  onMarkPosted: (postId: string, groupId: string) => Promise<void>;
}

export function AssistPostModal({
  post,
  groups,
  onClose,
  onMarkPosted,
}: AssistPostModalProps) {
  const [copiedGroupId, setCopiedGroupId] = useState<string | null>(null);
  const [markingGroupId, setMarkingGroupId] = useState<string | null>(null);
  const [markedKeys, setMarkedKeys] = useState<Record<string, boolean>>({});

  if (!post) return null;

  const targetGroups = post.targetGroupIds
    .map((id) => groups.find((g) => g.id === id))
    .filter((g): g is FacebookGroup => Boolean(g));

  const handleCopy = async (groupId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedGroupId(groupId);
      setTimeout(() => setCopiedGroupId(null), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleMark = async (groupId: string) => {
    setMarkingGroupId(groupId);
    try {
      await onMarkPosted(post.id, groupId);
      setMarkedKeys((prev) => ({ ...prev, [`${post.id}:${groupId}`]: true }));
    } finally {
      setMarkingGroupId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="assist-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
    >
      <div className="bg-[#0D1629] border border-[#253E6E] rounded-xl w-full max-w-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-[#182B4D]">
          <div>
            <h2
              id="assist-dialog-title"
              className="font-display text-base font-semibold text-white"
            >
              Assisted Post: {post.title}
            </h2>
            <p className="text-sm text-slate-400">
              No webhook URL required — copy the personalized text, open Facebook, and mark posted.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assisted post dialog"
            className="p-1.5 text-slate-400 hover:text-white rounded-md"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {targetGroups.length === 0 ? (
          <p className="text-sm text-slate-400">
            No active groups assigned to this post.
          </p>
        ) : (
          <div className="space-y-4">
            {targetGroups.map((group, idx) => {
              const rendered = renderPostTemplate(
                post.message,
                group,
                post.runCount + idx
              );
              const fullCopy = post.linkUrl
                ? `${rendered}\n\n${post.linkUrl}`
                : rendered;
              const isCopied = copiedGroupId === group.id;
              const isMarking = markingGroupId === group.id;
              const isMarked = Boolean(markedKeys[`${post.id}:${group.id}`]);

              return (
                <div
                  key={group.id}
                  className="p-4 border border-[#1E345D] rounded-lg space-y-3 bg-[#081020]"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        {group.name}
                      </h3>
                      <p className="text-xs text-slate-400 truncate max-w-md font-mono">
                        {group.url}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopy(group.id, fullCopy)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#162749] whitespace-nowrap shrink-0"
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 text-sky-400" />
                            <span>Copy Text</span>
                          </>
                        )}
                      </button>

                      <a
                        href={group.url}
                        target="_blank"
                        rel="noreferrer"
                        className="gaming-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Open Group</span>
                      </a>

                      <button
                        type="button"
                        onClick={() => handleMark(group.id)}
                        disabled={isMarking}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-950/50 border border-emerald-500/40 hover:bg-emerald-900/50 rounded-lg disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>
                          {isMarking ? 'Saving…' : isMarked ? 'Logged' : 'Mark Posted'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <p className="text-sm text-slate-200 whitespace-pre-wrap bg-[#050A14] border border-[#1E345D] rounded-md p-3 leading-relaxed">
                    {fullCopy}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#162749] whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
