import { useEffect, useRef, useState } from "react";

export default function RenameProjectDialog({
  name,
  onSave,
  onClose,
}: {
  name: string;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(name);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    input.current?.select();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="lifecycle-confirm project-rename-dialog"
      aria-labelledby="project-rename-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim()) onSave(value.trim());
        }}
      >
        <h2 id="project-rename-title">重命名项目</h2>
        <label>
          项目名称
          <input
            ref={input}
            autoFocus
            value={value}
            maxLength={120}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <footer>
          <button type="button" className="button secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="submit"
            className="button primary"
            disabled={!value.trim()}
          >
            保存
          </button>
        </footer>
      </form>
    </dialog>
  );
}
