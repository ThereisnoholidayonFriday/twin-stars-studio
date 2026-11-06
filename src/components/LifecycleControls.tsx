import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  Archive,
  Grid2X2,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  itemStatus,
  type ItemStatus,
  type LifecycleAction,
} from "../lifecycle";
import "./LifecycleControls.css";

export function LifecycleActions({
  item,
  name,
  onAction,
  onRename,
  onAddCanvas,
  onAddConversation,
  onTogglePin,
  disabled = false,
  floating = false,
}: {
  item: { archivedAt?: string; deletedAt?: string; pinnedAt?: string };
  name: string;
  onAction: (action: LifecycleAction) => void;
  onRename?: () => void;
  onAddCanvas?: () => void;
  onAddConversation?: () => void;
  onTogglePin?: () => void;
  disabled?: boolean;
  floating?: boolean;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{left:number;top:number}>();
  const closeMenu = () => {
    if (ref.current) ref.current.open = false;
    setPosition(undefined);
  };
  useEffect(() => {
    const close = (e: Event) => {
      if (
        ref.current &&
        ((!ref.current.contains(e.target as Node) && !menuRef.current?.contains(e.target as Node)) ||
          (e as KeyboardEvent).key === "Escape")
      )
        closeMenu();
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  useEffect(() => {
    if (!floating || !position) return;
    const dismiss = (e: Event) => { if (!menuRef.current?.contains(e.target as Node)) closeMenu(); };
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => { window.removeEventListener('scroll', dismiss, true); window.removeEventListener('resize', dismiss); };
  }, [floating, position]);
  useLayoutEffect(() => {
    if (!floating || !position || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(position.left, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(position.top, window.innerHeight - rect.height - 8));
    if (left !== position.left || top !== position.top) setPosition({ left, top });
  }, [floating, position]);
  const status = itemStatus(item);
  const action = (value: LifecycleAction) => {
    closeMenu();
    onAction(value);
  };
  const menu = (
      <div ref={menuRef} className={`lifecycle-menu-items${floating ? ' lifecycle-menu-floating' : ''}`} style={floating ? {position:'fixed',left:position?.left,top:position?.top,right:'auto',zIndex:1000} : undefined} aria-label={`${name}管理操作`}>
        {status === "active" && (onAddCanvas || onAddConversation) && (
          <>
            {onAddConversation && <button disabled={disabled} onClick={() => { closeMenu(); onAddConversation(); }}>
              <MessageSquarePlus size={14} />新建子对话
            </button>}
            {onAddCanvas && <button disabled={disabled} onClick={() => { closeMenu(); onAddCanvas(); }}>
              <Grid2X2 size={14} />创建子画布
            </button>}
            <div className="lifecycle-menu-divider" role="separator" />
          </>
        )}
        {onRename && status !== "deleted" && (
          <button
            onClick={() => {
              closeMenu();
              onRename();
            }}
          >
            <Pencil size={14} />
            重命名
          </button>
        )}
        {onTogglePin && status === 'active' && (
          <button disabled={disabled} onClick={() => { closeMenu(); onTogglePin(); }}>
            {item.pinnedAt ? <PinOff size={14} /> : <Pin size={14} />}
            {item.pinnedAt ? '取消置顶' : '置顶'}
          </button>
        )}
        {status === "active" && (
          <button disabled={disabled} onClick={() => action("archive")}>
            <Archive size={14} />
            归档
          </button>
        )}
        {status !== "active" && (
          <button disabled={disabled} onClick={() => action("restore")}>
            <RotateCcw size={14} />
            恢复到使用中
          </button>
        )}
        {status !== "deleted" && (
          <button disabled={disabled} onClick={() => action("trash")}>
            <Trash2 size={14} />
            移到回收站
          </button>
        )}
        {status === "deleted" && (
          <button
            className="danger-text"
            disabled={disabled}
            onClick={() => action("purge")}
          >
            <Trash2 size={14} />
            彻底删除
          </button>
        )}
      </div>
  );
  return (
    <details className="lifecycle-menu" ref={ref} onToggle={() => {
      if (!floating) return;
      if (!ref.current?.open) { setPosition(undefined); return; }
      const rect = ref.current.getBoundingClientRect();
      setPosition({left:Math.max(8,Math.min(rect.right-184,window.innerWidth-192)),top:Math.max(8,Math.min(rect.bottom+4,window.innerHeight-160))});
    }}>
      <summary aria-label={`管理${name}`} title={`管理${name}`}>
        <MoreHorizontal size={17} />
      </summary>
      {floating ? position && createPortal(menu,document.body) : menu}
    </details>
  );
}
export function LifecycleTabs({
  items,
  value,
  onChange,
}: {
  items: { archivedAt?: string; deletedAt?: string }[];
  value: ItemStatus;
  onChange: (value: ItemStatus) => void;
}) {
  return (
    <nav className="lifecycle-tabs" aria-label="状态筛选">
      {(
        [
          ["active", "使用中"],
          ["archived", "已归档"],
          ["deleted", "回收站"],
        ] as const
      ).map(([status, label]) => (
        <button
          key={status}
          className={value === status ? "active" : ""}
          aria-pressed={value === status}
          onClick={() => onChange(status)}
        >
          {label}
          <span>
            {items.filter((item) => itemStatus(item) === status).length}
          </span>
        </button>
      ))}
    </nav>
  );
}
type Confirmation = {
  title: string;
  description: string;
  confirmLabel?: string;
};
const ConfirmContext = createContext<
  (options: Confirmation) => Promise<boolean>
>(async () => false);
export const useConfirm = () => useContext(ConfirmContext);
export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Confirmation | null>(null);
  const resolver = useRef<((result: boolean) => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const confirm = useCallback(
    (options: Confirmation) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setRequest(options);
      }),
    [],
  );
  const finish = (value: boolean) => {
    dialog.current?.close();
    resolver.current?.(value);
    resolver.current = null;
    setRequest(null);
  };
  useEffect(() => {
    if (request) dialog.current?.showModal();
  }, [request]);
  useEffect(
    () => () => {
      resolver.current?.(false);
    },
    [],
  );
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && (
        <dialog
          className="lifecycle-confirm"
          ref={dialog}
          aria-labelledby="lifecycle-confirm-title"
          aria-describedby="lifecycle-confirm-description"
          onCancel={(e) => {
            e.preventDefault();
            finish(false);
          }}
        >
          <h2 id="lifecycle-confirm-title">{request.title}</h2>
          <p id="lifecycle-confirm-description">{request.description}</p>
          <footer>
            <button
              className="button secondary"
              autoFocus
              onClick={() => finish(false)}
            >
              取消
            </button>
            <button
              className="button danger-button"
              onClick={() => finish(true)}
            >
              {request.confirmLabel || "彻底删除"}
            </button>
          </footer>
        </dialog>
      )}
    </ConfirmContext.Provider>
  );
}
