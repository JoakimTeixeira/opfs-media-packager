export type AttachedDocumentKind =
  "pptx" | "docx" | "xlsx" | "csv" | "md" | "txt" | "zip" | "json" | "document";

export type TopicFileAssetKind = "image" | "pdf" | AttachedDocumentKind;

export interface TopicFileAsset {
  readonly kind: TopicFileAssetKind;
  readonly url: string;
  readonly fallbackUrl?: string;
  readonly sourceUrl?: string;
  readonly filename: string;
  readonly contentType?: string;
}

export interface TopicLinkAsset {
  readonly kind: "diagram" | "slides";
  readonly url: string;
  readonly sourceUrl?: string;
  readonly title: string;
}

export interface TopicMarkdownNote {
  readonly title: string;
  readonly markdown: string;
  readonly sourceUrl?: string;
}

export interface EmbeddedVideoLink {
  readonly url: string;
  readonly title?: string;
}

export interface TopicCompanionDocuments {
  readonly markdown: string;
  readonly images: readonly TopicFileAsset[];
  readonly pdfs: readonly TopicFileAsset[];
  readonly files?: readonly TopicFileAsset[];
  readonly diagrams: readonly TopicLinkAsset[];
  readonly slides: readonly TopicLinkAsset[];
  readonly extraNotes?: readonly TopicMarkdownNote[];
}
