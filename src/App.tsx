import { useCallback, useEffect, useState } from 'react';
import { Menu, Plus, X } from 'lucide-react';
import { Sidebar, type WorkspaceTab } from './components/Sidebar';
import { OverviewQueue } from './components/OverviewQueue';
import { PostComposer } from './components/PostComposer';
import { GroupsManager, type GroupFormState } from './components/GroupsManager';
import { DeliveryLogs } from './components/DeliveryLogs';
import { ConnectionsModal } from './components/ConnectionsModal';
import { AssistPostModal } from './components/AssistPostModal';
import { ExtensionStudioTab } from './components/ExtensionStudioTab';
import type {
  FacebookGroup,
  PostDraftInput,
  ScheduledPost,
  WorkspacePayload,
  WorkspaceSettings,
} from './types';

const TAB_TITLES: Record<WorkspaceTab, { title: string; subtitle: string }> = {
  queue: {
    title: 'Queue & Schedule',
    subtitle: 'Upcoming one-time and recurring Facebook Group dispatches.',
  },
  compose: {
    title: 'Post Composer',
    subtitle: 'Draft group-aware copy with spintax, media, and automated cadence.',
  },
  groups: {
    title: 'Facebook Groups',
    subtitle: 'Manage target communities, delivery bridges, and cooldown guardrails.',
  },
  logs: {
    title: 'Delivery Logs',
    subtitle: 'Audit trail of every automated and manual group post attempt.',
  },
  extension: {
    title: 'Chrome Extension (MV3)',
    subtitle: 'Download the browser automation package and inspect source files.',
  },
};

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('queue');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<ScheduledPost | null>(null);
  const [assistPost, setAssistPost] = useState<ScheduledPost | null>(null);

  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [savingPost, setSavingPost] = useState(false);
  const [runningDue, setRunningDue] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const fetchWorkspace = useCallback(async () => {
    try {
      const res = await fetch('/api/workspace');
      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as WorkspacePayload;
      setWorkspace(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load workspace data.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchWorkspace();
  }, [fetchWorkspace]);

  // Poll workspace gently every 15s so background scheduler updates appear automatically
  useEffect(() => {
    const timer = setInterval(() => {
      void fetchWorkspace();
    }, 15000);
    return () => clearInterval(timer);
  }, [fetchWorkspace]);

  // Listen for OAuth popup completion via postMessage
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost') &&
        !origin.includes('127.0.0.1')
      ) {
        return;
      }
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        setOauthError(null);
        setBannerMessage('Facebook account connected via Meta OAuth.');
        void fetchWorkspace();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        setOauthError(event.data.message || 'Facebook authorization was cancelled.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [fetchWorkspace]);

  const showNotice = (msg: string) => {
    setBannerMessage(msg);
  };

  const handleSavePost = async (draft: PostDraftInput, editingId?: string) => {
    setSavingPost(true);
    try {
      const url = editingId ? `/api/posts/${editingId}` : '/api/posts';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save scheduled post.');
      }
      setWorkspace(data.workspace);
      setEditingPost(null);
      setActiveTab('queue');
      showNotice(
        draft.publishImmediately
          ? 'Post dispatched to selected Facebook Groups.'
          : editingId
            ? 'Scheduled post updated.'
            : 'Post added to automation queue.'
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to save post.');
    } finally {
      setSavingPost(false);
    }
  };

  const handlePublishNow = async (postId: string) => {
    setBusyPostId(postId);
    try {
      const res = await fetch(`/api/posts/${postId}/publish-now`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to publish post.');
      }
      setWorkspace(data.workspace);
      showNotice('Post dispatch completed. Check Delivery Logs for group responses.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Publish failed.');
    } finally {
      setBusyPostId(null);
    }
  };

  const handleMarkPosted = async (postId: string, groupId: string) => {
    try {
      const res = await fetch('/api/runner/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId,
          groupId,
          ok: true,
          detail: 'Posted manually via Assisted Post',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to mark post as published.');
      }
      setWorkspace(data.workspace);
      const updated = (data.workspace.posts as ScheduledPost[]).find(
        (p) => p.id === postId
      );
      setAssistPost(updated ?? null);
      showNotice('Marked posted and recorded in Delivery Logs.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to record manual post.');
    }
  };

  const handleTogglePause = async (post: ScheduledPost) => {
    const nextStatus = post.status === 'paused' ? 'scheduled' : 'paused';
    try {
      const res = await fetch(`/api/posts/${post.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update status.');
      setWorkspace(data.workspace);
      showNotice(
        nextStatus === 'paused' ? `Paused "${post.title}".` : `Resumed "${post.title}".`
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      const res = await fetch(`/api/posts/${postId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete post.');
      setWorkspace(data.workspace);
      showNotice('Scheduled post removed.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleRunDueNow = async () => {
    setRunningDue(true);
    try {
      const res = await fetch('/api/scheduler/run-due', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Scheduler run failed.');
      setWorkspace(data.workspace);
      showNotice(
        data.processedCount > 0
          ? `Processed ${data.processedCount} due post(s).`
          : 'No posts were due at this moment.'
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Scheduler check failed.');
    } finally {
      setRunningDue(false);
    }
  };

  const handleCreateGroup = async (payload: GroupFormState) => {
    const res = await fetch('/api/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to add group.');
    setWorkspace(data.workspace);
    showNotice(`Added Facebook Group "${payload.name}".`);
  };

  const handleUpdateGroup = async (id: string, payload: Partial<FacebookGroup>) => {
    const res = await fetch(`/api/groups/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update group.');
    setWorkspace(data.workspace);
  };

  const handleDeleteGroup = async (id: string) => {
    const res = await fetch(`/api/groups/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to remove group.');
    setWorkspace(data.workspace);
    showNotice('Facebook Group removed.');
  };

  const handleTestDispatch = async (id: string): Promise<string> => {
    const res = await fetch(`/api/groups/${id}/test-dispatch`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      return data.error || 'Test dispatch failed.';
    }
    setWorkspace(data.workspace);
    return `${data.result.groupName}: ${data.result.responseSummary}`;
  };

  const handleClearLogs = async () => {
    const res = await fetch('/api/logs', { method: 'DELETE' });
    const data = await res.json();
    if (res.ok) {
      setWorkspace(data.workspace);
      showNotice('Delivery logs cleared.');
    }
  };

  const handleConnectFacebook = async () => {
    setOauthError(null);
    try {
      const res = await fetch('/api/auth/facebook/url');
      const data = await res.json();
      if (!res.ok) {
        setOauthError(data.error || 'Unable to initialize Facebook OAuth.');
        return;
      }
      const popup = window.open(data.url, 'facebook_oauth_popup', 'width=600,height=700');
      if (!popup) {
        setOauthError('Popup was blocked by the browser. Please allow popups for this site.');
      }
    } catch (err) {
      setOauthError(err instanceof Error ? err.message : 'OAuth error.');
    }
  };

  const handleDisconnectFacebook = async () => {
    const res = await fetch('/api/auth/facebook/disconnect', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      setWorkspace(data.workspace);
      showNotice('Disconnected Meta OAuth session.');
    }
  };

  const handleUpdateSettings = async (partial: Partial<WorkspaceSettings>) => {
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
    const data = await res.json();
    if (res.ok) {
      setWorkspace(data.workspace);
      setConnectionsOpen(false);
      showNotice('Automation settings saved.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#060B16] gaming-blue-canvas flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-3 bg-[#0D1629] border border-[#1E345D] rounded-xl p-6">
          <div className="h-5 w-40 bg-[#18294A] rounded animate-pulse" />
          <div className="h-4 w-full bg-[#13203A] rounded animate-pulse" />
          <div className="h-4 w-3/4 bg-[#13203A] rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (loadError || !workspace) {
    return (
      <div className="min-h-screen bg-[#060B16] gaming-blue-canvas flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#0D1629] border border-[#1E345D] rounded-xl p-6 space-y-4">
          <h1 className="font-display text-lg font-semibold text-white">
            Unable to load FB Group Share
          </h1>
          <p className="text-sm text-slate-300">{loadError || 'Server unavailable.'}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void fetchWorkspace();
            }}
            className="px-4 py-2 text-sm font-semibold text-white gaming-btn-primary rounded-lg"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  const headerMeta = TAB_TITLES[activeTab];
  const scheduledCount = workspace.posts.filter((p) => p.status === 'scheduled').length;

  return (
    <div className="min-h-screen bg-[#060B16] gaming-blue-canvas text-slate-100 flex">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab !== 'compose') {
            setEditingPost(null);
          }
        }}
        onOpenConnections={() => setConnectionsOpen(true)}
        authStatus={workspace.authStatus}
        scheduledCount={scheduledCount}
        groupsCount={workspace.groups.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Workspace Header */}
        <header className="bg-[#0B1426]/90 backdrop-blur-md border-b border-[#1E345D] px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-2 -ml-2 text-slate-300 hover:text-white rounded-lg hover:bg-[#132240]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-semibold tracking-tight text-white truncate">
                {headerMeta.title}
              </h1>
              <p className="hidden sm:block text-xs text-slate-400 truncate">
                {headerMeta.subtitle}
              </p>
            </div>
          </div>

          {activeTab === 'compose' ? (
            <button
              type="button"
              onClick={() => {
                setEditingPost(null);
                setActiveTab('queue');
              }}
              className="px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] hover:bg-[#17284A] hover:border-blue-500/60 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              Back to Queue
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingPost(null);
                setActiveTab('compose');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white gaming-btn-primary rounded-lg whitespace-nowrap shrink-0 transition-all"
            >
              <Plus className="h-4 w-4" />
              <span className="sm:hidden">New Post</span>
              <span className="hidden sm:inline">New Scheduled Post</span>
            </button>
          )}
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto space-y-6">
          {bannerMessage && (
            <div
              role="status"
              className="bg-[#0D1A33] border border-blue-500/40 rounded-lg px-4 py-3 flex items-center justify-between gap-3 text-sm text-sky-100 shadow-[0_0_20px_rgba(37,99,235,0.14)]"
            >
              <span>{bannerMessage}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                aria-label="Dismiss notification"
                className="text-slate-400 hover:text-white shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {activeTab === 'queue' && (
            <OverviewQueue
              groups={workspace.groups}
              posts={workspace.posts}
              logs={workspace.logs}
              busyPostId={busyPostId}
              runningDue={runningDue}
              onPublishNow={handlePublishNow}
              onAssistPost={(post) => setAssistPost(post)}
              onTogglePause={handleTogglePause}
              onDeletePost={handleDeletePost}
              onEditPost={(post) => {
                setEditingPost(post);
                setActiveTab('compose');
              }}
              onRunDueNow={handleRunDueNow}
              onGoCompose={() => {
                setEditingPost(null);
                setActiveTab('compose');
              }}
            />
          )}

          {activeTab === 'compose' && (
            <PostComposer
              groups={workspace.groups}
              editingPost={editingPost}
              saving={savingPost}
              onSavePost={handleSavePost}
              onCancelEdit={() => {
                setEditingPost(null);
                setActiveTab('queue');
              }}
              onGoToGroups={() => setActiveTab('groups')}
            />
          )}

          {activeTab === 'groups' && (
            <GroupsManager
              groups={workspace.groups}
              onCreateGroup={handleCreateGroup}
              onUpdateGroup={handleUpdateGroup}
              onDeleteGroup={handleDeleteGroup}
              onTestDispatch={handleTestDispatch}
              onOpenConnections={() => setConnectionsOpen(true)}
            />
          )}

          {activeTab === 'logs' && (
            <DeliveryLogs
              logs={workspace.logs}
              onRetryPost={handlePublishNow}
              onClearLogs={handleClearLogs}
            />
          )}

          {activeTab === 'extension' && <ExtensionStudioTab />}
        </main>
      </div>

      <ConnectionsModal
        open={connectionsOpen}
        onClose={() => setConnectionsOpen(false)}
        authStatus={workspace.authStatus}
        settings={workspace.settings}
        onConnectFacebook={handleConnectFacebook}
        onDisconnectFacebook={handleDisconnectFacebook}
        onUpdateSettings={handleUpdateSettings}
        oauthError={oauthError}
      />

      <AssistPostModal
        post={assistPost}
        groups={workspace.groups}
        onClose={() => setAssistPost(null)}
        onMarkPosted={handleMarkPosted}
      />
    </div>
  );
}
