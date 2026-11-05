import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Archive,
  MoreHorizontal,
  Pencil,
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
  disabled = false,
}: {
  item: { archivedAt?: string; deletedAt?: string };
  name: string;
  onAction: (action: LifecycleAction) => void;
  onRename?: () => void;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (
        ref.current &&
        (!ref.current.contains(e.target as Node) ||
          (e as KeyboardEvent).key === "Escape")
      )
        ref.current.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  const status = itemStatus(item);
  const action = (value: LifecycleAction) => {
    if (ref.current) ref.current.open = false;
    onAction(value);
  };
  return (
    <details className="lifecycle-menu" ref={ref}>
      <summary aria-label={`管理${name}`} title={`管理${name}`}>
        <MoreHorizontal size={17} />
      </summary>
      <div className="lifecycle-menu-items" aria-label={`${name}管理操作`}>
        {onRename && status !== "deleted" && (
          <button
            onClick={() => {
              if (ref.current) ref.current.open = false;
              onRename();
            }}
          >
            <Pencil size={14} />
            重命名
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
