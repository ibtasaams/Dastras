'use client';

/**
 * Socket.IO client (§22 Realtime). One connection per logged-in tab; server events become
 * React Query invalidations so open pages refresh without a reload.
 */
import { createContext, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import { toast } from 'sonner';
import { API_URL, currentAccessToken } from './api';
import { useAuth } from './auth';

const SocketContext = createContext<Socket | null>(null);

interface NotificationEvent {
  id: string;
  title: string;
  link: string | null;
}

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { status, user } = useAuth();
  const qc = useQueryClient();
  const [socket, setSocket] = useState<Socket | null>(null);
  const userId = status === 'authed' ? (user?.id ?? null) : null;

  useEffect(() => {
    if (!userId) return;
    const s = io(API_URL, {
      path: '/socket.io',
      // A function, so every reconnect sends the freshest access token.
      auth: (cb) => cb({ token: currentAccessToken() }),
      transports: ['websocket', 'polling'],
    });

    s.on('notification:new', (n: NotificationEvent) => {
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      toast(
        n.title,
        n.link
          ? { action: { label: 'View', onClick: () => (window.location.href = n.link!) } }
          : undefined,
      );
    });
    s.on('conversation:updated', () => void qc.invalidateQueries({ queryKey: ['conversations'] }));
    s.on('message:new', (m: { conversationId: string }) => {
      void qc.invalidateQueries({ queryKey: ['messages', m.conversationId] });
      void qc.invalidateQueries({ queryKey: ['conversations'] });
    });
    s.on(
      'message:read',
      (m: { conversationId: string }) =>
        void qc.invalidateQueries({ queryKey: ['messages', m.conversationId] }),
    );
    s.on('task:updated', (e: { taskId: string }) => {
      for (const key of ['task', 'questions', 'receipt', 'review-state', 'offers', 'changes']) {
        void qc.invalidateQueries({ queryKey: [key, e.taskId] });
      }
    });
    s.on('offer:updated', (e: { taskId: string }) => {
      void qc.invalidateQueries({ queryKey: ['offers', e.taskId] });
      void qc.invalidateQueries({ queryKey: ['task', e.taskId] });
    });

    // The socket is an external system; storing the instance once connected is the sync point.
    s.on('connect', () => setSocket(s));
    return () => {
      s.removeAllListeners();
      s.disconnect();
      setSocket(null);
    };
  }, [userId, qc]);

  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
}

export function useSocket(): Socket | null {
  return useContext(SocketContext);
}

/** Join a server room (task:{id}, conversation:{id}) while the component is mounted. */
export function useRoom(room: string | null): void {
  const socket = useSocket();
  useEffect(() => {
    if (!socket || !room) return;
    const join = () => socket.emit('join', room);
    join();
    socket.on('connect', join); // rejoin after reconnects
    return () => {
      socket.off('connect', join);
      socket.emit('leave', room);
    };
  }, [socket, room]);
}
