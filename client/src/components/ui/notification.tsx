import { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import { cva } from 'class-variance-authority';
import { Button } from '@/components/ui/button';
import { openAppLink } from '@/lib/open-link';

export interface Notification {
  id: string;
  title: string;
  message: string;
  type: 'spin' | 'goodDay' | 'info' | 'success' | 'warning';
  read: boolean;
  timestamp?: Date;
  clickable?: boolean;
  action?: string;
}

const notificationVariants = cva("relative rounded-2xl border bg-card pl-5 pr-12 py-3.5 shadow-xl animate-rise before:absolute before:left-0 before:top-3 before:bottom-3 before:w-1 before:rounded-r-full", {
  variants: {
    type: {
      spin: "before:bg-primary",
      goodDay: "before:bg-success",
      info: "before:bg-primary",
      success: "before:bg-success",
      warning: "before:bg-reward",
    },
  },
  defaultVariants: { type: "info" },
});

export const NotificationItem = ({ notification, onDismiss }: { notification: Notification; onDismiss: (id: string) => void }) => {
  const tappable = !!(notification.clickable && notification.action);
  const handleClick = () => {
    if (!tappable) return;
    openAppLink(notification.action);
    onDismiss(notification.id);
  };

  const body = (
    <>
      <span className="block font-bold">{notification.title}</span>
      <span className="mt-0.5 block text-sm">{notification.message}</span>
    </>
  );
  return (
    <div className={notificationVariants({ type: notification.type })} data-testid={`notification-${notification.id}`}>
      {tappable ? (
        <button type="button" onClick={handleClick} className="block w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {body}
        </button>
      ) : body}
      <Button variant="ghost" size="icon" className="absolute right-1 top-1" aria-label={`Dismiss: ${notification.title}`} onClick={() => onDismiss(notification.id)}>
        <X />
      </Button>
    </div>
  );
};

export const NotificationCenter = ({ notifications, onDismiss }: { notifications: Notification[]; onDismiss: (id: string) => void }) => {
  return (
    // Phones: over the top bar. Web: the empty bottom left corner, away from buttons and the Undo message.
    <div className="fixed inset-x-3 top-[calc(var(--bar-top)+0.5rem)] z-50 sm:inset-x-auto sm:right-4 sm:w-80 md:bottom-4 md:left-4 md:right-auto md:top-auto" role="status" aria-live="polite">
      {notifications.map(notification => (
        <NotificationItem key={notification.id} notification={notification} onDismiss={onDismiss} />
      ))}
    </div>
  );
};

export const useNotifications = () => {
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const addNotification = (notification: Omit<Notification, 'id' | 'read'>) => {
    const id = Math.random().toString(36).substring(7);
    // Only the newest: three of these cover the buttons, and an older one may no longer be true.
    setNotifications([{ ...notification, id, read: false }]);
    setTimeout(() => setNotifications(prev => prev.filter(n => n.id !== id)), 8000);
    return id;
  };

  const dismissNotification = (id: string) => setNotifications(prev => prev.filter(n => n.id !== id));
  const clearAllNotifications = () => setNotifications([]);


  return { notifications, addNotification, dismissNotification, clearAllNotifications };
};
