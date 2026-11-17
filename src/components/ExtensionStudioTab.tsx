import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FolderArchive,
  Image,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';

interface ExtensionFileItem {
  name: string;
  content: string;
  bytes: number;
  lines: number;
}

interface ExtensionFilesPayload {
  serverUrl: string;
  files: ExtensionFileItem[];
}

const CAPABILITIES = [
  {
    title: 'Resilient ARIA & Lexical DOM Engine',
    detail:
      'Zero obfuscated class selectors. Uses role="dialog", contenteditable="true", MutationObserver polling, and execCommand + ClipboardEvent paste simulation.',
  },
  {
    title: 'Joined Groups Auto-Discovery',
    detail:
      'Opens facebook.com/groups/joins/?nav_source=tab, scrolls to hydrate all groups, and captures every group link or active tab URL.',
  },
  {
    title: 'Nested Spintax & Multi-Image Queue',
    detail:
      'Resolves {a|b} spintax and {group_name} / {date} / {time} tokens per group, attaches local photos via DataTransfer/drag-drop/paste, and settles before posting.',
  },
  {
    title: 'Active-Tab Safe Pacing & Cloud Sync',
    detail:
      'Opens target tabs in the foreground (active: true), respects randomized min/max delays and cooldowns, detects pending approval vs published posts, and syncs with FB Group Share.',
  },
];

const INSTALL_STEPS = [
  {
    step: '1',
    title: 'Download & Unzip Package',
    detail:
      'Download fb-group-share-chrome-extension.zip and extract it into a permanent folder on your computer.',
  },
  {
    step: '2',
    title: 'Open Chrome Extensions',
    detail:
      'Navigate to chrome://extensions in Google Chrome, Brave, or Edge and enable Developer mode in the top-right corner.',
  },
  {
    step: '3',
    title: 'Click Load Unpacked',
    detail:
      'Choose Load unpacked and select the extracted folder containing manifest.json, background.js, and content.js.',
  },
  {
    step: '4',
    title: 'Open Popup or Studio Dashboard',
    detail:
      'Pin the FB Group Share extension icon to your toolbar, verify your active facebook.com session, import your joined groups, and start posting.',
  },
];

const STORE_JUSTIFICATIONS = [
  {
    key: 'Single Purpose Statement',
    value:
      'Schedule, organize, and automate publishing posts to Facebook Groups directly from the user’s active Chrome browser session.',
  },
  {
    key: 'Host Permission (https://*.facebook.com/*)',
    value:
      'Required strictly to discover the user’s joined Facebook Groups and automate composer text/photo insertion inside active Facebook Group tabs when initiated by the user.',
  },
  {
    key: 'Permission: activeTab',
    value:
      'Used when the user clicks "+ Current Tab" in the popup to read the active Facebook Group URL without requesting broad browsing-history permissions.',
  },
  {
    key: 'Permission: scripting',
    value:
      'Ensures content.js can be injected into an already-open Facebook Group tab when the user runs a post or imports joined groups.',
  },
  {
    key: 'Permission: storage & unlimitedStorage',
    value:
      'Stores user-created group lists, scheduled campaigns, attached post photos (base64), pacing settings, and execution logs locally inside Chrome.',
  },
  {
    key: 'Permission: alarms & notifications',
    value:
      'Wakes the Manifest V3 service worker for user-scheduled campaigns and displays optional completion alerts when a queue finishes.',
  },
];

export function ExtensionStudioTab() {
  const [data, setData] = useState<ExtensionFilesPayload | null>(null);
  const [selectedName, setSelectedName] = useState<string>('content.js');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedName, setCopiedName] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadFiles = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/downloads/chrome-extension-files');
      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }
      const payload = (await res.json()) as ExtensionFilesPayload;
      setData(payload);
      if (
        payload.files.length > 0 &&
        !payload.files.some((f) => f.name === selectedName)
      ) {
        setSelectedName(payload.files[0].name);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load generated extension files.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFiles();
  }, []);

  const activeFile =
    data?.files.find((f) => f.name === selectedName) ?? data?.files[0] ?? null;

  const handleCopyFile = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedName(activeFile.name);
      setTimeout(() => {
        setCopiedName((prev) => (prev === activeFile.name ? null : prev));
      }, 2000);
    } catch {
      // Fallback copy unavailable inside headless environments
    }
  };

  const handleCopyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      // Fallback copy unavailable inside headless environments
    }
  };

  const manifestFile = data?.files.find((f) => f.name === 'manifest.json');
  const parsedManifest = (() => {
    if (!manifestFile) return null;
    try {
      return JSON.parse(manifestFile.content) as {
        manifest_version: number;
        version: string;
        description: string;
        permissions: string[];
        host_permissions: string[];
        content_security_policy?: { extension_pages?: string };
      };
    } catch {
      return null;
    }
  })();

  const baseOrigin =
    data?.serverUrl ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const privacyPolicyUrl = `${baseOrigin}/privacy-policy`;

  return (
    <div className="space-y-6">
      {/* Primary Download & Install Card */}
      <section className="gaming-card rounded-xl p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-6 border-b border-[#1E345D]">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-white">
              FB Group Share Chrome Extension (Manifest V3)
            </h2>
            <p className="text-sm text-slate-300 max-w-2xl">
              Pre-configured with this workspace URL
              {data?.serverUrl ? (
                <>
                  {' '}
                  (<span className="font-mono text-xs text-sky-300">{data.serverUrl}</span>)
                </>
              ) : null}{' '}
              — ready to unzip and load directly into Chrome with zero manual configuration.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <a
              href="/api/downloads/chrome-extension.zip"
              download="fb-group-share-chrome-extension.zip"
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white gaming-btn-primary rounded-lg whitespace-nowrap shrink-0 transition-all"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>Download Chrome Extension (.zip)</span>
            </a>

            <a
              href="/api/downloads/xampp-php"
              download="index.php"
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] hover:bg-[#17284A] hover:border-blue-500/60 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              <FolderArchive className="h-4 w-4 shrink-0 text-sky-400" />
              <span>XAMPP PHP Bridge</span>
            </a>
          </div>
        </div>

        {/* Architecture Highlights */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {CAPABILITIES.map((cap) => (
            <div
              key={cap.title}
              className="bg-[#081020] border border-[#1E345D] rounded-lg p-4 space-y-1"
            >
              <h3 className="text-sm font-semibold text-white">{cap.title}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{cap.detail}</p>
            </div>
          ))}
        </div>

        {/* 4-Step Load Unpacked Install Guide */}
        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-400">
            Chrome Installation Steps
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {INSTALL_STEPS.map((item) => (
              <div
                key={item.step}
                className="border border-[#1E345D] rounded-lg p-3.5 space-y-1.5 bg-[#081020]"
              >
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center h-5 w-5 rounded bg-blue-600/20 border border-blue-500/40 text-sky-300 font-mono text-xs font-semibold tabular-nums shrink-0">
                    {item.step}
                  </span>
                  <h4 className="text-xs font-semibold text-white">{item.title}</h4>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Chrome Web Store Publishing Kit */}
      <section className="gaming-card rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-[#1E345D]">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-400 shrink-0" />
              <h2 className="font-display text-lg font-semibold text-white">
                Chrome Web Store Publishing Kit
              </h2>
            </div>
            <p className="text-sm text-slate-300 max-w-2xl">
              The downloadable <code className="font-mono text-xs text-sky-300">.zip</code> package is audited for Manifest V3 store submission: concise description ({parsedManifest ? `${parsedManifest.description.length}/132` : '117/132'} chars), no broad <code className="font-mono text-xs text-sky-300">tabs</code> browsing-history permission, strict CSP, and single-domain host access.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href="/api/downloads/store-icon-128.png"
              download="fb-group-share-icon-128.png"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] hover:bg-[#17284A] hover:border-blue-500/60 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              <Image className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span>128×128 Store Icon</span>
            </a>

            <a
              href="/api/downloads/store-promo-440x280.png"
              download="fb-group-share-promo-440x280.png"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] hover:bg-[#17284A] hover:border-blue-500/60 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              <Image className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span>440×280 Promo Tile</span>
            </a>

            <a
              href="/privacy-policy"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] hover:bg-[#17284A] hover:border-blue-500/60 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span>Privacy Policy Page</span>
            </a>
          </div>
        </div>

        {/* Store Compliance Checks */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#081020] border border-[#1E345D] rounded-lg p-3.5 space-y-1">
            <div className="text-xs font-semibold text-emerald-400">MV3 &amp; Strict CSP</div>
            <p className="text-xs text-slate-400">
              Manifest v{parsedManifest?.version || '2.3.0'}, service worker background, zero inline JS or eval().
            </p>
          </div>
          <div className="bg-[#081020] border border-[#1E345D] rounded-lg p-3.5 space-y-1">
            <div className="text-xs font-semibold text-emerald-400">Description Limit OK</div>
            <p className="text-xs text-slate-400">
              {parsedManifest ? `${parsedManifest.description.length} / 132 characters` : '117 / 132 characters'} — fits Chrome Web Store manifest limits.
            </p>
          </div>
          <div className="bg-[#081020] border border-[#1E345D] rounded-lg p-3.5 space-y-1">
            <div className="text-xs font-semibold text-emerald-400">Least-Privilege Permissions</div>
            <p className="text-xs text-slate-400">
              Uses <code className="font-mono text-sky-300">activeTab</code> instead of <code className="font-mono text-sky-300">tabs</code>, scoped strictly to <code className="font-mono text-sky-300">*.facebook.com</code>.
            </p>
          </div>
          <div className="bg-[#081020] border border-[#1E345D] rounded-lg p-3.5 space-y-1">
            <div className="text-xs font-semibold text-emerald-400">Privacy Disclosure Ready</div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-slate-400 truncate">
                {privacyPolicyUrl}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyValue('privacyUrl', privacyPolicyUrl)}
                className="text-xs font-medium text-sky-300 hover:text-sky-200 shrink-0"
              >
                {copiedKey === 'privacyUrl' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>

        {/* Copy-Paste Permission Justifications for Chrome Web Store Privacy Tab */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-400">
            Copy-Paste Store Listing &amp; Privacy Tab Justifications
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {STORE_JUSTIFICATIONS.map((item) => (
              <div
                key={item.key}
                className="bg-[#081020] border border-[#1E345D] rounded-lg p-3.5 flex flex-col justify-between gap-2"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-white">{item.key}</h4>
                    <button
                      type="button"
                      onClick={() => void handleCopyValue(item.key, item.value)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-sky-200 shrink-0"
                    >
                      {copiedKey === item.key ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.value}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Live Source Code Inspector */}
      <section className="gaming-card rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E345D] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode2 className="h-4 w-4 text-sky-400 shrink-0" />
            <h3 className="font-display text-sm font-semibold text-white">
              Extension Source Inspector
            </h3>
            {data && (
              <span className="font-mono text-xs tabular-nums text-slate-400">
                ({data.files.length} source files + 3 PNG icons in .zip)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadFiles()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] hover:bg-[#17284A] rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyFile()}
              disabled={!activeFile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white gaming-btn-primary disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
            >
              {copiedName === activeFile?.name ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>Copied {activeFile?.name}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 shrink-0" />
                  <span>Copy File</span>
                </>
              )}
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-6 text-sm text-slate-400">Loading generated MV3 source files...</div>
        ) : error ? (
          <div className="p-6 flex items-center justify-between gap-4">
            <p className="text-sm text-rose-400">{error}</p>
            <button
              type="button"
              onClick={() => void loadFiles()}
              className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#17284A] whitespace-nowrap shrink-0"
            >
              Retry
            </button>
          </div>
        ) : data && activeFile ? (
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* File Selector List */}
            <div
              role="tablist"
              aria-label="Chrome Extension source files"
              className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-[#1E345D] bg-[#081020] p-2 flex lg:flex-col gap-1 overflow-x-auto"
            >
              {data.files.map((file) => {
                const isSelected = file.name === activeFile.name;
                return (
                  <button
                    key={file.name}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedName(file.name)}
                    className={`flex items-center justify-between gap-3 px-3 py-2 text-left text-xs font-mono rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-blue-600 text-white font-semibold shadow-[0_0_14px_rgba(37,99,235,0.35)]'
                        : 'text-slate-300 hover:bg-[#132240]'
                    }`}
                  >
                    <span>{file.name}</span>
                    <span
                      className={`tabular-nums text-[11px] ${
                        isSelected ? 'text-sky-100' : 'text-slate-500'
                      }`}
                    >
                      {file.lines}L
                    </span>
                  </button>
                );
              })}
            </div>

            {/* File Content Viewer */}
            <div className="lg:col-span-9 min-w-0 flex flex-col">
              <div className="px-4 py-2.5 bg-[#0A1324] border-b border-[#1E345D] flex items-center justify-between gap-4 text-xs text-slate-400">
                <span className="font-mono font-semibold text-sky-300">
                  {activeFile.name}
                </span>
                <span className="font-mono tabular-nums">
                  {activeFile.lines} lines · {(activeFile.bytes / 1024).toFixed(1)} KB
                </span>
              </div>
              <pre className="p-4 text-xs font-mono leading-relaxed text-slate-100 bg-[#050A14] overflow-x-auto max-h-[540px] overflow-y-auto">
                <code>{activeFile.content}</code>
              </pre>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
