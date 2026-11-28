import {
  BaseEdge,
  EdgeProps,
  getSmoothStepPath,
  useReactFlow,
  useStore,
  useViewport,
} from "@xyflow/react";
import { useCallback, useContext, useRef } from "react";
import { CanvasEditContext } from "../BlueprintNode";

export function ShiftEdge(props: EdgeProps) {
  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style = {},
    data,
    selected,
  } = props;

  const { setEdges } = useReactFlow();
  const markChanged = useContext(CanvasEditContext);
  const { zoom } = useViewport();
  const canDragEdge = useStore((state) => state.nodesDraggable);
  const didDragRef = useRef(false);

  const shift = (data?.shift as number) || 0;
  const isLoop = sourceX >= targetX;

  const customCenterX = !isLoop ? (sourceX + targetX) / 2 + shift : undefined;
  const customCenterY = isLoop
    ? Math.min(sourceY, targetY) - 100 + shift
    : undefined;

  const [edgePath] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 20,
    centerX: customCenterX,
    centerY: customCenterY,
  });

  // --- NATIVE DRAG LOGIC ON THE GROUP ---
  const onPointerDown = useCallback(
    (event: React.PointerEvent<SVGGElement>) => {
      // Only react to the left mouse button
      if (!canDragEdge || event.button !== 0) return;

      const target = event.currentTarget;
      target.setPointerCapture(event.pointerId);

      const startMouseX = event.clientX;
      const startMouseY = event.clientY;
      const initialShift = shift;
      didDragRef.current = false;

      const onPointerMove = (e: PointerEvent) => {
        didDragRef.current ||= Math.hypot(
          e.clientX - startMouseX,
          e.clientY - startMouseY
        ) > 3;

        const rawDelta = isLoop
          ? (e.clientY - startMouseY) / zoom
          : (e.clientX - startMouseX) / zoom;

        const snappedDelta = Math.round(rawDelta / 10) * 10;
        markChanged();
        setEdges((edges) =>
          edges.map((edge) =>
            edge.id === id
              ? {
                  ...edge,
                  data: { ...edge.data, shift: initialShift + snappedDelta },
                }
              : edge
          )
        );
      };

      const onPointerUp = (e: PointerEvent) => {
        target.releasePointerCapture(e.pointerId);
        target.removeEventListener("pointermove", onPointerMove);
        target.removeEventListener("pointerup", onPointerUp);
        target.removeEventListener("pointercancel", onPointerUp);
      };

      target.addEventListener("pointermove", onPointerMove);
      target.addEventListener("pointerup", onPointerUp);
      target.addEventListener("pointercancel", onPointerUp);
    },
    [canDragEdge, id, isLoop, shift, zoom, setEdges, markChanged]
  );

  const onClickCapture = useCallback(
    (event: React.MouseEvent<SVGGElement>) => {
      if (!didDragRef.current) return;

      didDragRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
    []
  );

  return (
    <g
      onPointerDown={onPointerDown}
      onClickCapture={onClickCapture}
      className={
        canDragEdge ? "cursor-grab active:cursor-grabbing nodrag" : "nodrag"
      }
    >
      <BaseEdge
        id={id}
        path={edgePath}
        // Tell React Flow to generate a thick 30px invisible hit-area
        interactionWidth={30}
        style={{
          ...style,
          strokeWidth: selected ? 3 : 2,
          stroke: selected ? "#3b82f6" : style.stroke ?? "#94a3b8",
        }}
      />
    </g>
  );
}
