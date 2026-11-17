import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { DeliveryLog, LogStatus } from '../types';

interface DeliveryLogsProps {
  logs: DeliveryLog[];
  onRetryPost: (postId: string) => void;
  onClearLogs: () => void;
}

function LogStatusText({ status }: { status: LogStatus }) {
  switch (status) {
    case 'delivered':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>Delivered</span>
        </span>
      );
    case 'sandbox_ok':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>Sandbox Verified</span>
        </span>
      );
    case 'deferred_cooldown':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>Cooldown Deferred</span>
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Failed</span>
        </span>
      );
  }
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function DeliveryLogs({
  logs,
  onRetryPost,
  onClearLogs,
}: DeliveryLogsProps) {
  return (
    <section className="gaming-card rounded-xl overflow-hidden">
      <div className="p-5 border-b border-[#1E345D] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Execution &amp; Delivery History
          </h2>
          <p className="text-sm text-slate-400">
            Chronological log of every scheduled, recurring, and manual group dispatch.
          </p>
        </div>

        {logs.length > 0 && (
          <button
            type="button"
            onClick={onClearLogs}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#17284A] whitespace-nowrap shrink-0 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      {logs.length === 0 ? (
        <div className="px-6 py-16 text-center">
          <p className="text-sm font-medium text-white">No dispatches recorded yet</p>
          <p className="mt-1 text-sm text-slate-400">
            Once a scheduled or manual post runs, its rendered copy and response status will appear here.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1E345D] bg-[#081020] text-xs font-medium text-slate-400">
                <th className="py-3 px-4 whitespace-nowrap">Timestamp</th>
                <th className="py-3 px-4 whitespace-nowrap">Target Group</th>
                <th className="py-3 px-4 whitespace-nowrap">Channel</th>
                <th className="py-3 px-4">Rendered Copy &amp; Response</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Code</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182B4D] text-sm">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-[#111D35]/70 transition-colors">
                  <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-300 whitespace-nowrap">
                    {formatTimestamp(log.dispatchedAt)}
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-white">{log.groupName}</p>
                    <p className="text-xs text-slate-400 truncate max-w-[200px]">
                      {log.postTitle}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-300 whitespace-nowrap">
                    {log.deliveryMode === 'webhook'
                      ? 'Webhook Bridge'
                      : log.deliveryMode === 'graph_api'
                        ? 'Meta Graph API'
                        : log.deliveryMode === 'pull_runner'
                          ? 'Local PC Runner'
                          : 'Sandbox'}
                  </td>
                  <td className="py-3.5 px-4 max-w-md">
                    <p className="text-xs text-slate-200 line-clamp-2">
                      {log.renderedMessage}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      {log.responseSummary}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <LogStatusText status={log.status} />
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-sky-300 whitespace-nowrap">
                    {log.httpStatus ?? '—'}
                  </td>
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    {log.status === 'failed' && !log.postId.startsWith('test_') ? (
                      <button
                        type="button"
                        onClick={() => onRetryPost(log.postId)}
                        aria-label={`Retry '${log.postTitle}'`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-300 hover:bg-blue-600/20 rounded-md whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Retry</span>
                      </button>
                    ) : (
                      <span className="text-xs text-slate-500">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
