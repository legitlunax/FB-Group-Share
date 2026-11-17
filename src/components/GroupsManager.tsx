import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  evaluateCooldownStatus,
  parseFacebookGroupInput,
} from '../lib/automation';
import type { DeliveryMode, FacebookGroup } from '../types';

interface GroupsManagerProps {
  groups: FacebookGroup[];
  onCreateGroup: (payload: GroupFormState) => Promise<void>;
  onUpdateGroup: (id: string, payload: Partial<FacebookGroup>) => Promise<void>;
  onDeleteGroup: (id: string) => Promise<void>;
  onTestDispatch: (id: string) => Promise<string>;
  onOpenConnections: () => void;
}

export interface GroupFormState {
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
}

const EMPTY_FORM: GroupFormState = {
  name: '',
  facebookGroupId: '',
  url: '',
  category: 'Community',
  memberCount: 1500,
  deliveryMode: 'sandbox',
  webhookUrl: '',
  graphAccessToken: '',
  cooldownHours: 12,
  enabled: true,
};

const MODAL_INPUT_CLASS =
  'w-full px-3 py-2 text-sm bg-[#081020] border border-[#1E345D] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500';

export function GroupsManager({
  groups,
  onCreateGroup,
  onUpdateGroup,
  onDeleteGroup,
  onTestDispatch,
  onOpenConnections,
}: GroupsManagerProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<GroupFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [testingGroupId, setTestingGroupId] = useState<string | null>(null);
  const [testFeedback, setTestFeedback] = useState<string | null>(null);

  const openAddModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (group: FacebookGroup) => {
    setEditingId(group.id);
    setForm({
      name: group.name,
      facebookGroupId: group.facebookGroupId,
      url: group.url,
      category: group.category,
      memberCount: group.memberCount,
      deliveryMode: group.deliveryMode,
      webhookUrl: group.webhookUrl,
      graphAccessToken: group.graphAccessToken,
      cooldownHours: group.cooldownHours,
      enabled: group.enabled,
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleUrlOrIdPaste = (rawValue: string, source: 'url' | 'id') => {
    if (source === 'url') {
      const parsed = parseFacebookGroupInput(rawValue);
      setForm((prev) => ({
        ...prev,
        url: rawValue,
        facebookGroupId: parsed.facebookGroupId || prev.facebookGroupId,
      }));
      return;
    }

    if (/facebook\.com\/groups\//i.test(rawValue)) {
      const parsed = parseFacebookGroupInput(rawValue);
      setForm((prev) => ({
        ...prev,
        facebookGroupId: parsed.facebookGroupId,
        url: parsed.url,
      }));
      return;
    }

    setForm((prev) => ({ ...prev, facebookGroupId: rawValue }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedFromUrl = form.url.trim()
      ? parseFacebookGroupInput(form.url)
      : parseFacebookGroupInput(form.facebookGroupId);
    const resolvedId = (form.facebookGroupId || parsedFromUrl.facebookGroupId).trim();
    const resolvedUrl = (form.url || parsedFromUrl.url).trim();

    if (!form.name.trim() || !resolvedId) {
      setFormError('Group Name and Facebook Group URL or ID are required.');
      return;
    }
    if (form.deliveryMode === 'webhook' && !form.webhookUrl.trim()) {
      setFormError('Webhook delivery mode requires a target Webhook URL (Make, Zapier, or n8n).');
      return;
    }

    const payload: GroupFormState = {
      ...form,
      facebookGroupId: resolvedId,
      url: resolvedUrl,
    };

    setSaving(true);
    setFormError('');
    try {
      if (editingId) {
        await onUpdateGroup(editingId, payload);
      } else {
        await onCreateGroup(payload);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save group.');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (groupId: string) => {
    setTestingGroupId(groupId);
    setTestFeedback(null);
    try {
      const msg = await onTestDispatch(groupId);
      setTestFeedback(msg);
    } finally {
      setTestingGroupId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 gaming-card rounded-xl p-5">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Connected Facebook Groups
          </h2>
          <p className="text-sm text-slate-400">
            Configure group IDs, webhook or Meta Graph API channels, and anti-spam cooldowns.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenConnections}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] hover:bg-[#162749] rounded-lg whitespace-nowrap shrink-0"
          >
            <span>Chrome Extension &amp; XAMPP</span>
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="gaming-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white rounded-lg whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add Facebook Group</span>
          </button>
        </div>
      </div>

      {testFeedback && (
        <div
          role="status"
          className="p-4 bg-[#0D1A33] border border-blue-500/40 rounded-xl flex items-center justify-between gap-3 text-sm text-slate-100"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-sky-400 shrink-0" />
            <span>{testFeedback}</span>
          </span>
          <button
            type="button"
            onClick={() => setTestFeedback(null)}
            aria-label="Dismiss test status"
            className="text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {groups.length === 0 ? (
        <div className="gaming-card rounded-xl px-6 py-16 text-center">
          <p className="text-sm font-medium text-white">No Facebook Groups configured</p>
          <p className="mt-1 text-sm text-slate-400">
            Add your first group to assign automated schedules and delivery channels.
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="gaming-btn-primary mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white rounded-lg whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Add First Group</span>
          </button>
        </div>
      ) : (
        <div className="gaming-card rounded-xl overflow-hidden divide-y divide-[#182B4D]">
          {groups.map((group) => {
            const cooldown = evaluateCooldownStatus(group);
            const isTesting = testingGroupId === group.id;

            return (
              <div
                key={group.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 hover:bg-[#111E38]/60 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h3 className="font-display text-base font-semibold text-white">
                      {group.name}
                    </h3>
                    <span
                      className={`text-xs font-medium ${
                        group.enabled ? 'text-sky-400' : 'text-slate-400'
                      }`}
                    >
                      {group.enabled ? 'Active' : 'Paused'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                    <span className="font-mono tabular-nums text-slate-300">
                      ID: {group.facebookGroupId}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{group.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {group.memberCount.toLocaleString()} members
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Channel:{' '}
                      {group.deliveryMode === 'webhook'
                        ? 'Webhook Bridge'
                        : group.deliveryMode === 'graph_api'
                          ? 'Meta Graph API'
                          : group.deliveryMode === 'pull_runner'
                            ? 'Local PC Runner'
                            : 'Sandbox Dry-Run'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
                      {cooldown.canPostNow
                        ? `${group.cooldownHours}h cooldown ready`
                        : `${cooldown.remainingMinutes}m cooldown active`}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={group.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open '${group.name}' on Facebook`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#162749] whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-sky-400" />
                    <span>Open Group</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => handleTest(group.id)}
                    disabled={isTesting}
                    aria-label={`Test dispatch for '${group.name}'`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#162749] disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Send className="h-3.5 w-3.5 text-sky-400" />
                    <span>{isTesting ? 'Testing…' : 'Test Dispatch'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdateGroup(group.id, { enabled: !group.enabled })}
                    aria-label={
                      group.enabled
                        ? `Disable '${group.name}'`
                        : `Enable '${group.name}'`
                    }
                    className="px-3 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#162749] whitespace-nowrap shrink-0"
                  >
                    {group.enabled ? 'Disable' : 'Enable'}
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditModal(group)}
                    aria-label={`Edit '${group.name}'`}
                    className="px-3 py-2 text-xs font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#162749] whitespace-nowrap shrink-0"
                  >
                    Edit
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteGroup(group.id)}
                    aria-label={`Delete '${group.name}'`}
                    className="p-2 text-slate-400 hover:text-rose-300 bg-[#111E38] border border-[#253E6E] hover:border-rose-500/40 rounded-lg shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Group Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="group-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="bg-[#0D1629] border border-[#253E6E] rounded-xl w-full max-w-lg p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#182B4D]">
              <h3 id="group-modal-title" className="font-display text-base font-semibold text-white">
                {editingId ? 'Edit Facebook Group' : 'Add Facebook Group'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close group dialog"
                className="p-1.5 text-slate-400 hover:text-white rounded-md"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <p
                role="alert"
                className="p-3 text-xs font-medium text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-lg"
              >
                {formError}
              </p>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="grp-name" className="block text-xs font-medium text-slate-300 mb-1">
                  Group Name
                </label>
                <input
                  id="grp-name"
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Local Small Business Owners"
                  className={MODAL_INPUT_CLASS}
                />
              </div>

              <div>
                <label htmlFor="grp-url" className="block text-xs font-medium text-slate-300 mb-1">
                  Facebook Group URL (desktop or m.facebook.com)
                </label>
                <input
                  id="grp-url"
                  type="url"
                  value={form.url}
                  onChange={(e) => handleUrlOrIdPaste(e.target.value, 'url')}
                  placeholder="https://m.facebook.com/groups/your-group-slug/"
                  className={MODAL_INPUT_CLASS}
                />
                <p className="mt-1 text-xs text-slate-400">
                  Pasting a group link automatically fills the Group ID or URL slug below.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="grp-fb-id" className="block text-xs font-medium text-slate-300 mb-1">
                    Facebook Group ID or Slug
                  </label>
                  <input
                    id="grp-fb-id"
                    type="text"
                    required
                    value={form.facebookGroupId}
                    onChange={(e) => handleUrlOrIdPaste(e.target.value, 'id')}
                    placeholder="e.g. 84920174211904 or group-slug"
                    className={`${MODAL_INPUT_CLASS} font-mono`}
                  />
                </div>

                <div>
                  <label htmlFor="grp-members" className="block text-xs font-medium text-slate-300 mb-1">
                    Member Count
                  </label>
                  <input
                    id="grp-members"
                    type="number"
                    min={1}
                    value={form.memberCount}
                    onChange={(e) => setForm({ ...form, memberCount: Number(e.target.value) || 1 })}
                    className={`${MODAL_INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="grp-category" className="block text-xs font-medium text-slate-300 mb-1">
                    Category
                  </label>
                  <input
                    id="grp-category"
                    type="text"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    placeholder="SaaS, Local, Gaming..."
                    className={MODAL_INPUT_CLASS}
                  />
                </div>

                <div>
                  <label htmlFor="grp-cooldown" className="block text-xs font-medium text-slate-300 mb-1">
                    Cooldown Guardrail (Hours)
                  </label>
                  <input
                    id="grp-cooldown"
                    type="number"
                    min={0}
                    max={168}
                    value={form.cooldownHours}
                    onChange={(e) => setForm({ ...form, cooldownHours: Number(e.target.value) || 0 })}
                    className={`${MODAL_INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="grp-mode" className="block text-xs font-medium text-slate-300 mb-1">
                  Delivery Channel
                </label>
                <select
                  id="grp-mode"
                  value={form.deliveryMode}
                  onChange={(e) =>
                    setForm({ ...form, deliveryMode: e.target.value as DeliveryMode })
                  }
                  className={MODAL_INPUT_CLASS}
                >
                  <option value="pull_runner">Local PC Runner / Assisted (No Webhook URL)</option>
                  <option value="sandbox">Sandbox Dry-Run (Local testing &amp; scheduling)</option>
                  <option value="webhook">Webhook Bridge (Make.com / Zapier / n8n)</option>
                  <option value="graph_api">Meta Graph API (OAuth or Page/Group Token)</option>
                </select>
              </div>

              {form.deliveryMode === 'webhook' && (
                <div>
                  <label htmlFor="grp-webhook" className="block text-xs font-medium text-slate-300 mb-1">
                    Webhook Endpoint URL
                  </label>
                  <input
                    id="grp-webhook"
                    type="url"
                    value={form.webhookUrl}
                    onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })}
                    placeholder="https://hook.us1.make.com/..."
                    className={`${MODAL_INPUT_CLASS} font-mono`}
                  />
                </div>
              )}

              {form.deliveryMode === 'graph_api' && (
                <div className="space-y-2">
                  <label htmlFor="grp-token" className="block text-xs font-medium text-slate-300 mb-1">
                    Override Access Token (optional if Meta OAuth connected)
                  </label>
                  <input
                    id="grp-token"
                    type="password"
                    value={form.graphAccessToken}
                    onChange={(e) => setForm({ ...form, graphAccessToken: e.target.value })}
                    placeholder="EAAG..."
                    className={`${MODAL_INPUT_CLASS} font-mono`}
                  />
                  {form.facebookGroupId && !/^\d+$/.test(form.facebookGroupId.trim()) && (
                    <p className="text-xs text-amber-400">
                      This group uses a URL slug instead of a numeric Group ID. Use Webhook Bridge (Make/Zapier/n8n) to post directly to the group URL.
                    </p>
                  )}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-200 bg-[#111E38] border border-[#253E6E] rounded-lg hover:bg-[#162749] whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="gaming-btn-primary px-4 py-2 text-sm font-semibold text-white rounded-lg disabled:opacity-60 whitespace-nowrap"
                >
                  {saving ? 'Saving…' : editingId ? 'Save Changes' : 'Add Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
