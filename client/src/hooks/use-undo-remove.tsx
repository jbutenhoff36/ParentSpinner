import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";

const WAIT_MS = 6000;

// Shared, so counts elsewhere (the To-dos tab) drop at the same moment the item leaves the list.
let hiddenIds: ReadonlySet<number> = new Set();
const listeners = new Set<() => void>();
const setHidden = (next: Iterable<number>) => {
  hiddenIds = new Set(next);
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Items taken off the screen while their Undo is still showing. */
export const useHiddenItems = () => useSyncExternalStore(subscribe, () => hiddenIds);

/**
 * Remove with an Undo button. The item leaves the screen right away and is only deleted a few
 * seconds later (or when the screen closes), so a slip of the thumb costs one tap.
 */
export function useUndoRemove(remove: (id: number) => Promise<unknown>) {
  const { toast } = useToast();
  const hidden = useHiddenItems();
  const waiting = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const removeRef = useRef(remove);
  removeRef.current = remove;

  const show = useCallback((id: number) => setHidden(Array.from(hiddenIds).filter((x) => x !== id)), []);
  const finish = useCallback((id: number) => {
    clearTimeout(waiting.current.get(id));
    if (!waiting.current.delete(id)) return;
    // Whatever happens, stop hiding it afterwards: if it couldn't be removed it has to come back.
    void Promise.resolve(removeRef.current(id)).catch(() => {}).finally(() => show(id));
  }, [show]);

  useEffect(() => {
    const flush = () => Array.from(waiting.current.keys()).forEach(finish);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [finish]);

  const removeWithUndo = useCallback((id: number, text: string) => {
    setHidden(Array.from(hiddenIds).concat(id));
    waiting.current.set(id, setTimeout(() => finish(id), WAIT_MS));
    toast({
      title: "Removed",
      description: text,
      duration: WAIT_MS - 500,
      action: (
        <ToastAction altText={`Undo removing ${text}`} onClick={() => {
          clearTimeout(waiting.current.get(id));
          waiting.current.delete(id);
          show(id);
        }}>
          Undo
        </ToastAction>
      ),
    });
  }, [finish, show, toast]);

  return { hidden, removeWithUndo };
}
