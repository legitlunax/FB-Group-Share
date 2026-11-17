import { useState } from 'react';
import { Check, Copy, Download, Link2, Unlink, X } from 'lucide-react';
import type { MetaAuthStatus, WorkspaceSettings } from '../types';

interface ConnectionsModalProps {
  open: boolean;
  onClose: () => void;
  authStatus: MetaAuthStatus;
  settings: WorkspaceSettings;
  onConnectFacebook: () => Promise<void>;
  onDisconnectFacebook: () => Promise<void>;
  onUpdateSettings: (partial: Partial<WorkspaceSettings>) => Promise<void>;
  oauthError: string | null;
}

const SAMPLE_WEBHOOK_PAYLOAD = `{
  "event": "facebook_group.post_dispatch",
  "postId": "post_weekly_checkin",
  "group": {
    "name": "Indie Product Builders",
    "facebookGroupId": "84920174211904",
    "url": "https://www.facebook.com/groups/84920174211904"
  },
  "content": {
    "message": "Hello Indie Product Builders — what are you shipping?",
    "linkUrl": "https://example.com/thread",
    "imageUrl": null
  }
}`;

export function ConnectionsModal({
  open,
  onClose,
  authStatus,
  settings,
  onConnectFacebook,
  onDisconnectFacebook,
  onUpdateSettings,
  oauthError,
}: ConnectionsModalProps) {
  const [defaultWebhookUrl, setDefaultWebhookUrl] = useState(settings.defaultWebhookUrl);
  const [autoSchedulerEnabled, setAutoSchedulerEnabled] = useState(
    settings.autoSchedulerEnabled
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const browserCallbackUrl = `${window.location.origin}/auth/facebook/callback`;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onUpdateSettings({
        defaultWebhookUrl,
        autoSchedulerEnabled,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="connections-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
    >
      <div className="bg-[#0D1629] border border-[#253E6E] rounded-xl w-full max-w-2xl p-6 space-y-6 max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-[#182B4D]">
          <div>
            <h2
              id="connections-dialog-title"
              className="font-display text-base font-semibold text-white"
            >
              FB Group Share Connections &amp; Automation Bridge
            </h2>
            <p className="text-sm text-slate-400">
              Install the Chrome Extension, connect Meta OAuth, or route posts to Make.com, Zapier, or n8n.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connections dialog"
            className="p-1.5 text-slate-400 hover:text-white rounded-md"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Chrome Extension & Local XAMPP Setup (No Webhook URL Required) */}
        <section className="space-y-3 p-4 border border-blue-500/40 bg-[#0E1E3D]/70 rounded-lg">
          <div>
            <h3 className="text-sm font-semibold text-white">
              FB Group Share Chrome Extension &amp; Local XAMPP Setup
            </h3>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              Includes a complete Manifest V3 Chrome Extension (Quick Popup + Full Studio, Spintax, Image Upload, and human-like pacing) that runs inside your logged-in Chrome browser, plus a local XAMPP PHP bridge.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href="/api/downloads/chrome-extension.zip"
              download="fb-group-share-chrome-extension.zip"
              className="gaming-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download Chrome Extension (.zip)</span>
            </a>

            <a
              href="/api/downloads/xampp-php"
              download="index.php"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] hover:bg-[#162749] rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-sky-400" />
              <span>Download XAMPP PHP (index.php)</span>
            </a>
          </div>

          <ol className="text-xs text-slate-300 space-y-1 list-decimal list-inside">
            <li>
              <strong className="text-white">Chrome Extension:</strong> Unzip the ZIP, open{' '}
              <code className="font-mono text-sky-300">chrome://extensions</code>, enable <em>Developer mode</em>, and click <em>Load unpacked</em>.
            </li>
            <li>
              <strong className="text-white">XAMPP Localhost:</strong> Save{' '}
              <code className="font-mono text-sky-300">index.php</code> into{' '}
              <code className="font-mono text-sky-300">htdocs/fb-group-share/index.php</code> and open{' '}
              <code className="font-mono text-sky-300">http://localhost/fb-group-share/</code>.
            </li>
            <li>
              Set your group&apos;s Delivery Channel to <em>Local PC Runner / Assisted (No Webhook URL)</em>.
            </li>
          </ol>
        </section>

        {/* Meta OAuth Connection */}
        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 border border-[#1E345D] rounded-lg bg-[#081020]">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Meta / Facebook OAuth 2.0
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {authStatus.connected && authStatus.user
                  ? `Connected as ${authStatus.user.name}`
                  : authStatus.configured
                    ? 'App credentials detected. Click Connect to authorize in a popup.'
                    : 'Set META_APP_ID and META_APP_SECRET in Secrets to enable OAuth.'}
              </p>
            </div>

            {authStatus.connected ? (
              <button
                type="button"
                onClick={onDisconnectFacebook}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-lg hover:bg-rose-900/50 whitespace-nowrap shrink-0"
              >
                <Unlink className="h-3.5 w-3.5" />
                <span>Disconnect</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onConnectFacebook}
                className="gaming-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Connect Facebook</span>
              </button>
            )}
          </div>

          {oauthError && (
            <p
              role="alert"
              className="text-xs font-medium text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-lg p-3"
            >
              {oauthError}
            </p>
          )}

          <div className="p-4 border border-[#1E345D] bg-[#081020] rounded-lg space-y-2">
            <p className="text-xs font-medium text-slate-300">
              Valid OAuth Redirect URI (add to Meta App Login settings)
            </p>
            <div className="flex items-center justify-between gap-2 bg-[#050A14] border border-[#1E345D] rounded-md px-3 py-2">
              <code className="text-xs font-mono text-sky-300 truncate">
                {authStatus.callbackUrls.configuredAppUrl || browserCallbackUrl}
              </code>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    'callback',
                    authStatus.callbackUrls.configuredAppUrl || browserCallbackUrl
                  )
                }
                aria-label="Copy OAuth redirect URI"
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 hover:underline shrink-0 whitespace-nowrap"
              >
                {copiedKey === 'callback' ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Note: Meta deprecated direct third-party{' '}
              <code className="font-mono text-slate-300">publish_to_groups</code> on Graph API v19+. Without legacy Meta approval or a webhook URL, set groups to Local PC Runner / Assisted and use the Assist button or the pull queue endpoint below.
            </p>
          </div>

          <div className="p-4 border border-[#1E345D] rounded-lg space-y-2 bg-[#081020]">
            <p className="text-xs font-semibold text-white">
              No Webhook URL? Outbound Pull Queue Endpoint
            </p>
            <p className="text-xs text-slate-400 leading-relaxed">
              The extension or a PC runner can poll this endpoint outbound (no Make/Zapier URL or tunnel required), post in your logged-in browser, and report back to{' '}
              <code className="font-mono text-sky-300">/api/runner/ack</code>.
            </p>
            <div className="flex items-center justify-between gap-2 bg-[#050A14] border border-[#1E345D] rounded-md px-3 py-2">
              <code className="text-xs font-mono text-sky-300 truncate">
                {`${window.location.origin}/api/runner/due`}
              </code>
              <button
                type="button"
                onClick={() =>
                  copyText('runner_due', `${window.location.origin}/api/runner/due`)
                }
                aria-label="Copy pull queue endpoint URL"
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 hover:underline shrink-0 whitespace-nowrap"
              >
                {copiedKey === 'runner_due' ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>

        {/* Global Scheduler & Webhook Settings */}
        <form onSubmit={handleSaveSettings} className="space-y-4 pt-4 border-t border-[#182B4D]">
          <div>
            <label
              htmlFor="default-webhook"
              className="block text-xs font-medium text-slate-300 mb-1"
            >
              Default Fallback Webhook URL (optional)
            </label>
            <input
              id="default-webhook"
              type="url"
              value={defaultWebhookUrl}
              onChange={(e) => setDefaultWebhookUrl(e.target.value)}
              placeholder="https://hook.us1.make.com/..."
              className="w-full px-3 py-2 text-sm font-mono bg-[#081020] border border-[#1E345D] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSchedulerEnabled}
              onChange={(e) => setAutoSchedulerEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-[#2E4B80] bg-[#060B16] text-blue-500 focus:ring-blue-500"
            />
            <span>Run background scheduler automatically every 10 seconds</span>
          </label>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">
                Outgoing Webhook JSON Payload
              </span>
              <button
                type="button"
                onClick={() => copyText('payload', SAMPLE_WEBHOOK_PAYLOAD)}
                className="text-xs font-medium text-sky-400 hover:text-sky-300 hover:underline whitespace-nowrap"
              >
                {copiedKey === 'payload' ? 'Copied JSON' : 'Copy JSON'}
              </button>
            </div>
            <pre className="p-3 bg-[#050A14] border border-[#1E345D] text-sky-200 rounded-lg text-xs font-mono max-h-36 overflow-auto leading-relaxed">
              {SAMPLE_WEBHOOK_PAYLOAD}
            </pre>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#162749] whitespace-nowrap"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={saving}
              className="gaming-btn-primary px-4 py-2 text-sm font-semibold text-white rounded-lg disabled:opacity-60 whitespace-nowrap"
            >
              {saving ? 'Saving…' : 'Save Automation Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
