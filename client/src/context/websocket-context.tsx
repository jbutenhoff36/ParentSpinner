import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { useToast } from '@/hooks/use-toast';
import { useNotificationContext } from './notification-context';
import { useMe } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { playNotificationChime } from '@/lib/sound-utils';
import { openAppLink } from '@/lib/open-link';

type WebSocketContextType = {
  connected: boolean;
  send: (message: any) => void;
};

const WebSocketContext = createContext<WebSocketContextType>({
  connected: false,
  send: () => {},
});

export const useWebSocket = () => useContext(WebSocketContext);

export const WebSocketProvider = ({ children }: { children: ReactNode }) => {
  const socketRef = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const { toast } = useToast();
  const { addNotification, dismissNotification } = useNotificationContext();

  // The server identifies the user from their login session cookie,
  // so we (re)connect whenever the logged-in user changes.
  const { data: currentUser } = useMe();
  const userId = currentUser?.id;

  useEffect(() => {
    if (!userId) return;
    let closedByUs = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let wasConnected = false;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      socketRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        // Back after a dropped connection (phone slept, Wi-Fi changed): anything that
        // happened meanwhile wasn't pushed live, so reload what's on screen.
        if (wasConnected) queryClient.invalidateQueries();
        wasConnected = true;
      };
      ws.onclose = (event) => {
        setConnected(false);
        // The password was changed on another device: check whether this one is still signed in.
        if (event.code === 4001) queryClient.invalidateQueries({ queryKey: ['/api/auth/me'] });
        if (!closedByUs) retryTimer = setTimeout(connect, 3000);
      };
      ws.onerror = () => setConnected(false);
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type !== 'notification') return;

          // Every alert opens its screen when tapped (the server sends where to go).
          const url: string = data.data.url || data.data.data?.action || '/';
          // Tapping either the alert card or the pop-up opens the screen and closes both.
          let closePopup = () => {};
          const alertId = addNotification({
            title: data.data.title || 'New Notification',
            message: data.data.message,
            type: (data.data.notificationType || 'info') as 'info' | 'success' | 'warning' | 'spin' | 'goodDay',
            timestamp: new Date(),
            clickable: true,
            action: url,
            onOpen: () => closePopup(),
          });

          const isCelebration = data.data.notificationType === 'goodDay';
          if (isCelebration) playNotificationChime(0.45);
          const shown = toast({
            title: data.data.title || (isCelebration ? 'Celebration!' : 'New Notification'),
            description: data.data.message,
            ...(isCelebration
              ? { duration: 8000 }
              : { variant: data.data.notificationType === 'warning' ? ('destructive' as const) : ('default' as const) }),
            className: 'cursor-pointer',
            onClick: (e: React.MouseEvent) => {
              // The close (x) button shouldn't navigate.
              if ((e.target as HTMLElement).closest('[toast-close]')) return;
              openAppLink(url);
              shown.dismiss();
              dismissNotification(alertId);
            },
          });
          closePopup = shown.dismiss;

          queryClient.invalidateQueries({ queryKey: ['/api/pending'] });
          queryClient.invalidateQueries({ queryKey: ['/api/children'] });
          queryClient.invalidateQueries({ queryKey: ['/api/auth/me/profile'] });
          queryClient.invalidateQueries({ queryKey: ['pendingSpinRequests'] });
          queryClient.invalidateQueries({ queryKey: ['/api/spinrequests/mine'] });
          queryClient.invalidateQueries({ queryKey: ['/api/bonus-requests/pending'] });
          queryClient.invalidateQueries({ queryKey: ['/api/bonus-requests/mine'] });
          queryClient.invalidateQueries({ queryKey: ['/api/trade-requests/pending'] });
          queryClient.invalidateQueries({ queryKey: ['/api/trade-requests/mine'] });
          queryClient.invalidateQueries({ queryKey: ['/api/assigned-spins'] });
          queryClient.invalidateQueries({ queryKey: ['/api/spins/locked'] });
        } catch (error) {
          console.error('Error processing WebSocket message:', error);
        }
      };
    };

    connect();
    return () => {
      closedByUs = true;
      if (retryTimer) clearTimeout(retryTimer);
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [userId]);

  const send = (message: any) => {
    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  };

  return (
    <WebSocketContext.Provider value={{ connected, send }}>
      {children}
    </WebSocketContext.Provider>
  );
};
