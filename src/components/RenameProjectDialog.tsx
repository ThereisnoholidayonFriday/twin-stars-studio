import { useEffect, useRef, useState } from "react";

export default function RenameProjectDialog({
  name,
  subject = "项目",
  onSave,
  onClose,
}: {
  name: string;
  subject?: string;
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
        <h2 id="project-rename-title">重命名{subject}</h2>
        <label>
          {subject}名称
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
