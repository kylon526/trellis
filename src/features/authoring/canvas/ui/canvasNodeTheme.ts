import {
  Flag,
  FileText,
  PackageOpen,
  Package,
  Database,
  Zap,
  Hand,
  Wrench,
  Brackets,
  Pin,
  GitBranch,
  type LucideIcon,
} from "lucide-react";
import type { CanvasNodeType } from "@/src/features/authoring";

export type CanvasNodeThemeKey = Extract<
  CanvasNodeType,
  "trigger" | "response" | "branch" | "interrupt" | "tool" | "mcp_node" | "split_object" | "pack_object" | "constant_value" | "build_array" | "file_export"
>;

export type CanvasNodeTheme = {
  bg: string;
  border: string;
  iconBg: string;
  text: string;
  ring: string;
  label: string;
  description?: string;
  Icon: LucideIcon;
  chipClass: string;
};

export const CANVAS_NODE_THEMES: Record<CanvasNodeThemeKey, CanvasNodeTheme> = {
  file_export: {
    bg: "bg-rose-50", border: "border-rose-100", iconBg: "bg-rose-500",
    text: "text-rose-700", ring: "border-rose-500 shadow-md ring-4 ring-rose-50",
    label: "Export File", Icon: FileText,
    description: "Export connected content as a downloadable file in a Response.",
    chipClass: "border border-rose-200 bg-rose-50 text-rose-700",
  },
  constant_value: {
    bg: "bg-indigo-50", border: "border-indigo-100", iconBg: "bg-indigo-500",
    text: "text-indigo-700", ring: "border-indigo-500 shadow-md ring-4 ring-indigo-50",
    label: "Constant", Icon: Pin,
    description: "Create a reusable typed constant.", chipClass: "border border-indigo-200 bg-indigo-50 text-indigo-700",
  },
  build_array: {
    bg: "bg-violet-50", border: "border-violet-100", iconBg: "bg-violet-500",
    text: "text-violet-700", ring: "border-violet-500 shadow-md ring-4 ring-violet-50",
    label: "Build Array", Icon: Brackets,
    description: "Assemble an ordered array from connected values.", chipClass: "border border-violet-200 bg-violet-50 text-violet-700",
  },
  split_object: {
    bg: "bg-cyan-50", border: "border-cyan-100", iconBg: "bg-cyan-500",
    text: "text-cyan-700", ring: "border-cyan-500 shadow-md ring-4 ring-cyan-50",
    label: "Unpack Object", Icon: PackageOpen,
    description: "Expose an object’s properties as individual outputs.", chipClass: "border border-cyan-200 bg-cyan-50 text-cyan-700",
  },
  pack_object: {
    bg: "bg-teal-50", border: "border-teal-100", iconBg: "bg-teal-500",
    text: "text-teal-700", ring: "border-teal-500 shadow-md ring-4 ring-teal-50",
    label: "Pack Object", Icon: Package,
    description: "Combine connected values into a single object.", chipClass: "border border-teal-200 bg-teal-50 text-teal-700",
  },
  trigger: {
    bg: "bg-linear-to-br from-purple-50 to-white",
    border: "border-purple-100",
    iconBg:
      "bg-linear-to-br from-purple-400 to-purple-600 shadow-md shadow-purple-500/20",
    text: "text-purple-700",
    ring: "border-purple-500 shadow-md ring-4 ring-purple-50",
    label: "Trigger",
    Icon: Zap,
    chipClass:
      "border border-purple-200 bg-linear-to-br from-purple-50 to-white text-purple-700",
  },
  response: {
    bg: "bg-linear-to-br from-blue-50 to-white",
    border: "border-blue-100",
    iconBg:
      "bg-linear-to-br from-blue-400 to-blue-600 shadow-md shadow-blue-500/20",
    text: "text-blue-700",
    ring: "border-blue-500 shadow-md ring-4 ring-blue-50",
    label: "Response",
    Icon: Flag,
    chipClass:
      "border border-blue-200 bg-linear-to-br from-blue-50 to-white text-blue-700",
  },
  branch: {
    bg: "bg-linear-to-br from-fuchsia-50 to-white",
    border: "border-fuchsia-100",
    iconBg: "bg-linear-to-br from-fuchsia-400 to-fuchsia-600 shadow-md shadow-fuchsia-500/20",
    text: "text-fuchsia-700",
    ring: "border-fuchsia-500 shadow-md ring-4 ring-fuchsia-50",
    label: "Path Selector",
    Icon: GitBranch,
    description: "Execute the first matching path using connected values and ordered natural-language criteria.",
    chipClass: "border border-fuchsia-200 bg-linear-to-br from-fuchsia-50 to-white text-fuchsia-700",
  },
  interrupt: {
    bg: "bg-linear-to-br from-red- 50 to-white",
    border: "border-red-100",
    iconBg:
      "bg-linear-to-br from-red-400 to-red-600 shadow-md shadow-red-500/20",
    text: "text-red-600",
    ring: "border-red-500 shadow-md ring-4 ring-red-50",
    label: "Interrupt",
    Icon: Hand,
    chipClass:
    "border border-red-200 bg-linear-to-br from-red-50 to-white text-red-600",
  },
  tool: {
    bg: "bg-linear-to-br from-amber-50 to-white",
    border: "border-amber-100",
    iconBg:
      "bg-linear-to-br from-amber-400 to-orange-500 shadow-md shadow-amber-500/20",
    text: "text-amber-700",
    ring: "border-amber-500 shadow-md ring-4 ring-amber-50",
    label: "Tool Node",
    Icon: Wrench,
    chipClass:
      "border border-amber-200 bg-linear-to-br from-amber-50 to-white text-amber-700",
  },
  mcp_node: {
    bg: "bg-linear-to-br from-emerald-50 to-white",
    border: "border-emerald-100",
    iconBg:
      "bg-linear-to-br from-emerald-400 to-emerald-600 shadow-md shadow-emerald-500/20",
    text: "text-emerald-700",
    ring: "border-emerald-500 shadow-md ring-4 ring-emerald-50",
    label: "MCP Action",
    Icon: Database,
    chipClass:
      "border border-emerald-200 bg-linear-to-br from-emerald-50 to-white text-emerald-700",
  },
};
