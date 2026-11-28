/** Encode every character so distinct property names never share an output binding. */
export const objectSplitOutputKey = (nodeId: string, property: string) =>
  `split_${nodeId}_${Array.from(property, char => char.codePointAt(0)!.toString(16)).join("_")}`;
