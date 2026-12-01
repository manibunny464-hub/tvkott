'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Film,
  Search,
  RefreshCcw,
  CheckCircle2,
  Clock,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';

function formatDate(value) {
  if (!value) return 'N/A';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function formatPosition(seconds) {
  const s = Number(seconds) || 0;
  if (s <= 0) return '0:00';
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function StatusBadge({ status }) {
  const tone =
    status === 'Resolved'
      ? 'green'
      : status === 'In Progress'
        ? 'cyan'
        : status === 'Closed'
          ? 'slate'
          : 'amber';
  return <Badge tone={tone}>{status || 'Open'}</Badge>;
}

export default function IssuesView({ data, loading, refresh, notify }) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const [editStatus, setEditStatus] = useState('Open');
  const [editNotes, setEditNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const issues = data?.issues || [];
  const summary = data?.summary || {
    total: issues.length,
    open: issues.filter((i) => i.status === 'Open').length,
    inProgress: issues.filter((i) => i.status === 'In Progress').length,
    resolved: issues.filter((i) => i.status === 'Resolved').length,
  };

  const filtered = issues.filter((item) => {
    if (statusFilter !== 'all' && item.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    const movieTitle = (
      item.contentId?.title ||
      item.contentTitle ||
      ''
    ).toLowerCase();
    const userStr = `${item.userId?.name || ''} ${item.userId?.phone || ''} ${item.userId?.email || ''}`.toLowerCase();
    return (
      movieTitle.includes(q) ||
      (item.issueType || '').toLowerCase().includes(q) ||
      (item.description || '').toLowerCase().includes(q) ||
      userStr.includes(q)
    );
  });

  function openModal(item) {
    setSelected(item);
    setEditStatus(item.status || 'Open');
    setEditNotes(item.adminNotes || '');
  }

  async function saveUpdate() {
    if (!selected) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/issues/${selected._id || selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: editStatus, adminNotes: editNotes }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        notify?.(json.message || 'Could not update issue', 'error');
      } else {
        notify?.('Issue updated', 'success');
        setSelected(null);
        refresh?.();
      }
    } catch {
      notify?.('Network error updating issue', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function deleteIssue(item) {
    try {
      const res = await fetch(`/api/admin/issues/${item._id || item.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        notify?.('Issue deleted', 'success');
        if (selected && (selected._id || selected.id) === (item._id || item.id)) {
          setSelected(null);
        }
        refresh?.();
      }
    } catch {
      notify?.('Failed to delete issue', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Total Issues
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="text-2xl font-bold">{summary.total || 0}</span>
            <AlertTriangle className="h-5 w-5 text-amber-500" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Open
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="text-2xl font-bold">{summary.open || 0}</span>
            <Clock className="h-5 w-5 text-amber-500" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              In Progress
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="text-2xl font-bold">{summary.inProgress || 0}</span>
            <RefreshCcw className="h-5 w-5 text-cyan-500" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Resolved
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="text-2xl font-bold">{summary.resolved || 0}</span>
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Reported Playback Issues</CardTitle>
            <p className="text-xs text-muted-foreground">
              Issues reported from the mobile player matched to each movie or series.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search movie, issue, user..."
                className="pl-8"
              />
            </div>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="Open">Open</option>
              <option value="In Progress">In Progress</option>
              <option value="Resolved">Resolved</option>
              <option value="Closed">Closed</option>
            </Select>
            <Button variant="outline" size="sm" onClick={() => refresh?.()} disabled={loading}>
              <RefreshCcw className="mr-1.5 h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No reported issues found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-xs uppercase text-muted-foreground">
                    <th className="py-3 pr-4">Movie / Content</th>
                    <th className="py-3 pr-4">Issue</th>
                    <th className="py-3 pr-4">Stream Info</th>
                    <th className="py-3 pr-4">User</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 pr-4">Reported</th>
                    <th className="py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((item) => {
                    const content = item.contentId;
                    const episode = item.episodeId;
                    const title = content?.title || item.contentTitle || 'Unknown Title';
                    const thumb = content?.thumbnailUrl || content?.posterUrl || '';
                    return (
                      <tr key={item._id || item.id} className="hover:bg-muted/30">
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-3">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={title}
                                className="h-12 w-9 rounded object-cover"
                              />
                            ) : (
                              <div className="flex h-12 w-9 items-center justify-center rounded bg-muted">
                                <Film className="h-4 w-4 text-muted-foreground" />
                              </div>
                            )}
                            <div>
                              <div className="font-medium">{title}</div>
                              {episode ? (
                                <div className="text-xs text-muted-foreground">
                                  Ep {episode.episodeNumber || ''}: {episode.title || ''}
                                </div>
                              ) : (
                                <div className="text-xs text-muted-foreground capitalize">
                                  {content?.type || 'movie'}
                                </div>
                              )}
                              {content?._id ? (
                                <div className="font-mono text-[10px] text-muted-foreground">
                                  ID: {content._id}
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-medium">{item.issueType}</div>
                          {item.description ? (
                            <div className="max-w-xs truncate text-xs text-muted-foreground">
                              {item.description}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 pr-4 text-xs text-muted-foreground">
                          <div>{[item.quality, item.language].filter(Boolean).join(' • ') || 'N/A'}</div>
                          <div>At {formatPosition(item.positionSeconds)}</div>
                        </td>
                        <td className="py-3 pr-4 text-xs">
                          <div>{item.userId?.name || 'Viewer'}</div>
                          <div className="text-muted-foreground">
                            {item.userId?.phone || item.userId?.email || ''}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <StatusBadge status={item.status} />
                        </td>
                        <td className="py-3 pr-4 text-xs text-muted-foreground">
                          {formatDate(item.createdAt)}
                        </td>
                        <td className="py-3 text-right">
                          <div className="flex justify-end gap-2">
                            <Button size="sm" variant="outline" onClick={() => openModal(item)}>
                              Manage
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => deleteIssue(item)}
                              title="Delete issue"
                            >
                              <Trash2 className="h-4 w-4 text-red-500" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Manage Reported Issue</DialogTitle>
            <DialogDescription>
              {selected?.contentId?.title || selected?.contentTitle || 'Content'} — {selected?.issueType}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="rounded-md bg-muted/40 p-3 text-xs space-y-1">
              <div><strong>Matched Content ID:</strong> {selected?.contentId?._id || 'Unmatched'}</div>
              <div><strong>User:</strong> {selected?.userId?.name || 'Viewer'} ({selected?.userId?.phone || selected?.userId?.email || 'N/A'})</div>
              <div><strong>Stream:</strong> {[selected?.quality, selected?.language].filter(Boolean).join(' • ') || 'N/A'} at {formatPosition(selected?.positionSeconds)}</div>
              {selected?.description ? <div><strong>Details:</strong> {selected.description}</div> : null}
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Status</label>
              <Select value={editStatus} onChange={(e) => setEditStatus(e.target.value)}>
                <option value="Open">Open</option>
                <option value="In Progress">In Progress</option>
                <option value="Resolved">Resolved</option>
                <option value="Closed">Closed</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Admin Notes</label>
              <textarea
                rows={3}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Add resolution notes..."
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)}>
              Cancel
            </Button>
            <Button onClick={saveUpdate} disabled={saving}>
              {saving ? 'Saving...' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
