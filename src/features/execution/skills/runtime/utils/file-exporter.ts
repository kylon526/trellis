import pdfMakeModule from "pdfmake";
import { marked } from "marked";
import { renderDataAsMarkdown } from "./data-markdown";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  type ActivityActorType,
  safeLogActivity,
} from "@/src/infrastructure/activity-log";

type PdfFonts = Record<
  string,
  {
    normal: string;
    bold: string;
    italics: string;
    bolditalics: string;
  }
>;

type PdfMakeTextFragment = {
  text: string | PdfMakeTextFragment[];
  bold?: boolean;
  italics?: boolean;
  font?: string;
  background?: string;
  color?: string;
  margin?: [number, number, number, number];
  style?: string;
  fontSize?: number;
  fillColor?: string;
};

type PdfMakeListEntry = {
  text: PdfMakeTextFragment[];
  margin: [number, number, number, number];
};

type PdfDocumentDefinition = {
  content: Array<
    | PdfMakeTextFragment
    | {
        ul?: PdfMakeListEntry[];
        ol?: PdfMakeListEntry[];
        margin?: [number, number, number, number];
      }
  >;
  styles: Record<string, Record<string, string | number | boolean>>;
  defaultStyle: {
    font: string;
    fontSize: number;
    lineHeight: number;
    color: string;
  };
};

type PdfDocument = {
  getBuffer: (callback: (buffer: Buffer) => void) => void | Promise<Buffer>;
};

type PdfMakeApi = {
  addFonts?: (fonts: PdfFonts) => void;
  createPdf: (definition: PdfDocumentDefinition) => PdfDocument;
};

type FileExportStorageClient = {
  from: (bucketName: string) => {
    upload: (
      path: string,
      fileBody: Buffer,
      options: { contentType: string }
    ) => Promise<{ error: { message: string } | null }>;
    createSignedUrl: (
      path: string,
      expiresIn: number
    ) => Promise<{
      data: { signedUrl: string } | null;
      error: { message: string } | null;
    }>;
  };
};

type InlineToken = {
  type?: string;
  text?: string;
  raw?: string;
};

type NestedInlineToken = {
  tokens?: InlineToken[];
};

type ListItemToken = {
  tokens?: NestedInlineToken[];
};

type MarkdownToken = {
  type: string;
  text?: string;
  raw?: string;
  depth?: number;
  ordered?: boolean;
  items?: ListItemToken[];
  tokens?: InlineToken[] | NestedInlineToken[];
};

const pdfmake = pdfMakeModule as unknown as PdfMakeApi;

function sanitizeStoragePathSegment(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9._-]+/g, "_");
}

export type FileExportHandler = (params: {
  format: string;
  sourceData: unknown;
  agentId: string;
}) => Promise<string>;

export function createFileExportHandler({
  storage,
  principalId,
  projectId,
  activity,
}: {
  storage: FileExportStorageClient;
  principalId: string;
  projectId: string;
  activity?: {
    supabase: SupabaseClient;
    actorId: string;
    actorType?: ActivityActorType;
    threadId?: string;
    requestId?: string | null;
  };
}): FileExportHandler {
  const scopePrefix = [
    sanitizeStoragePathSegment(principalId),
    sanitizeStoragePathSegment(projectId),
  ]
    .filter(Boolean)
    .join("/");

  return async ({ format, sourceData, agentId }) => {
    try {
      const url = await generateAndUploadExport({
        storage,
        scopePrefix,
        format,
        sourceData,
        agentId,
      });
      if (activity) {
        await safeLogActivity(activity.supabase, {
          actorId: activity.actorId,
          actorType: activity.actorType ?? "user",
          projectId,
          entityType: "file_export",
          action: "file_export.created",
          status: "succeeded",
          threadId: activity.threadId,
          requestId: activity.requestId,
          summary: { format, agent_id: agentId },
        });
      }
      return url;
    } catch (error) {
      if (activity) {
        await safeLogActivity(activity.supabase, {
          actorId: activity.actorId,
          actorType: activity.actorType ?? "user",
          projectId,
          entityType: "file_export",
          action: "file_export.failed",
          status: "failed",
          threadId: activity.threadId,
          requestId: activity.requestId,
          summary: { format, agent_id: agentId },
          error: { message: error instanceof Error ? error.message : "Unknown error" },
        });
      }
      throw error;
    }
  };
}

function toInlineTokens(
  tokens?: InlineToken[] | NestedInlineToken[]
): InlineToken[] {
  if (!Array.isArray(tokens)) {
    return [];
  }

  return tokens.filter(
    (token): token is InlineToken =>
      "type" in token || "text" in token || "raw" in token
  );
}

/**
 * Parses inline Markdown tokens (bold, italics, code) into pdfmake text arrays.
 */
function parseInline(
  tokens?: InlineToken[] | NestedInlineToken[]
): PdfMakeTextFragment[] {
  return toInlineTokens(tokens).map((t) => {
    if (t.type === "strong") return { text: t.text || "", bold: true };
    if (t.type === "em") return { text: t.text || "", italics: true };
    if (t.type === "codespan") {
      return {
        text: t.text || "",
        font: "Courier",
        background: "#f1f5f9",
        color: "#334155",
      };
    }
    // Fallback for raw text and unhandled inline tokens
    return { text: t.raw || t.text || "" };
  });
}

/**
 * Converts a Markdown string into a native pdfmake layout array.
 */
function markdownToPdfMake(markdown: string): PdfDocumentDefinition["content"] {
  const tokens = marked.lexer(markdown) as MarkdownToken[];
  const content: PdfDocumentDefinition["content"] = [];

  for (const token of tokens) {
    switch (token.type) {
      case "heading":
        content.push({
          text: parseInline(token.tokens),
          style: `h${token.depth}`,
          margin: [0, token.depth === 1 ? 15 : 10, 0, 5],
        });
        break;
      case "paragraph":
        content.push({
          text: parseInline(token.tokens),
          margin: [0, 0, 0, 10],
        });
        break;
      case "list":
        // Handle nested inline tokens for list items
        const listItems = (token.items || []).map((item) => ({
          text: parseInline(item.tokens?.[0]?.tokens || []),
          margin: [0, 0, 0, 4],
        }));
        content.push({
          [token.ordered ? "ol" : "ul"]: listItems,
          margin: [10, 0, 0, 10],
        });
        break;
      case "code":
        content.push({
          text: token.text,
          font: "Courier",
          fontSize: 10,
          color: "#334155",
          fillColor: "#f8fafc",
          margin: [0, 5, 0, 10],
        });
        break;
      case "blockquote":
        content.push({
          text: parseInline(
            Array.isArray(token.tokens) &&
              token.tokens[0] &&
              "tokens" in token.tokens[0]
              ? token.tokens[0].tokens || []
              : []
          ),
          italics: true,
          color: "#64748b",
          margin: [20, 0, 0, 10],
        });
        break;
      case "space":
        // Ignore empty line tokens
        break;
      default:
        if ("text" in token) {
          content.push({
            text: token.raw || token.text || "",
            margin: [0, 0, 0, 10],
          });
        }
    }
  }

  return content;
}

export async function generateAndUploadExport({
  storage,
  scopePrefix,
  format,
  sourceData,
  agentId = "agent",
}: {
  storage: FileExportStorageClient;
  scopePrefix: string;
  format: string;
  sourceData: unknown;
  agentId?: string;
}): Promise<string> {
  let buffer: Buffer;
  let contentType = "text/plain";
  const extension = format;

  // Ensure data is a string
  const stringData =
    typeof sourceData === "string"
      ? sourceData
      : JSON.stringify(sourceData, null, 2);

  if (format === "pdf") {
    // 1. Define standard fonts (Added Courier for Markdown code blocks!)
    const fonts = {
      Helvetica: {
        normal: "Helvetica",
        bold: "Helvetica-Bold",
        italics: "Helvetica-Oblique",
        bolditalics: "Helvetica-BoldOblique",
      },
      Courier: {
        normal: "Courier",
        bold: "Courier-Bold",
        italics: "Courier-Oblique",
        bolditalics: "Courier-BoldOblique",
      },
    };

    if (pdfmake.addFonts) {
      pdfmake.addFonts(fonts);
    }

    // 2. Strings are Markdown; structured data uses the deterministic layout template.
    const documentBody = markdownToPdfMake(
      typeof sourceData === "string" ? sourceData : renderDataAsMarkdown(sourceData)
    );

    // 3. Define the layout wrapper
    const docDefinition = {
      content: [...documentBody],
      styles: {
        h1: { fontSize: 24, bold: true, color: "#0f172a" },
        h2: { fontSize: 20, bold: true, color: "#1e293b" },
        h3: { fontSize: 16, bold: true, color: "#334155" },
        h4: { fontSize: 14, bold: true, color: "#475569" },
      },
      defaultStyle: {
        font: "Helvetica",
        fontSize: 11,
        lineHeight: 1.4,
        color: "#1e293b",
      },
    };

    // 4. Generate the PDF
    const pdf = pdfmake.createPdf(docDefinition);

    buffer = await new Promise<Buffer>((resolve, reject) => {
      try {
        const result = pdf.getBuffer((buf: Buffer) => resolve(buf));
        if (result instanceof Promise) {
          result.then(resolve).catch(reject);
        }
      } catch (err) {
        reject(err);
      }
    });

    contentType = "application/pdf";
  } else if (format === "csv") {
    if (Array.isArray(sourceData) && sourceData.length > 0) {
      const headers = Object.keys(sourceData[0]).join(",");
      const rows = sourceData
        .map((row) => Object.values(row).join(","))
        .join("\n");
      buffer = Buffer.from(`${headers}\n${rows}`, "utf-8");
    } else {
      buffer = Buffer.from(stringData, "utf-8");
    }
    contentType = "text/csv";
  } else {
    buffer = Buffer.from(stringData, "utf-8");
    if (format === "json") contentType = "application/json";
  }

  // 5. Upload to Supabase
  const safeAgentId = sanitizeStoragePathSegment(agentId || "agent");
  const filename = `${scopePrefix}/${safeAgentId}/export-${Date.now()}.${extension}`;

  const { error: uploadError } = await storage
    .from("agent-outputs")
    .upload(filename, buffer, { contentType });

  if (uploadError) {
    throw new Error(`Storage upload failed: ${uploadError.message}`);
  }

  // 6. Generate Signed URL
  const { data: signedUrlData, error: signedUrlError } = await storage
    .from("agent-outputs")
    .createSignedUrl(filename, 3600);

  if (signedUrlError) {
    throw new Error(`Failed to generate signed URL: ${signedUrlError.message}`);
  }

  if (!signedUrlData?.signedUrl) {
    throw new Error("Failed to generate signed URL: missing signed URL payload.");
  }

  return signedUrlData.signedUrl;
}
