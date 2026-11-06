import { useLayoutEffect, type RefObject } from "react";
import { useStoreApi } from "@xyflow/react";
import { composerPosition } from "../composerPosition";

// Viewport motion only moves this DOM overlay; it must not rerender its editors.
export function useCanvasComposerPosition(
  root: RefObject<HTMLDivElement | null>,
  anchorId: string | undefined,
  expanded: boolean,
  visible: boolean,
) {
  const store = useStoreApi();
  useLayoutEffect(() => {
    const panel = root.current, parent = panel?.parentElement;
    if (!panel || !parent || !visible) return;
    let frame = 0;
    let size = { width: parent.clientWidth, height: parent.clientHeight, panelHeight: panel.offsetHeight || 190 };
    const place = () => {
      frame = 0;
      const { transform, nodeLookup } = store.getState();
      const node = anchorId ? nodeLookup.get(anchorId) : undefined;
      const width = Math.max(0, Math.min(expanded ? 920 : 620, size.width - 28));
      const height = Math.max(100, size.height - 28);
      const actionHeight = node?.data.url && ["image", "result"].includes(String(node.data.kind)) ? 40 : 0;
      const anchor = node ? {
        x: node.internals.positionAbsolute.x * transform[2] + transform[0],
        y: node.internals.positionAbsolute.y * transform[2] + transform[1],
        width: (node.measured.width || node.width || 480) * transform[2],
        height: ((node.measured.height || node.height || 340) + actionHeight) * transform[2],
      } : undefined;
      const position = expanded ? {left: (size.width - width) / 2, top: 14} : composerPosition(size, {width, height: size.panelHeight}, anchor);
      Object.assign(panel.style, {
        left: "0px", top: "0px", bottom: "auto",
        width: `${width}px`, height: expanded ? `${height}px` : "",
        maxHeight: `${height}px`,
        transform: `translate3d(${position.left}px, ${position.top}px, 0)`,
      });
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(place); };
    const observer = new ResizeObserver(() => {
      size = {width: parent.clientWidth, height: parent.clientHeight, panelHeight: panel.offsetHeight || 190};
      schedule();
    });
    observer.observe(parent);
    observer.observe(panel);
    let lastTransform = store.getState().transform;
    let lastAnchor = "";
    const unsubscribe = store.subscribe((state) => {
      // React Flow mutates its lookup map; compare primitive geometry, not map identity.
      const node = anchorId ? state.nodeLookup.get(anchorId) : undefined;
      const geometry = node ? [node.internals.positionAbsolute.x, node.internals.positionAbsolute.y, node.measured.width, node.measured.height].join(":") : "";
      if (!expanded && (state.transform !== lastTransform || geometry !== lastAnchor)) schedule();
      lastTransform = state.transform; lastAnchor = geometry;
    });
    place();
    return () => { unsubscribe(); observer.disconnect(); cancelAnimationFrame(frame); };
  }, [root, store, anchorId, expanded, visible]);
  return undefined;
}
