import { BaseEdge, getBezierPath, type EdgeProps } from "@xyflow/react";

export function DataBindingEdge(props: EdgeProps) {
  const [path] = getBezierPath(props);
  const validationMessage =
    props.data &&
    typeof props.data === "object" &&
    "validationMessage" in props.data &&
    typeof props.data.validationMessage === "string"
      ? props.data.validationMessage
      : undefined;
  return <>
    {validationMessage && <title>{validationMessage}</title>}
    <BaseEdge id={props.id} path={path} interactionWidth={24}
      style={{
        ...props.style,
        stroke: validationMessage
          ? "#dc2626"
          : props.selected
            ? "#2563eb"
            : props.style?.stroke ?? "#a855f7",
        strokeDasharray: validationMessage ? "6 4" : props.style?.strokeDasharray,
        strokeWidth: props.selected ? 3 : 2,
      }} />
  </>;
}
