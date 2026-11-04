import { useState } from "react";
import "./ModelCallDetails.css";

export default function ModelCallDetails({
  details,
  prompt,
}: {
  details?: string;
  prompt?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  if (!details) return null;
  return (
    <details
      className="model-call-details nodrag nowheel"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <summary>调用详情</summary>
      <pre>{details}</pre>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(details);
            setCopied(true);
            setCopyFailed(false);
          } catch {
            setCopyFailed(true);
          }
        }}
      >
        {copied ? "已复制" : "复制脱敏详情"}
      </button>
      {copyFailed && <span role="status">复制失败，请选中文字复制。</span>}
      {prompt && (
        <details>
          <summary>实际发送的提示词（脱敏预览）</summary>
          <pre>{prompt}</pre>
        </details>
      )}
      <small>复制内容不含 API Key、图片数据或完整提示词。</small>
    </details>
  );
}
