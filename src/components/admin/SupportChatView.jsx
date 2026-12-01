'use client';

import { useEffect, useState } from 'react';
import { MessageSquare, Send, RefreshCcw, CheckCircle2, Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

function formatTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));
}

export default function SupportChatView({ data, loading, refresh, notify }) {
  const chats = data?.chats || [];
  const [selectedId, setSelectedId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  const selectedChat =
    chats.find((c) => (c._id || c.id) === selectedId) || chats[0] || null;

  useEffect(() => {
    if (!selectedId && chats.length > 0) {
      setSelectedId(chats[0]._id || chats[0].id);
    }
  }, [chats, selectedId]);

  useEffect(() => {
    const timer = setInterval(() => {
      refresh?.();
    }, 6000);
    return () => clearInterval(timer);
  }, [refresh]);

  async function selectChat(chat) {
    const id = chat._id || chat.id;
    setSelectedId(id);
    if (chat.unreadByAdmin > 0) {
      try {
        await fetch(`/api/admin/support/${id}`);
        refresh?.();
      } catch {
        /* ignore */
      }
    }
  }

  async function sendReply(e) {
    e.preventDefault();
    if (!selectedChat || !replyText.trim() || sending) return;
    setSending(true);
    const id = selectedChat._id || selectedChat.id;
    try {
      const res = await fetch(`/api/admin/support/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: replyText.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        notify?.(json.message || 'Failed to send reply', 'error');
      } else {
        setReplyText('');
        refresh?.();
      }
    } catch {
      notify?.('Network error sending reply', 'error');
    } finally {
      setSending(false);
    }
  }

  async function toggleStatus() {
    if (!selectedChat) return;
    const id = selectedChat._id || selectedChat.id;
    const nextStatus = selectedChat.status === 'Resolved' ? 'Open' : 'Resolved';
    try {
      const res = await fetch(`/api/admin/support/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        notify?.(`Marked as ${nextStatus}`, 'success');
        refresh?.();
      }
    } catch {
      notify?.('Failed to update status', 'error');
    }
  }

  return (
    <div className="grid h-[calc(100vh-140px)] min-h-[520px] grid-cols-1 gap-4 lg:grid-cols-3">
      <Card className="flex flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-2 font-semibold">
            <MessageSquare className="h-4 w-4 text-[var(--admin-primary)]" />
            <span>Support Chats ({chats.length})</span>
          </div>
          <Button size="sm" variant="ghost" onClick={() => refresh?.()} disabled={loading}>
            <RefreshCcw className="h-3.5 w-3.5" />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto divide-y">
          {chats.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              No support conversations yet.
            </div>
          ) : (
            chats.map((chat) => {
              const id = chat._id || chat.id;
              const isSelected = (selectedChat?._id || selectedChat?.id) === id;
              const user = chat.userId || {};
              const lastMsg = chat.messages?.[chat.messages.length - 1];
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectChat(chat)}
                  className={`w-full px-4 py-3 text-left transition hover:bg-white/5 ${
                    isSelected ? 'bg-white/10' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-sm">
                      {user.name || user.phone || user.email || 'Viewer'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {chat.unreadByAdmin > 0 ? (
                        <Badge tone="cyan">{chat.unreadByAdmin}</Badge>
                      ) : null}
                      <Badge tone={chat.status === 'Resolved' ? 'green' : 'amber'}>
                        {chat.status}
                      </Badge>
                    </div>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted-foreground">
                    {user.phone || user.email || ''}
                  </div>
                  {lastMsg ? (
                    <div className="mt-1 truncate text-xs text-muted-foreground">
                      {lastMsg.sender === 'admin' ? 'You: ' : ''}
                      {lastMsg.text}
                    </div>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </Card>

      <Card className="flex flex-col overflow-hidden lg:col-span-2">
        {!selectedChat ? (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            Select a user conversation to view and reply.
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div>
                <div className="font-semibold">
                  {selectedChat.userId?.name ||
                    selectedChat.userId?.phone ||
                    selectedChat.userId?.email ||
                    'Viewer'}
                </div>
                <div className="text-xs text-muted-foreground">
                  {selectedChat.userId?.phone || selectedChat.userId?.email || ''}
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={toggleStatus}>
                {selectedChat.status === 'Resolved' ? (
                  <>
                    <Clock className="mr-1.5 h-3.5 w-3.5" />
                    Reopen
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-emerald-500" />
                    Mark Resolved
                  </>
                )}
              </Button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {(selectedChat.messages || []).map((msg, idx) => {
                const isAdmin = msg.sender === 'admin';
                return (
                  <div
                    key={msg._id || idx}
                    className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-sm ${
                        isAdmin
                          ? 'bg-[var(--admin-primary)] text-black'
                          : 'bg-white/10 text-foreground'
                      }`}
                    >
                      {msg.text}
                    </div>
                    <span className="mt-1 text-[10px] text-muted-foreground">
                      {isAdmin ? 'Admin' : 'User'} • {formatTime(msg.createdAt)}
                    </span>
                  </div>
                );
              })}
            </div>

            <form onSubmit={sendReply} className="flex gap-2 border-t p-3">
              <Input
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Type your reply to the user..."
                className="flex-1"
              />
              <Button type="submit" disabled={sending || !replyText.trim()}>
                <Send className="mr-1.5 h-4 w-4" />
                {sending ? 'Sending...' : 'Send'}
              </Button>
            </form>
          </>
        )}
      </Card>
    </div>
  );
}
