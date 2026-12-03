import { useLayoutEffect, useState, type RefObject } from "react";
import { useStore } from "@xyflow/react";
import { composerPosition } from "../composerPosition";

// Only this small overlay subscribes to viewport motion; the canvas graph stays untouched.
export function useCanvasComposerPosition(
  root: RefObject<HTMLDivElement | null>,
  anchorId: string | undefined,
  expanded: boolean,
  visible: boolean,
) {
  const transform = useStore((state) => state.transform);
  const node = useStore((state) =>
    anchorId ? state.nodeLookup.get(anchorId) : undefined,
  );
  const [size, setSize] = useState({
    width: 900,
    height: 700,
    panelHeight: 260,
  });
  useLayoutEffect(() => {
    const panel = root.current,
      parent = panel?.parentElement;
    if (!panel || !parent) return;
    const measure = () => {
      const next = {
        width: parent.clientWidth,
        height: parent.clientHeight,
        panelHeight: panel.offsetHeight || 260,
      };
      setSize((previous) =>
        previous.width === next.width &&
        previous.height === next.height &&
        previous.panelHeight === next.panelHeight
          ? previous
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [root, visible, expanded]);
  const width = Math.max(0, Math.min(expanded ? 920 : 720, size.width - 28));
  const height = Math.max(100, size.height - 28);
  const anchor = node
    ? {
        x: node.internals.positionAbsolute.x * transform[2] + transform[0],
        y: node.internals.positionAbsolute.y * transform[2] + transform[1],
        width: (node.measured.width || node.width || 280) * transform[2],
        height: (node.measured.height || node.height || 220) * transform[2],
      }
    : undefined;
  return {
    ...(expanded
      ? { left: (size.width - width) / 2, top: 14, height }
      : composerPosition(size, { width, height: size.panelHeight }, anchor)),
    width,
    maxHeight: height,
    bottom: "auto",
    transform: "none",
  };
}
