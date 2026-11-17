import {
  CalendarClock,
  FileClock,
  LayoutList,
  Link2,
  PenSquare,
  Puzzle,
  Shield,
  Users,
  X,
} from 'lucide-react';
import type { MetaAuthStatus } from '../types';

export type WorkspaceTab = 'queue' | 'compose' | 'groups' | 'logs' | 'extension';

interface SidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onOpenConnections: () => void;
  authStatus: MetaAuthStatus;
  scheduledCount: number;
  groupsCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: typeof LayoutList;
}> = [
  { id: 'queue', label: 'Queue & Schedule', icon: CalendarClock },
  { id: 'compose', label: 'Post Composer', icon: PenSquare },
  { id: 'groups', label: 'Facebook Groups', icon: Users },
  { id: 'logs', label: 'Delivery Logs', icon: FileClock },
  { id: 'extension', label: 'Chrome Extension', icon: Puzzle },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  onOpenConnections,
  authStatus,
  scheduledCount,
  groupsCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[#091223] border-r border-[#1E345D] px-4 py-5">
      <div>
        <div className="flex items-center justify-between px-1.5 pb-6">
          <a
            href="#queue"
            onClick={(e) => {
              e.preventDefault();
              onSelectTab('queue');
              onCloseMobile();
            }}
            className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/20 border border-blue-500/45 text-sky-400 shadow-[0_0_16px_rgba(37,99,235,0.28)] shrink-0">
              <Shield className="h-4 w-4" />
            </span>
            <span>FB Group Share</span>
          </a>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="md:hidden p-2 text-slate-400 hover:text-white rounded-md hover:bg-[#132240]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Workspace navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const countText =
              item.id === 'queue'
                ? scheduledCount
                : item.id === 'groups'
                  ? groupsCount
                  : null;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-600/20 border-blue-500/45 text-white shadow-[0_0_18px_rgba(37,99,235,0.2)]'
                    : 'border-transparent text-slate-400 hover:bg-[#111E38] hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-sky-400' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {countText !== null && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      isActive ? 'text-sky-300 font-semibold' : 'text-slate-500'
                    }`}
                  >
                    {countText}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="pt-4 border-t border-[#1E345D] space-y-3">
        <button
          type="button"
          onClick={() => {
            onOpenConnections();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium text-slate-200 bg-[#0E1A33] hover:bg-[#142445] rounded-lg border border-[#233C6C] hover:border-blue-500/50 transition-colors whitespace-nowrap"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Link2 className="h-4 w-4 shrink-0 text-sky-400" />
            <span className="truncate">Connections & API</span>
          </span>
          <span className="text-xs font-mono text-sky-300 shrink-0">
            {authStatus.connected ? 'Linked' : 'Setup'}
          </span>
        </button>

        <div className="flex items-center gap-3 px-2 py-1">
          <img
            src="/src/assets/images/avatar_community_manager_1794544520488.jpg"
            alt="Workspace operator profile"
            referrerPolicy="no-referrer"
            className="h-9 w-9 rounded-full object-cover border border-blue-500/40 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-100 truncate">
              {authStatus.user?.name || 'Operations Desk'}
            </p>
            <p className="text-xs text-slate-400 truncate">
              {authStatus.connected ? 'Facebook Connected' : 'Local Workspace'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden md:block w-64 shrink-0 h-screen sticky top-0">
        {navContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-[#030712]/75 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 w-72 max-w-[85vw] h-full">{navContent}</div>
        </div>
      )}
    </>
  );
}
